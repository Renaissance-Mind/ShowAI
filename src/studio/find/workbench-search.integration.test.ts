import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { JSONContent } from "@tiptap/core";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { readingBrowserExecutable } from "../../agent/reading-renderer";
import { startBrowserServer } from "../../browser/server";
import { blankDocument } from "../../core/catalog";
import { LibraryIndex } from "../../core/library-index";
import { openLibrary } from "../../core/open-library";
import { FileStore } from "../../core/store";
import { createResource } from "../../document/containers.mjs";

const text = (value: string): JSONContent => ({ type: "text", text: value });
const paragraph = (id: string, value: string): JSONContent => ({
  type: "paragraph",
  attrs: { id },
  content: [text(value)],
});
function documentWith(content: JSONContent[]) {
  const doc = createResource(blankDocument());
  doc.surfaceViews = {};
  doc.content.content = content;
  return doc;
}

let temp: string, projectId: string, repeatedId: string, otherId: string;
let store: FileStore, index: LibraryIndex, browser: Browser, page: Page;
let server: Awaited<ReturnType<typeof startBrowserServer>>;
const query = "预算复核";
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), "showai-workbench-search-"));
  const home = join(temp, "library");
  await openLibrary(home);
  store = new FileStore(home);
  index = new LibraryIndex(home);
  projectId = (await store.createProject({ name: "检索验收" })).id;
  repeatedId = (await store.createPage(projectId, { title: "年度会议集" }))
    .document.id;
  otherId = (
    await store.createPage(projectId, {
      title: "新方案",
      document: documentWith([
        paragraph(
          "other-best",
          "本周请在完成审批后提交预算复核，一并记录各科目的具体变化。",
        ),
      ]),
    })
  ).document.id;
  server = await startBrowserServer({
    home,
    webRoot: resolve("dist-runtime/web"),
    cliEntry: resolve("dist-runtime/scripts/cli.mjs"),
    settingsPath: join(temp, "profile", "settings.json"),
    registerAgentRuntime: false,
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: await readingBrowserExecutable(),
  });
}, 60000);
afterEach(async () => {
  await page?.close();
});
afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (temp) await rm(temp, { recursive: true, force: true });
});

async function open(id: string, width = 1260, height = 820) {
  page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width, height },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  await page.goto(server.url + `?project=${projectId}&page=${id}`);
  await page.locator(".ProseMirror").first().waitFor();
}
const find = () => page.getByRole("search", { name: "查找和替换" });
const field = () => find().getByRole("searchbox", { name: "查找" });
const button = (label: string) =>
  find().getByRole("button", { name: label, exact: true });
const count = () => find().locator(".find-bar-count").first().textContent();
const title = () =>
  page.locator(".studio-topbar .studio-page-title-input").first();

it.each([1, 6, 14])(
  "opens the best block on both pages with %i repeated paragraphs",
  async (repeats) => {
    const record = await store.readPage(projectId, repeatedId);
    record.document.surfaceViews = {};
    record.document.layout = {};
    record.document.content.content = Array.from({ length: repeats }, (_, i) =>
      paragraph(`meeting-${String(i).padStart(2, "0")}`, query),
    );
    await store.savePage(
      projectId,
      repeatedId,
      record.document,
      record.hash,
      record.revision,
    );
    const ordinary = await index.search({ query, kind: "page", limit: 12 });
    expect(ordinary.total).toBe(repeats + 1);
    if (repeats === 14)
      expect(new Set(ordinary.items.map((row) => row.resourceId))).toEqual(
        new Set([repeatedId]),
      );

    await open(otherId);
    for (const [pageTitle, blockId] of [
      ["年度会议集", "meeting-00"],
      ["新方案", "other-best"],
    ]) {
      await page.keyboard.press("ControlOrMeta+k");
      const dialog = page.getByRole("dialog", { name: "快速跳转" });
      await dialog.getByRole("combobox").fill(query);
      const options = dialog
        .getByRole("group", { name: "页面内容", exact: true })
        .getByRole("option");
      await expect.poll(() => options.count()).toBe(2);
      await options.filter({ hasText: pageTitle }).click();
      await expect.poll(() => title().inputValue()).toBe(pageTitle);
      const selected = page
        .locator(`[data-block-id="${blockId}"]:visible`)
        .first();
      await page.locator(".external-change-box:visible").waitFor();
      const target = await selected.boundingBox();
      const flash = await page
        .locator(".external-change-box:visible")
        .first()
        .boundingBox();
      expect(Math.abs(target!.y - flash!.y)).toBeLessThan(6);
    }
  },
);

it("fills six content slots past matching titles and archived ancestors", async () => {
  const term = "进度盘点";
  const folder = await store.createFolder(projectId, { name: "历史" });
  const child = await store.createFolder(projectId, {
    name: "早期",
    parentId: folder.id,
  });
  const archivedProject = await store.createProject({ name: "已完成项目" });
  const content = (body: string) => documentWith([paragraph("entry", body)]);
  for (let i = 0; i < 8; i++) {
    await store.createPage(projectId, {
      title: `${term} ${i}`,
      document: content(term),
    });
  }
  for (let i = 0; i < 5; i++)
    await store.createPage(projectId, {
      title: `历史记录 ${i}`,
      parentId: child.id,
      document: content(term),
    });
  await store.updateFolder(projectId, folder.id, { archived: true });
  await store.createPage(archivedProject.id, {
    title: "旧项目记录",
    document: content(term),
  });
  await store.updateProject(archivedProject.id, { archived: true });
  const archivedPage = await store.createPage(projectId, {
    title: "已归档页面",
    document: content(term),
  });
  await store.updatePageMetadata(
    projectId,
    archivedPage.document.id,
    { archived: true },
    archivedPage.hash,
    archivedPage.revision,
  );
  for (let i = 0; i < 6; i++)
    await store.createPage(projectId, {
      title: `本期记录 ${i}`,
      document: content(`请在本周的例行审查中记录全部${term}事项。`),
    });
  const first = await index.search({
    query: term,
    kind: "page",
    distinctPages: true,
    limit: 12,
  });
  expect(first.items).toHaveLength(12);
  expect(first.items.every((hit) => hit.snippet === term)).toBe(true);
  expect(first.nextCursor).toBeTruthy();
  await open(otherId);
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "快速跳转" });
  await dialog.getByRole("combobox").fill(term);
  const titles = dialog
    .getByRole("group", { name: "页面", exact: true })
    .getByRole("option");
  const results = dialog
    .getByRole("group", { name: "页面内容", exact: true })
    .getByRole("option");
  await expect.poll(() => titles.count()).toBe(8);
  await expect.poll(() => results.count()).toBe(6);
  for (let i = 0; i < 6; i++)
    expect(await results.filter({ hasText: `本期记录 ${i}` }).count()).toBe(1);
}, 60000);

it.each([
  [1024, 768],
  [1260, 820],
  [1440, 900],
])("accepts every find control at %i × %i", async (width, height) => {
  const doc = await store.createPage(projectId, {
    title: "控件验收",
    document: documentWith([
      paragraph("one", "Needle"),
      paragraph("two", "Needle"),
      paragraph("three", "needle"),
    ]),
  });
  await open(doc.document.id, width, height);
  await page.keyboard.press("ControlOrMeta+f");
  await field().click();
  await field().fill("Needle");
  await expect.poll(count).toBe("1/3");
  const address = await title()
    .locator("xpath=ancestor::*[contains(@class,'studio-topbar')][1]")
    .boundingBox();
  const bar = await find().boundingBox();
  expect(bar!.y).toBeGreaterThanOrEqual(address!.y + address!.height);
  await button("区分大小写").click();
  await expect.poll(count).toBe("1/2");
  await button("上一个").click();
  await expect.poll(count).toBe("2/2");
  await button("下一个").click();
  await expect.poll(count).toBe("1/2");
  await field().press("Enter");
  await expect.poll(count).toBe("2/2");
  await field().press("Shift+Enter");
  await expect.poll(count).toBe("1/2");
  await button("显示替换").click();
  const replacement = find().getByRole("textbox", { name: "替换为" });
  await replacement.click();
  await replacement.fill("Changed");
  await button("替换").click();
  await expect.poll(count).toBe("1/1");
  await button("全部替换").click();
  await expect
    .poll(() => find().locator(".find-bar-count").last().textContent())
    .toBe("已替换 1 处");
  await button("隐藏替换").click();
  await button("关闭").click();
  await title().click();
  await title().fill("更新的标题");
  await title().press("Enter");
  await expect
    .poll(
      async () =>
        (await store.readPage(projectId, doc.document.id)).document.title,
      { timeout: 10000 },
    )
    .toBe("更新的标题");
});

it.each([false, true])(
  "finds, replaces, saves and undoes a folded section (initial open=%s)",
  async (expanded) => {
    const nodes = [
      {
        type: "paragraph",
        attrs: { id: "body" },
        content: [
          { ...text("公开部分"), marks: [{ type: "italic" }] },
          text("："),
          { ...text("旧批次"), marks: [{ type: "bold" }] },
        ],
      },
      {
        type: "toggle",
        attrs: { id: "appendix", title: "附录", open: expanded },
        content: [
          {
            type: "paragraph",
            attrs: { id: "hidden" },
            content: [
              {
                ...text("给付时限"),
                marks: [
                  { type: "link", attrs: { href: "https://example.org/" } },
                ],
              },
              text("：旧"),
              { ...text("批次"), marks: [{ type: "italic" }] },
            ],
          },
        ],
      },
      paragraph("after", "结束"),
    ];
    const { document } = await store.createPage(projectId, {
      title: "流程手册",
      document: documentWith(nodes),
    });
    await open(document.id);
    const appendix = page.locator('.document-toggle[data-block-id="appendix"]');
    const hidden = appendix.locator('[data-block-id="hidden"]');
    const read = async () =>
      (await store.readPage(projectId, document.id)).document.content;
    const original = await read();
    const savedText = async (value: string) =>
      (JSON.stringify(await read()).match(new RegExp(value, "g")) ?? []).length;
    expect(await hidden.isVisible()).toBe(expanded);
    await page.keyboard.press("ControlOrMeta+f");
    await field().fill("给付时限");
    await expect.poll(count).toBe("1/1");
    await expect.poll(() => hidden.isVisible()).toBe(true);
    expect(
      await page.evaluate(() =>
        Array.from(CSS.highlights.get("showai-find-current") ?? [], (r) =>
          r.toString(),
        ),
      ),
    ).toEqual(["给付时限"]);
    await field().press("Escape");
    await expect.poll(() => hidden.isVisible()).toBe(expanded);
    expect(await read()).toEqual(original);

    const replaceBoth = async () => {
      await page.keyboard.press("ControlOrMeta+f");
      await field().fill("");
      await field().fill("旧批次");
      await expect.poll(count).toBe("1/2");
      await field().press("Enter");
      await expect.poll(count).toBe("2/2");
      await expect.poll(() => hidden.isVisible()).toBe(true);
      await field().press("Shift+Enter");
      await expect.poll(() => hidden.isVisible()).toBe(expanded);
      await button("显示替换").click();
      const replacement = find().getByRole("textbox", { name: "替换为" });
      await replacement.fill("新批次");
      await replacement.press("ControlOrMeta+Enter");
      await expect
        .poll(() => find().locator(".find-bar-count").last().textContent())
        .toBe("已替换 2 处");
      await replacement.press("Escape");
      await expect.poll(() => savedText("新批次"), { timeout: 10000 }).toBe(2);
    };
    await replaceBoth();
    await page.getByRole("button", { name: "撤销操作", exact: true }).click();
    await expect.poll(read, { timeout: 10000 }).toEqual(original);
    await replaceBoth();
    const saved = await read();
    await page.reload();
    await appendix.waitFor();
    expect(await hidden.isVisible()).toBe(expanded);
    expect(await hidden.textContent()).toBe("给付时限：新批次");
    expect(await hidden.locator("a").getAttribute("href")).toBe(
      "https://example.org/",
    );
    expect(
      await page.locator('[data-block-id="body"] strong').textContent(),
    ).toBe("新批次");
    expect(await page.locator('[data-block-id="body"] em').textContent()).toBe(
      "公开部分",
    );
    expect(
      saved.content?.find((node: JSONContent) => node.attrs?.id === "appendix")
        ?.attrs?.open,
    ).toBe(expanded);
  },
);

it("searches the focused split pane and keeps the other document out of replacements", async () => {
  const left = await store.createPage(projectId, {
    title: "左文档",
    document: documentWith([paragraph("left", "两边同词")]),
  });
  const right = await store.createPage(projectId, {
    title: "右文档",
    document: documentWith([paragraph("right", "两边同词 两边同词")]),
  });
  await open(left.document.id, 1440, 900);
  await page
    .locator(
      `.studio-tree-row[data-library-id="${right.document.id}"] .studio-tree-main`,
    )
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "在右侧分屏", exact: true }).click();
  const second = page.locator(".studio-split-secondary");
  await second.locator('[data-block-id="right"]').click();
  await page.keyboard.press("ControlOrMeta+f");
  await field().fill("两边同词");
  await expect.poll(count).toBe("1/2");
  expect(await second.getByRole("search").isVisible()).toBe(true);
  await button("显示替换").click();
  await find().getByRole("textbox", { name: "替换为" }).fill("右侧更新");
  await button("全部替换").click();
  await expect
    .poll(() => second.locator('[data-block-id="right"]').textContent())
    .toBe("右侧更新 右侧更新");
  const first = page.locator(".studio-split-primary");
  await first.locator('[data-block-id="left"]').click();
  await page.keyboard.press("ControlOrMeta+f");
  await field().fill("两边同词");
  await expect.poll(count).toBe("1/1");
  expect(await first.getByRole("search").isVisible()).toBe(true);
  expect(await first.locator('[data-block-id="left"]').textContent()).toBe(
    "两边同词",
  );
});

it("replaces across independent Board editors in one undo", async () => {
  const doc = createResource(blankDocument(), "board");
  doc.surfaceViews = {};
  doc.content.content = [
    {
      type: "richText",
      attrs: { id: "note-a" },
      content: [paragraph("board-a", "标记甲乙")],
    },
    {
      type: "richText",
      attrs: { id: "note-b" },
      content: [paragraph("board-b", "标记甲乙")],
    },
  ];
  const board = await store.createPage(projectId, {
    title: "白板文本",
    document: doc,
  });
  await open(board.document.id);
  await expect.poll(() => page.locator(".ProseMirror:visible").count()).toBe(2);
  await page.keyboard.press("ControlOrMeta+f");
  await field().fill("标记甲乙");
  await expect.poll(count).toBe("1/2");
  await button("显示替换").click();
  const replacement = find().getByRole("textbox", { name: "替换为" });
  await replacement.fill("标记丙丁");
  await button("全部替换").click();
  await expect
    .poll(() => find().locator(".find-bar-count").last().textContent())
    .toBe("已替换 2 处");
  await replacement.press("Escape");
  const values = () =>
    page
      .locator(".ProseMirror:visible p[data-block-id^=board-]")
      .allTextContents();
  await expect.poll(values).toEqual(["标记丙丁", "标记丙丁"]);
  await page.locator('[data-block-id="board-a"]').click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(values).toEqual(["标记甲乙", "标记甲乙"]);
});

it("temporarily reveals nested folds and inactive steps", async () => {
  const child = (
    type: string,
    id: string,
    content: JSONContent[],
    attrs = {},
  ) => ({ type, attrs: { id, ...attrs }, content });
  const doc = await store.createPage(projectId, {
    title: "隐藏内容",
    document: documentWith([
      child(
        "toggle",
        "outer-fold",
        [
          child("stepper", "steps", [
            child("step", "first-step", [paragraph("first-body", "第一项")], {
              title: "第一步",
            }),
            child(
              "step",
              "last-step",
              [
                child(
                  "toggle",
                  "inner-fold",
                  [paragraph("deep-body", "隐藏目标")],
                  { open: false },
                ),
              ],
              { title: "第二步" },
            ),
          ]),
        ],
        { open: false },
      ),
    ]),
  });
  await open(doc.document.id);
  const target = page.locator('[data-block-id="deep-body"]');
  expect(await target.isVisible()).toBe(false);
  await page.keyboard.press("ControlOrMeta+f");
  await field().fill("隐藏目标");
  await expect.poll(count).toBe("1/1");
  await expect.poll(() => target.isVisible()).toBe(true);
  await expect
    .poll(() =>
      page.getByRole("tab", { name: /第二步/ }).getAttribute("aria-selected"),
    )
    .toBe("true");
  await field().press("Escape");
  await expect.poll(() => target.isVisible()).toBe(false);
  expect(
    await page.locator(".stepper-tab").first().getAttribute("aria-selected"),
  ).toBe("true");
  expect((await store.readPage(projectId, doc.document.id)).hash).toBe(
    doc.hash,
  );
});

it("saves replacements in an embedded board before the outer paragraph", async () => {
  const doc = await store.createPage(projectId, {
    title: "嵌套编辑器",
    document: documentWith([
      {
        type: "surface",
        attrs: { id: "board", kind: "board", name: "内嵌白板" },
        content: [
          {
            type: "richText",
            attrs: { id: "embedded-note" },
            content: [paragraph("inner-note", "旧标签")],
          },
        ],
      },
      paragraph("outer-note", "旧标签"),
    ]),
  });
  await open(doc.document.id);
  const inner = page.locator('[data-block-id="inner-note"]');
  await inner.waitFor();
  await page.keyboard.press("ControlOrMeta+f");
  await field().fill("旧标签");
  await expect.poll(count).toBe("1/2");
  await field().press("Enter");
  const currentBlock = () =>
    page.evaluate(() => {
      const range = Array.from(
        CSS.highlights.get("showai-find-current") ?? [],
      )[0];
      return range?.startContainer.parentElement
        ?.closest("[data-block-id]")
        ?.getAttribute("data-block-id");
    });
  expect(await currentBlock()).toBe("outer-note");
  await button("显示替换").click();
  await find().getByRole("textbox", { name: "替换为" }).fill("新标签");
  await button("全部替换").click();
  await expect
    .poll(() => find().locator(".find-bar-count").last().textContent())
    .toBe("已替换 2 处");
  const stored = async () =>
    JSON.stringify(
      (await store.readPage(projectId, doc.document.id)).document.content,
    );
  await expect
    .poll(async () => (await stored()).match(/新标签/g)?.length, {
      timeout: 10000,
    })
    .toBe(2);
  await page.reload();
  await inner.waitFor();
  expect(await inner.textContent()).toBe("新标签");
  expect(await page.locator('[data-block-id="outer-note"]').textContent()).toBe(
    "新标签",
  );
});
