import { afterAll, beforeAll, expect, test } from "vitest";
import { mkdtemp, mkdir, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createLibraryMcpServer } from "./mcp-library";
import { createMcpServer } from "./mcp";
import { openLibrary } from "../core/open-library";
import { syncManager } from "../sync/manager";
import { listBuiltinComponents } from "../core/catalog";
import { AgentService } from "./service";

let root: string;
const connections: {
  client: Client;
  server: ReturnType<typeof createMcpServer>;
}[] = [];
async function connect(
  server: ReturnType<typeof createMcpServer>,
  clientName = "mcp-library-test",
) {
  const [left, right] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: clientName, version: "1" });
  await server.connect(right);
  await client.connect(left);
  connections.push({ client, server });
  return client;
}
async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
) {
  const value = await client.callTool({ name, arguments: args }, undefined, {
    timeout: 120000,
  });
  expect(value.isError, JSON.stringify(value.content)).not.toBe(true);
  return (value.structuredContent as any).data;
}
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "showai-mcp-library-"));
  await openLibrary(root);
});
afterAll(async () => {
  for (const c of connections) {
    await c.client.close();
    await c.server.close();
  }
  await syncManager(root).stop();
  await rm(root, { recursive: true, force: true });
});

test("library discovery is read-only; parallel project calls retain explicit identity", async () => {
  const c = await connect(createLibraryMcpServer({ root }));
  expect((await call(c, "showai_capabilities")).agentProtocol).toBe(
    "showai-mcp-v1",
  );
  expect((await call(c, "project_context")).scope).toBe("library");
  expect((await c.listTools()).tools.map((tool) => tool.name)).not.toContain("guide");
  expect(c.getInstructions()).toContain("show-visual");
  expect(c.getInstructions()).toContain("use-showai");
  const capabilities = await call(c, "showai_capabilities");
  expect(capabilities).not.toHaveProperty("workflow");
  expect(capabilities).not.toHaveProperty("next");
  expect(capabilities.templateWorkflow).not.toHaveProperty("baseline");
  expect(capabilities.authoring).not.toHaveProperty("migrations");
  expect(capabilities.datasets).not.toHaveProperty("guide");
  expect(capabilities.authoring.workRecords.available).toBe(true);
  expect(capabilities.presentation.show.maxComponents).toBe(5);
  expect(await call(c, "showai_capabilities", { view: "presentation" })).toEqual({
    presentation: {
      declaredHostDisplay: capabilities.presentation.declaredHostDisplay,
      show: { maxComponents: capabilities.presentation.show.maxComponents, html: true },
    },
  });
  expect(await call(c, "showai_capabilities", { view: "full" })).toEqual(capabilities);
  const removed = await c.callTool({ name: "guide", arguments: {} });
  expect(removed.isError).toBe(true);
  expect((removed.structuredContent as any).error.nextStep).toContain("installed ShowAI Skills");
  expect(await call(c, "projects_list")).toEqual([]);
  const paths = [join(root, "host-a"), join(root, "host-b")];
  await Promise.all(paths.map((p) => mkdir(p)));
  const projects = await Promise.all(
    paths.map((sourceDirectory) =>
      call(c, "project_resolve", { sourceDirectory }),
    ),
  );
  const ids = projects.map((p) => p.project.id);
  expect(new Set(ids).size).toBe(2);
  const pages = await Promise.all(
    ids.map((projectId, i) =>
      call(c, "page_create", { projectId, title: `Project ${i}` }),
    ),
  );
  for (let i = 0; i < 2; i++) {
    expect(
      (await call(c, "pages_list", { projectId: ids[i] })).map(
        (p: any) => p.id,
      ),
    ).toEqual([pages[i].document.id]);
  }
  expect(
    (await c.callTool({ name: "pages_list", arguments: {} })).isError,
  ).toBe(true);
  const bound = await connect(createMcpServer({ root, projectId: ids[0] }));
  expect(
    (
      await bound.callTool({
        name: "pages_list",
        arguments: { projectId: ids[1] },
      })
    ).isError,
  ).toBe(true);
  expect((await call(bound, "pages_list")).length).toBe(1);
  const read = await call(c, "page_read", {
    projectId: ids[0],
    pageId: pages[0].document.id,
    rendered: false,
  });
  const document = { ...read.document, title: "Changed through MCP" };
  const saved = await call(c, "page_save", {
    projectId: ids[0],
    pageId: document.id,
    document,
    baseHash: read.hash,
    baseRevision: read.revision,
  });
  expect(saved).toMatchObject({ title: document.title, response: "receipt" });
  const stale = await c.callTool({
    name: "page_save",
    arguments: {
      projectId: ids[0],
      pageId: document.id,
      document: { ...document, title: "Stale" },
      baseHash: read.hash,
      baseRevision: read.revision,
    },
  });
  expect(stale.isError).toBe(true);
  expect((stale.structuredContent as any).error.code).toBe("CONFLICT");
  expect(
    (
      await call(c, "page_read", {
        projectId: ids[0],
        pageId: document.id,
        rendered: false,
      })
    ).hash,
  ).toBe(saved.hash);
});

test("saved-page presentation keeps full source, selects preview and never mutates source", async () => {
  const output = join(root, "host-output");
  const c = await connect(
    createLibraryMcpServer({ root, presentationDirectory: output }),
  );
  const p = await call(c, "project_create", { name: "Presentation checks" }),
    projectId = p.id;
  const page = await call(c, "page_create", {
    projectId,
    title: "Complete source",
  });
  const d = page.document;
  d.surfaceViews = {};
  d.layout = {};
  delete d.views;
  d.content.content = [
    {
      type: "widget",
      attrs: {
        id: "visible",
        kind: "text",
        data: { content: "Visible section", format: "markdown" },
      },
    },
    {
      type: "widget",
      attrs: {
        id: "remaining",
        kind: "text",
        data: { content: "Other section retained", format: "markdown" },
      },
    },
  ];
  const saved = await call(c, "page_save", {
    projectId,
    pageId: d.id,
    document: d,
    baseHash: page.hash,
    baseRevision: page.revision,
  });
  const result = await c.callTool({
    name: "page_present",
    arguments: { projectId, pageId: d.id, blockIds: ["visible"] },
  });
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  const shown = (result.structuredContent as any).data;
  expect(shown.delivery.html.startsWith(output)).toBe(true);
  expect(shown.delivery.inline.startsWith(output)).toBe(true);
  expect(shown.hash).toBe(saved.hash);
  expect(shown.display.blockIds).toEqual(["visible"]);
  expect(shown.display.previewScope).toBe("selected-blocks");
  expect(shown.delivery.scopes).toMatchObject({ html: "full-page", source: "full-page", inline: "selected-blocks", selection: "selected-blocks" });
  expect(shown.delivery.selection.blockIds).toEqual(["visible"]);
  expect((result._meta as any).showai.delivery).toEqual(shown.delivery);
  for (const file of [shown.delivery.selection.html, shown.delivery.selection.source]) {
    const content = await readFile(file, "utf8");
    expect(content).toContain("Visible section");
    expect(content).not.toContain("Other section retained");
  }
  expect(JSON.parse(await readFile(shown.delivery.selection.source, "utf8")).selection)
    .toEqual({ blockIds: ["visible"] });
  expect(await readFile(shown.delivery.html, "utf8")).toContain("Other section retained");
  expect(shown.persistence.savedToProject).toBe(true);
  expect(shown.synchronization.state).toBe("not_checked");
  const source = JSON.parse(await readFile(shown.delivery.source, "utf8"));
  expect(source.document.content.content.map((n: any) => n.attrs.id)).toEqual([
    "visible",
    "remaining",
  ]);
  expect((result._meta as any).showai.inline).toContain(
    "data-showai-inline-root",
  );
  expect(
    (await call(c, "page_read", { projectId, pageId: d.id, rendered: false }))
      .hash,
  ).toBe(saved.hash);
  expect(await readdir(join(root, "local", "presentation-builds"))).toEqual([]);
  const missing = await c.callTool({
    name: "page_present",
    arguments: { projectId, pageId: d.id, blockIds: ["missing"] },
  });
  expect(missing.isError).toBe(true);
  expect(await readdir(join(root, "local", "presentation-builds"))).toEqual([]);
});

test("catalog discovery returns all detailed entries, with optional pagination beyond 50", async () => {
  const client = await connect(createLibraryMcpServer({ root }));
  const project = await call(client, "project_create", {
    name: "Catalog discovery",
  });
  const expected = listBuiltinComponents()
    .map((item) => item.kind)
    .sort();
  expect(expected.length).toBeGreaterThan(50);
  for (const name of ["catalog_list", "public_catalog_list"]) {
    const args =
      name === "catalog_list"
        ? { kind: "component", scope: "builtin", projectId: project.id }
        : { kind: "component" };
    const all = await call(client, name, args);
    expect(all.items.map((item: any) => item.id).sort()).toEqual(expected);
    expect(all.total).toBe(expected.length);
    expect(all.nextCursor).toBeNull();
    for (const item of all.items) {
      expect(typeof item.name).toBe("string");
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.scenarios.length).toBeGreaterThan(0);
      expect(Object.keys(item).sort()).toEqual(
        [
          "kind",
          "id",
          "name",
          "description",
          "signature",
          "scenarios",
          "scope",
          "reuse",
          "documentationStatus",
          "version",
          ...(item.conversation ? ["conversation"] : []),
        ].sort(),
      );
      expect([undefined, "limited", "unsuitable"]).toContain(item.conversation);
    }
    const first = await call(client, name, { ...args, limit: 50 });
    const second = await call(client, name, {
      ...args,
      limit: 50,
      cursor: first.nextCursor,
    });
    expect(
      [...first.items, ...second.items].map((item: any) => item.id).sort(),
    ).toEqual(expected);
    expect(second.nextCursor).toBeNull();
    const filtered = await call(client, name, { ...args, query: "chart" });
    expect(filtered.items.length).toBeGreaterThan(0);
    expect(filtered.items.length).toBeLessThan(all.items.length);
    expect(filtered.total).toBe(filtered.items.length);
    expect(filtered.nextCursor).toBeNull();
    const terms = await call(client, name, {
      ...args,
      query: "流程 架构 不存在的词",
    });
    expect(terms.items.map((item: any) => item.id)).toContain("flowchart");
    const phrase = await call(client, name, { ...args, query: "交互流程图" });
    expect(phrase.items[0].id).toBe("flowchart");
  }
  const details = await call(client, "catalog_describe", {
    projectId: project.id,
    id: "chart",
    scope: "builtin",
    view: "schema",
  });
  expect(details.schema.properties.series).toBeDefined();
});

test("the public compact view fits the complete component index into one small text result", async () => {
  const client = await connect(createLibraryMcpServer({ root }));
  const name = "public_catalog_list";
  const args = { kind: "component", view: "compact" };
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).not.toBe(true);
  const [{ text }] = result.content as { text: string }[];
  expect(Buffer.byteLength(text)).toBeLessThan(8 * 1024);
  const { data } = JSON.parse(text);
  expect(result.structuredContent).toEqual({ ok: true, data });
  const detailed = await call(client, name, { kind: "component" });
  expect(data.columns).toEqual(["id", "name", "scenario"]);
  expect(data.nextCursor).toBeNull();
  expect(data.items).toEqual(
    detailed.items.map((item: { id: string; name: string; scenarios: string[] }) => [
      item.id, item.name, item.scenarios[0],
    ]),
  );
  const first = await call(client, name, { ...args, limit: 50 });
  const last = await call(client, name, {
    ...args, limit: 50, cursor: first.nextCursor,
  });
  expect([...first.items, ...last.items]).toEqual(data.items);
  expect(last.nextCursor).toBeNull();
  const mismatch = await client.callTool({
    name,
    arguments: { kind: "component", cursor: first.nextCursor },
  });
  expect(mismatch.isError).toBe(true);
  const mixed = await call(client, name, { view: "compact" });
  expect(mixed.columns).toEqual(["kind", "id", "name", "scenario"]);
  expect(new Set(mixed.items.map(([kind]: string[]) => kind))).toEqual(
    new Set(["component", "template"]),
  );
  const filtered = await call(client, name, { ...args, query: "交互流程图" });
  expect(filtered.items[0][0]).toBe("flowchart");
  expect(filtered.total).toBeLessThan(data.total);
});

test("default component discovery combines built-ins and only the selected project", async () => {
  const client = await connect(createLibraryMcpServer({ root }));
  const project = await call(client, "project_create", {
    name: "Selected catalog",
  });
  const other = await call(client, "project_create", { name: "Other catalog" });
  const { source } = await call(client, "catalog_describe", {
    projectId: project.id,
    id: "text",
    scope: "builtin",
    view: "source",
    file: "*",
  });
  const own = await call(client, "component_save", {
    projectId: project.id,
    source: { ...source, manifest: { ...source.manifest, version: "9.0.0" } },
  });
  const shared = await call(client, "component_save", {
    projectId: other.id,
    source: {
      ...source,
      manifest: { ...source.manifest, id: "shared-catalog-note" },
    },
  });
  await new AgentService({ root }).promote(other.id, shared.ref, "global");
  const args = { projectId: project.id, kind: "component" };
  const listing = await call(client, "catalog_list", args);
  expect(listing.total).toBe(listBuiltinComponents().length + 1);
  const index = await new AgentService({ root }).componentPromptIndex(project.id);
  expect(index.revision).toBe(listing.revision);
  expect(index.columns).toEqual(["id", "name", "scenario", "scope", "version", "integrity"]);
  const expectedRows = listing.items.map((item: {
    id: string;
    name: string;
    scenarios: string[];
    scope: string;
    version?: string;
    integrity?: string;
  }) => [item.id, item.name, item.scenarios[0], item.scope, item.version ?? null, item.integrity ?? null]);
  expect(index.items).toEqual(expectedRows);
  expect(Buffer.byteLength(JSON.stringify(index))).toBeLessThan(
    Buffer.byteLength(JSON.stringify(listing)) / 4,
  );
  expect(listing.nextCursor).toBeNull();
  expect(listing.items.filter((item: any) => item.scope === "project")).toEqual(
    [
      expect.objectContaining({
        id: "text",
        version: "9.0.0",
        integrity: own.integrity,
      }),
    ],
  );
  expect(listing.items.filter((item: any) => item.id === "text")).toHaveLength(
    2,
  );
  expect(
    listing.items.every((item: any) =>
      ["builtin", "project"].includes(item.scope),
    ),
  ).toBe(true);
  expect(
    (
      await call(client, "catalog_list", {
        ...args,
        query: "shared-catalog-note",
      })
    ).items,
  ).toEqual([]);
  const first = await call(client, "catalog_list", { ...args, limit: 50 });
  const service = new AgentService({ root });
  const cliPage = await service.catalogList({
    projectId: project.id,
    kind: "component",
    limit: 50,
  });
  expect(cliPage.next).not.toContain("--scope all");
  const last = await call(client, "catalog_list", {
    ...args,
    limit: 50,
    cursor: first.nextCursor,
  });
  expect([...first.items, ...last.items]).toEqual(listing.items);
  const explicit = await call(client, "catalog_list", {
    ...args,
    scope: "all",
  });
  expect(explicit.items).toContainEqual(
    expect.objectContaining({ id: "shared-catalog-note", scope: "global" }),
  );
  expect(
    explicit.items.filter((item: any) => item.scope === "project"),
  ).toHaveLength(1);
  expect(
    (
      await new AgentService({ root }).catalogList({ kind: "component" })
    ).items.every((item) => item.scope === "builtin"),
  ).toBe(true);
  const detail = await call(client, "catalog_describe", {
    projectId: project.id,
    id: "text",
    scope: "project",
    version: own.version,
    integrity: own.integrity,
  });
  expect(detail.integrity).toBe(own.integrity);
}, 180000);

test("context delivers the complete index while selected revision guides stay separate from implementation", async () => {
  const client = await connect(createLibraryMcpServer({ root }));
  const project = await call(client, "project_create", {
    name: "Documented versions",
  });
  const context = await call(client, "project_context", {
    projectId: project.id,
  });
  expect(context.componentCatalog.complete).toBe(true);
  expect(context.componentCatalog.items.length).toBe(
    listBuiltinComponents().length,
  );
  expect(context.componentCatalog.workflows.page).toBeTruthy();
  expect(context.componentCatalog.workflows.component).toBeTruthy();
  const cached = await call(client, "project_context", {
    projectId: project.id,
    knownCatalogRevision: context.componentCatalog.revision,
  });
  expect(cached.componentCatalog.unchanged).toBe(true);
  expect(cached.componentCatalog.items).toBeUndefined();
  const otherProject = await call(client, "project_create", {
    name: "Different index scope",
  });
  const switched = await call(client, "project_context", {
    projectId: otherProject.id,
    knownCatalogRevision: context.componentCatalog.revision,
  });
  expect(switched.componentCatalog.items.length).toBe(
    listBuiltinComponents().length,
  );
  expect(switched.componentCatalog.revision).not.toBe(
    context.componentCatalog.revision,
  );
  expect(
    context.componentCatalog.items.every(
      (item: any) => !item.guide && !item.schema && !item.source,
    ),
  ).toBe(true);
  const args = { projectId: project.id, id: "text", scope: "builtin" };
  const guide = await call(client, "catalog_describe", {
    ...args,
    view: "guide",
  });
  expect(
    guide.guide.recipes.flatMap((recipe: any) => recipe.steps).join("\n"),
  ).toContain("引用每行以 >");
  expect(guide.schema.properties.content).toBeDefined();
  expect(guide.source).toBeUndefined();
  expect(guide.development).toBeUndefined();
  const development = await call(client, "catalog_describe", {
    ...args,
    view: "development",
  });
  expect(development.development.entryPoints.length).toBeGreaterThan(0);
  expect(development.source).toBeUndefined();
  const { source } = await call(client, "catalog_describe", {
    ...args,
    view: "source",
    file: "*",
  });
  source.manifest.id = "documented-note";
  source.manifest.description = "obsolete-marker";
  const first = await call(client, "component_save", {
    projectId: project.id,
    source,
  });
  const versionParts = source.manifest.version.split(".").map(Number);
  versionParts[2] += 1;
  const revisedVersion = versionParts.join(".");
  source.manifest.version = revisedVersion;
  source.manifest.description = "current-marker";
  source.manifest.documentation.usage.purpose = "A revised use contract";
  const second = await call(client, "component_save", {
    projectId: project.id,
    source,
  });
  const listing = await call(client, "catalog_list", {
    projectId: project.id,
    kind: "component",
  });
  expect(
    listing.items.filter((item: any) => item.id === "documented-note"),
  ).toEqual([
    expect.objectContaining({
      version: revisedVersion,
      documentationStatus: "available",
    }),
  ]);
  expect(listing.revision).not.toBe(context.componentCatalog.revision);
  const history = await call(client, "catalog_list", {
    projectId: project.id,
    kind: "component",
    versions: "all",
  });
  expect(
    history.items.filter((item: any) => item.id === "documented-note"),
  ).toHaveLength(2);
  const previous = await call(client, "catalog_describe", {
    projectId: project.id,
    id: first.id,
    scope: "project",
    version: first.version,
    integrity: first.integrity,
    view: "guide",
  });
  expect(previous.guide.purpose).not.toBe("A revised use contract");
  expect(previous.integrity).not.toBe(second.integrity);
  expect(
    (
      await call(client, "catalog_list", {
        projectId: project.id,
        kind: "component",
        query: "obsolete-marker",
      })
    ).items,
  ).toEqual([]);
  expect(
    (
      await call(client, "catalog_list", {
        projectId: project.id,
        kind: "component",
        query: "obsolete-marker",
        versions: "all",
      })
    ).items,
  ).toHaveLength(1);
  delete source.manifest.documentation;
  expect(
    (
      await client.callTool({
        name: "component_save",
        arguments: { projectId: project.id, source },
      })
    ).isError,
  ).toBe(true);
}, 180000);
test("presentation templates apply as independent native Pages, persist edits and export through MCP", async () => {
  const c = await connect(
    createLibraryMcpServer({
      root,
      presentationDirectory: join(root, "presentation-output"),
    }),
  );
  const projectId = (
    await call(c, "project_create", { name: "Presentation template contracts" })
  ).id;
  const families = ["paper-explainer"];
  const listing = await call(c, "catalog_list", {
    projectId,
    kind: "template",
    scope: "builtin",
  });
  for (const templateId of families) {
    const ref = listing.items.find((item: any) => item.id === templateId);
    expect(ref).toBeDefined();
    const options = {
      projectId,
      templateId,
      scope: ref.scope,
      version: ref.version,
      integrity: ref.integrity,
    };
    const first = await call(c, "template_apply", {
      ...options,
      title: templateId + " first",
    });
    const second = await call(c, "template_apply", {
      ...options,
      title: templateId + " second",
    });
    expect(first.document.content.type).toBe("surface");
    expect(first.document.content.attrs.kind).toBe("page");
    const nodes = (node: any): any[] => [
      node,
      ...(node.content ?? []).flatMap(nodes),
    ];
    const firstNodes = nodes(first.document.content);
    const secondIds = new Set(
      nodes(second.document.content)
        .map((node) => node.attrs?.id)
        .filter(Boolean),
    );
    expect(
      firstNodes.filter(
        (node) => node.attrs?.id && secondIds.has(node.attrs.id),
      ),
    ).toEqual([]);
    expect(
      firstNodes.filter(
        (node) => node.type === "paragraph" && node.content?.length,
      ),
    ).toEqual([]);
    const inserted = await call(c, "page_apply", {
      projectId,
      pageId: first.document.id,
      baseHash: first.hash,
      baseRevision: first.revision,
      response: "source",
      operations: [
        {
          type: "block.insert",
          node: {
            type: "paragraph",
            attrs: { id: "intro" },
            content: [{ type: "text", text: "Draft opening." }],
          },
        },
      ],
    });
    const paragraph = nodes(inserted.document.content).find(
      (node) => node.type === "paragraph" && node.content?.length,
    );
    expect(paragraph?.attrs?.id).toBeTruthy();
    const saved = await call(c, "page_apply", {
      projectId,
      pageId: first.document.id,
      baseHash: inserted.hash,
      baseRevision: inserted.revision,
      operations: [
        {
          type: "block.text.set",
          blockId: paragraph.attrs.id,
          text: "Verified native template editing through MCP.",
        },
      ],
    });
    const read = await call(c, "page_read", {
      projectId,
      pageId: first.document.id,
      rendered: false,
    });
    expect(read.hash).toBe(saved.hash);
    expect(JSON.stringify(read.document)).toContain(
      "Verified native template editing through MCP.",
    );
    expect(
      JSON.stringify(
        (
          await call(c, "page_read", {
            projectId,
            pageId: second.document.id,
            rendered: false,
          })
        ).document,
      ),
    ).not.toContain("Verified native template editing through MCP.");
    const shown = await call(c, "page_present", {
      projectId,
      pageId: first.document.id,
    });
    const exported = JSON.parse(await readFile(shown.delivery.source, "utf8"));
    expect(exported.version).toBe(3);
    expect(exported.document.content.attrs.kind).toBe("page");
    expect(JSON.stringify(exported.document)).toContain(
      "Verified native template editing through MCP.",
    );
    expect(await readFile(shown.delivery.html, "utf8")).toContain(
      "Verified native template editing through MCP.",
    );
    expect(
      (
        await call(c, "page_read", {
          projectId,
          pageId: first.document.id,
          rendered: false,
        })
      ).hash,
    ).toBe(saved.hash);
  }
}, 180000);

test("pages are authored through shallow blocks and component.insert", async () => {
  const c = await connect(createLibraryMcpServer({ root }));
  const p = await call(c, "project_create", { name: "Shallow authoring" }),
    projectId = p.id;
  const page = await call(c, "page_create", {
    projectId,
    title: "北京天气 · 出行速览",
    blocks: [
      {
        kind: "text",
        data: { format: "markdown", content: "适合出门的时段是 **上午 9 点到下午 3 点**。" },
      },
      {
        kind: "metrics",
        data: {
          title: "一眼看懂",
          items: [{ label: "现在", value: 15, unit: "°C", detail: "云量 100%" }],
        },
      },
      {
        kind: "chart",
        data: {
          title: "今天的温度走向",
          type: "line",
          labels: ["09", "12", "15"],
          series: [{ name: "气温", values: [15, 17, 18] }],
        },
      },
      { kind: "table", data: { columns: ["时段", "建议"], rows: [["上午", "出门"]] } },
    ],
  });
  const created = page.document;
  expect(created.title).toBe("北京天气 · 出行速览");
  const children = created.content.content;
  expect(children.map((node: any) => node.attrs.kind ?? node.type)).toEqual([
    "richText",
    "metrics",
    "chart",
    "table",
  ]);
  expect(JSON.stringify(children[0])).toContain("上午 9 点到下午 3 点");
  const ids = new Set<string>([created.content.attrs.id]);
  const visit = (node: any) => {
    if (node.attrs?.id) ids.add(node.attrs.id);
    for (const child of node.content ?? []) visit(child);
  };
  visit(created.content);
  for (const id of Object.keys(created.layout)) expect(ids.has(id)).toBe(true);
  for (const [id, views] of Object.entries<any>(created.surfaceViews)) {
    expect(ids.has(id)).toBe(true);
    for (const target of views.readingOrder ?? []) expect(ids.has(target)).toBe(true);
  }

  const first = children[0].attrs.id;
  const applied = await call(c, "page_apply", {
    projectId,
    pageId: created.id,
    baseHash: page.hash,
    baseRevision: page.revision,
    response: "source",
    operations: [
      {
        type: "component.insert",
        kind: "text",
        data: { format: "markdown", content: "## 导语" },
        afterId: null,
      },
      {
        type: "component.insert",
        kind: "callout",
        data: { title: "提示", content: "傍晚起霾。" },
        afterId: first,
      },
    ],
  });
  const order = applied.document.content.content.map(
    (node: any) => node.attrs.kind ?? node.type,
  );
  expect(order).toEqual(["richText", "richText", "callout", "metrics", "chart", "table"]);
  expect(applied.document.content.content[1].attrs.id).toBe(first);

  const both = await c.callTool({
    name: "page_create",
    arguments: { projectId, blocks: [{ kind: "text", data: { content: "x" } }], document: created },
  });
  expect(both.isError).toBe(true);
  expect(JSON.stringify(both.content)).toContain("not both");
});

test("Cursor can read a presentation resource from the active library connection", async () => {
  const cursor = await connect(createLibraryMcpServer({ root }), "cursor-vscode");
  const { id: projectId } = await call(cursor, "project_create", {
    name: "Cursor Preview",
  });
  const { document } = await call(cursor, "page_create", {
    projectId,
    title: "Cursor Preview Page",
    blocks: [{ kind: "text", data: { format: "markdown", content: "Preview body" } }],
  });
  const args = { projectId, pageId: document.id };
  const result = await cursor.callTool({ name: "page_present", arguments: args });
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  expect(result._meta).not.toHaveProperty("showai");
  const output = result.structuredContent as {
    data: unknown;
    showai: { resourceUri: string };
  };
  expect(output.data).toMatchObject({ title: "Cursor Preview Page", projectId });
  const { resourceUri } = output.showai;
  const read = await cursor.readResource({ uri: resourceUri });
  expect(read.contents[0]).toMatchObject({
    uri: resourceUri,
    mimeType: "application/json",
  });
  const resource = read.contents[0];
  if (!("text" in resource)) throw new Error("Expected a text resource");
  expect(JSON.parse(resource.text)).toMatchObject({
    inline: expect.stringContaining("data-showai-inline-root"),
  });
  expect(JSON.stringify(await cursor.listResources())).not.toContain(resourceUri);

  const other = await connect(createLibraryMcpServer({ root }));
  await expect(other.readResource({ uri: resourceUri })).rejects.toThrow(/expired/);
  const ordinary = await other.callTool({ name: "page_present", arguments: args });
  expect(ordinary._meta?.showai).toMatchObject({
    inline: expect.stringContaining("data-showai-inline-root"),
  });
  expect(ordinary.structuredContent).not.toHaveProperty("showai");
});
