import { afterAll, beforeAll, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { JSONContent } from "@tiptap/core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { ImportPlan, ImportReport } from "./import-service";

const execute = promisify(execFile);
const cli = resolve("dist-agent/cli.mjs");
const fixtures = join(import.meta.dirname, "fixtures/imports");
const notionZip = join(fixtures, "notion-row-pages.zip");
const client = new Client({ name: "import-fidelity", version: "1" });
let work: string;
let home: string;
let projectId: string;

async function command(...args: string[]) {
  const { stdout } = await execute(process.execPath, [
    cli,
    ...args,
    "--home",
    home,
    "--json",
  ]);
  return JSON.parse(stdout).data;
}

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({
    name,
    arguments: { projectId, ...args },
  });
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  const envelope = Array.isArray(result.content)
    ? result.content[0]
    : undefined;
  if (envelope?.type !== "text" || typeof envelope.text !== "string")
    throw new Error("Expected a JSON tool response");
  return JSON.parse(envelope.text).data;
}

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "showai-import-fidelity-"));
  home = join(work, "library");
  projectId = (await command("projects", "create", "--name", "Imports")).id;
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, "mcp", "--home", home],
      env: { SHOWAI_READER_CDN: "off", SHOWAI_LANGUAGE: "en" },
    }),
  );
});
afterAll(async () => {
  await client.close();
  await rm(work, { recursive: true, force: true });
});

function nodes(node: JSONContent): JSONContent[] {
  return [node, ...(node.content ?? []).flatMap(nodes)];
}

async function pageNodes(pageId: string) {
  const page = await call("page_read", {
    pageId,
    response: "source",
    rendered: false,
  });
  return nodes(page.document.content);
}

async function savedRows(
  report: ImportReport,
): Promise<{ title: string; p2: string; page?: string }[]> {
  const database = report.pages.find((page) => page.title === "任务")!;
  const widget = (await pageNodes(database.pageId)).find(
    (node) => node.attrs?.kind === "database",
  )!;
  const data = await call("dataset_read", {
    action: "read",
    datasetId: widget.attrs!.data.$binding.dataset,
  });
  return data.dataset.value.rows;
}

async function linkedBodies(report: ImportReport) {
  const rows = await savedRows(report);
  return Promise.all(
    rows.map(async (row) => {
      expect(row.page).toMatch(
        new RegExp(`^showai://project/${projectId}/page/`),
      );
      const page = await pageNodes(row.page!.split("/").at(-1)!);
      return [row.title, row.p2, page.map((node) => node.text).join("")];
    }),
  );
}

const expectedBodies = [
  ["验收", "上海", "上海站设备已移交。"],
  ["验收", "深圳", "深圳站设备已移交。"],
  ["归档", "杭州", "杭州资料已归档。"],
];

test.each(["original ZIP", "reordered ZIP", "directory"])(
  "Notion row links open the right saved pages from the %s",
  async (form) => {
    let source = notionZip;
    const files = unzipSync(await readFile(notionZip));
    if (form === "reordered ZIP") {
      source = join(work, "reordered.zip");
      await writeFile(
        source,
        zipSync(Object.fromEntries(Object.entries(files).reverse())),
      );
    } else if (form === "directory") {
      source = join(work, "export");
      for (const [name, data] of Object.entries(files)) {
        await mkdir(dirname(join(source, name)), { recursive: true });
        await writeFile(join(source, name), data);
      }
    }
    const report: ImportReport = await command(
      "import",
      source,
      "--project",
      projectId,
    );
    expect(report.plan.warnings).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(await linkedBodies(report)).toEqual(expectedBodies);
  },
);

test("ambiguous records keep empty links and both complete pages, with a note before and after import", async () => {
  const files = unzipSync(await readFile(notionZip));
  for (const [name, data] of Object.entries(files)) {
    files[name] = strToU8(
      strFromU8(data)
        .replaceAll(/华[东南]组/g, "设备组")
        .replaceAll(/地点: (深圳|上海)/g, "地点: 中国")
        .replaceAll(/设备组,(深圳|上海)/g, "设备组,中国"),
    );
  }
  const source = join(work, "ambiguous.zip");
  await writeFile(source, zipSync(files));
  const plan: ImportPlan = await call("page_create", {
    import: { source, dryRun: true },
  });
  expect(plan.warnings).toEqual([
    {
      source: expect.stringContaining(".csv"),
      message: expect.stringContaining("验收"),
    },
  ]);
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.plan.warnings).toEqual(plan.warnings);
  expect(report.problems).toEqual([]);
  const rows = await savedRows(report);
  expect(rows).toHaveLength(3);
  expect(rows.slice(0, 2)).toEqual([
    { id: "r1", title: "验收", p1: "设备组", p2: "中国" },
    { id: "r2", title: "验收", p1: "设备组", p2: "中国" },
  ]);
  const bodies = await Promise.all(
    report.pages
      .filter((p) => p.title === "验收")
      .map(async (p) =>
        (await pageNodes(p.pageId)).map((n) => n.text).join(""),
      ),
  );
  expect(bodies.sort()).toEqual(
    ["上海", "深圳"].map((city) =>
      expect.stringMatching(
        new RegExp(`负责人: 设备组.*地点: 中国.*${city}站设备已移交`, "s"),
      ),
    ),
  );
});

test("Notion title links and dedicated page IDs identify otherwise identical rows", async () => {
  const files = unzipSync(await readFile(notionZip));
  const csv = Object.keys(files).find((path) => path.endsWith(".csv"))!;
  const base = csv.replace(/_all\.csv$/, "");
  const south = "1".repeat(32),
    east = "2".repeat(32);
  files[csv] = strToU8(
    `名称,Page ID,地点\n[验收](${encodeURI(base + "/验收 " + east + ".md")}),,上海\n验收,${south},深圳\n归档,,杭州\n`,
  );
  for (const [path, data] of Object.entries(files))
    if (path.endsWith(".md"))
      files[path] = strToU8(
        strFromU8(data).replace(/负责人:[^\n]+\n地点:[^\n]+\n/, ""),
      );
  const source = join(work, "ids.zip");
  await writeFile(source, zipSync(files));
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.plan.warnings).toEqual([]);
  expect(await linkedBodies(report)).toEqual(expectedBodies);
  expect((await savedRows(report))[1]).toHaveProperty("p1", south);
});

test("Word's native inline and display equations survive next to formatted text and links", async () => {
  const path = join(fixtures, "mechanics.docx");
  const plan: ImportPlan = await command(
    "import",
    path,
    "--dry-run",
    "--project",
    projectId,
  );
  expect(plan.warnings).toEqual([]);
  const report: ImportReport = await command(
    "import",
    path,
    "--project",
    projectId,
  );
  expect(report.problems).toEqual([]);
  const all = await pageNodes(report.pages[0].pageId);
  expect(
    all
      .filter((n) => n.type?.startsWith("math"))
      .map((n) => [n.type, n.attrs?.latex]),
  ).toEqual([
    ["mathInline", "F=ma"],
    ["mathBlock", "P=\\frac{W}{t}"],
  ]);
  const inline = all.find((p) =>
    p.content?.some((n) => n.type === "mathInline"),
  )!;
  expect(inline.content?.map((n) => n.text ?? n.attrs?.latex).join("")).toBe(
    "根据公式 F=ma 计算。实测力为 20 N。",
  );
  expect(all.find((n) => n.text === "20 N")?.marks).toContainEqual({
    type: "bold",
  });
  expect(all.find((n) => n.text === "实验手册")?.marks).toContainEqual({
    type: "link",
    attrs: { href: "https://example.org/manual" },
  });
});

async function wordWithBody(name: string, body: string) {
  const parts = unzipSync(await readFile(join(fixtures, "mechanics.docx")));
  const source = strFromU8(parts["word/document.xml"]);
  parts["word/document.xml"] = strToU8(
    source.replace(
      /<w:body>[\s\S]*?<\/w:body>/,
      () => `<w:body>${body}</w:body>`,
    ),
  );
  const path = join(work, name + ".docx");
  await writeFile(path, zipSync(parts));
  return path;
}

test("nested Word operators, fractions, scripts and matrices keep their order in lists and table cells", async () => {
  const math = await readFile(join(fixtures, "compound-equation.xml"), "utf8");
  const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
  const inline =
    "<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>";
  const source = await wordWithBody(
    "compound",
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run("Section ")}${inline}</w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run("Before")}${math}${run("After")}</w:p>
    <w:tbl><w:tr><w:tc><w:p>${run("Left")}${math}${run("Right")}</w:p></w:tc></w:tr></w:tbl>`,
  );
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.plan.warnings).toEqual([]);
  expect(report.problems).toEqual([]);
  const all = await pageNodes(report.pages[0].pageId);
  expect(all.find((n) => n.type === "heading")?.content?.[1]).toMatchObject({
    type: "mathInline",
    attrs: { latex: "x^{2}" },
  });
  for (const [scope, before, after] of [
    ["listItem", "Before", "After"],
    ["tableCell", "Left", "Right"],
  ]) {
    const content = all.find((n) => n.type === scope)?.content ?? [];
    expect(content.map((n) => n.type)).toEqual([
      "paragraph",
      "mathBlock",
      "paragraph",
    ]);
    expect(content[0].content?.[0].text).toBe(before);
    expect(content[2].content?.[0].text).toBe(after);
    expect(content[1].attrs?.latex).toContain(
      "\\sqrt[3]{\\frac{a_{i}^{2}}{b_{j+1}}}",
    );
    expect(content[1].attrs?.latex).toContain("\\sum\\limits_{k=0}^{n}");
    expect(content[1].attrs?.latex).toContain(
      "\\begin{matrix}a&b\\\\c&d\\end{matrix}",
    );
  }
});

test("unsupported Office Math stays at the source position, with the original structure and a preflight note", async () => {
  const unsupported =
    '<m:oMath><m:groupChr><m:groupChrPr><m:chr m:val="⏟"/></m:groupChrPr><m:e><m:r><m:t>a&amp;b</m:t></m:r></m:e></m:groupChr></m:oMath>';
  const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
  const source = await wordWithBody(
    "unsupported",
    `<w:p>${run("First")}${unsupported}${run("Second")}<m:oMathPara>${unsupported}</m:oMathPara>${run("Last")}</w:p>`,
  );
  const plan: ImportPlan = await call("page_create", {
    import: { source, dryRun: true },
  });
  expect(plan.warnings.map((w) => w.message)).toEqual(
    [1, 2].map((i) =>
      expect.stringMatching(new RegExp(`Equation ${i}.*m:groupChr.*XML`)),
    ),
  );
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.plan.warnings).toEqual(plan.warnings);
  expect(report.problems).toEqual([]);
  const all = await pageNodes(report.pages[0].pageId);
  expect(all.filter((n) => n.type === "text").map((n) => n.text)).toEqual([
    "First",
    unsupported,
    "Second",
    unsupported,
    "Last",
  ]);
  expect(all.find((n) => n.text === unsupported)?.marks).toContainEqual({
    type: "code",
  });
  expect(all.find((n) => n.type === "codeBlock")?.content?.[0].text).toBe(
    unsupported,
  );
});

test("relations to same-titled pages follow the matched CSV row IDs", async () => {
  const files = unzipSync(await readFile(notionZip));
  const details = Object.keys(files).filter((name) => name.includes("/验收 "));
  const links = details.map(
    (name, index) => `Link ${index + 1},验收 (${encodeURI(name)})`,
  );
  files[`References ${"4".repeat(32)}_all.csv`] = strToU8(
    ["Name,Target", ...links].join("\n"),
  );
  const source = join(work, "related.zip");
  await writeFile(source, zipSync(files));
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.plan.warnings).toEqual([]);
  const reference = report.pages.find((p) => p.title === "References")!;
  const block = (await pageNodes(reference.pageId)).find(
    (n) => n.attrs?.kind === "database",
  )!;
  const { dataset } = await call("dataset_read", {
    action: "read",
    datasetId: block.attrs!.data.$binding.dataset,
  });
  expect(dataset.value.columns[1].type).toBe("relation");
  expect(dataset.value.rows).toMatchObject([{ p1: ["r2"] }, { p1: ["r1"] }]);
});

test("duplicate explicit page IDs never attach the same detail to competing records", async () => {
  const files = unzipSync(await readFile(notionZip));
  const csv = Object.keys(files).find((path) => path.endsWith(".csv"))!;
  files[csv] = strToU8(
    `名称,Page ID,地点\n验收,${"1".repeat(32)},上海\n验收,${"1".repeat(32)},深圳\n归档,,杭州\n`,
  );
  const path = join(work, "conflicting-ids.zip");
  await writeFile(path, zipSync(files));
  const report: ImportReport = await command(
    "import",
    path,
    "--project",
    projectId,
  );
  expect(report.plan.warnings.map((w) => w.message)).toEqual([
    expect.stringContaining("验收"),
  ]);
  const rows = await savedRows(report);
  expect(rows).toHaveLength(3);
  expect(rows.map((row) => !!row.page)).toEqual([false, false, true]);
  expect(report.pages.filter((p) => p.title === "验收")).toHaveLength(2);
});

test("Word namespace aliases import and a referenced header keeps its exact unsupported XML", async () => {
  const ns = "http://schemas.openxmlformats.org/officeDocument/2006/math";
  const formula = `<eq:oMath xmlns:eq="${ns}"><eq:r><eq:rPr><eq:scr eq:val="double-struck"/></eq:rPr><eq:t>R</eq:t></eq:r></eq:oMath>`;
  const source = await wordWithBody(
    "namespaces",
    `<w:p>${formula}</w:p><w:sectPr><w:headerReference w:type="default" r:id="mathHeader"/></w:sectPr>`,
  );
  const parts = unzipSync(await readFile(source));
  const rels = "word/_rels/document.xml.rels";
  parts[rels] = strToU8(
    strFromU8(parts[rels]).replace(
      "</Relationships>",
      '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Id="mathHeader" Target="header1.xml"/></Relationships>',
    ),
  );
  parts["word/header1.xml"] = strToU8(
    `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${formula}</w:p></w:hdr>`,
  );
  await writeFile(source, zipSync(parts));
  const report: ImportReport = await call("page_create", {
    import: { source },
  });
  expect(report.problems).toEqual([]);
  expect(report.plan.warnings).toEqual([
    {
      source: expect.stringContaining("word/header1.xml"),
      message: expect.stringContaining("Office Math XML"),
    },
  ]);
  const all = await pageNodes(report.pages[0].pageId);
  expect(all.find((n) => n.type === "mathInline")?.attrs?.latex).toBe(
    "\\mathbb{R}",
  );
  expect(all.find((n) => n.type === "codeBlock")?.content?.[0].text).toBe(
    formula,
  );
});

test("external IDs and links in ordinary CSV properties do not claim another row's detail page", async () => {
  const files = unzipSync(await readFile(notionZip));
  const csv = Object.keys(files).find((path) => path.endsWith(".csv"))!;
  const [header, ...rows] = strFromU8(files[csv]).trim().split("\n");
  files[csv] = strToU8(
    [
      header + ",ID,Related URL",
      ...rows.map(
        (row, i) =>
          row +
          "," +
          String(i + 6).repeat(32) +
          ",https://www.notion.so/" +
          "1".repeat(32),
      ),
    ].join("\n"),
  );
  const path = join(work, "external-ids.zip");
  await writeFile(path, zipSync(files));
  const report: ImportReport = await command(
    "import",
    path,
    "--project",
    projectId,
  );
  expect(report.plan.warnings).toEqual([]);
  expect(await linkedBodies(report)).toEqual(expectedBodies);
});
