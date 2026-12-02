import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AccountCipher } from "../sync/account-crypto";
import { hash } from "../sync/protocol";
import { createServer, request as forwardRequest } from "node:http";
import type { AddressInfo } from "node:net";
import type { ShowDocument } from "../types";
import { chromium } from "playwright-core";
import { readingBrowserExecutable } from "./reading-renderer";
import { SQLiteMetadata } from "../server/node-storage";
import { startSyncServer } from "../server/node";
import { AgentService } from "./service";
import { syncManager } from "../sync/manager";
import { startMcpHttpServer } from "./mcp-http";
import { parameterComponent } from "../test/parameter-component";
import { templateFixture } from "../test/template-fixture";

let directory: string,
  sync: Awaited<ReturnType<typeof startSyncServer>>,
  http: Awaited<ReturnType<typeof startMcpHttpServer>>;
let account: { token: string; user: { id: string; name: string } },
  projectId: string,
  local: AgentService;
const clients: Client[] = [];
let managementToken: string | undefined;
async function managementClient() {
  managementToken ??= (
    await authorize("projects.read projects.write projects.create", "account")
  ).access_token;
  return client(managementToken);
}
async function post(url: string, value: unknown, token?: string) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(value),
  });
  if (!response.ok)
    throw new Error(`${response.status}: ${await response.text()}`);
  return response.json();
}
async function client(token?: string, gateway = http.url) {
  const result = new Client({
    name: "showai-integration-test",
    version: "1.0.0",
  });
  await result.connect(
    new StreamableHTTPClientTransport(new URL(gateway + "/mcp"), {
      requestInit: {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      },
    }),
  );
  clients.push(result);
  return result;
}
function data(result: Awaited<ReturnType<Client["callTool"]>>) {
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  return (result.structuredContent as { data: Record<string, unknown> }).data;
}
async function authorize(
  scope = "projects.read projects.write",
  access = "selected",
  { gateway = http.url, syncUrl = sync.url, project = projectId, name = "integration-user" } = {},
) {
  const redirect = "http://127.0.0.1:12345/callback";
  const registration = await post(gateway + "/oauth/register", {
    client_name: "ShowAI acceptance client",
    redirect_uris: [redirect],
    token_endpoint_auth_method: "none",
  });
  const verifier = randomBytes(32).toString("base64url"),
    challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    client_id: registration.client_id,
    response_type: "code",
    redirect_uri: redirect,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope,
    state: "state-must-return",
    resource: gateway + "/mcp",
  });
  const start = await fetch(gateway + "/oauth/authorize?" + query);
  const form = await start.text();
  expect(start.status, form).toBe(200);
  const flow = form.match(/name="flow" value="([^"]+)"/)![1],
    csrf = form.match(/name="csrf" value="([^"]+)"/)![1];
  const headers = {
    "content-type": "application/x-www-form-urlencoded",
    cookie: start.headers.get("set-cookie")!.split(";")[0],
    origin: gateway,
  };
  const login = await fetch(gateway + "/oauth/login", {
    method: "POST",
    headers,
    body: new URLSearchParams({
      flow,
      csrf,
      server: syncUrl,
      account: name,
      password: "test-only-passphrase-123",
    }),
  });
  expect(await login.text()).toContain(project);
  const consent = await fetch(gateway + "/oauth/consent", {
    method: "POST",
    headers,
    body: new URLSearchParams({
      flow,
      csrf,
      project,
      access,
      decision: "allow",
    }),
    redirect: "manual",
  });
  expect(consent.status).toBe(302);
  const location = new URL(consent.headers.get("location")!);
  expect(location.searchParams.get("state")).toBe("state-must-return");
  expect(location.searchParams.get("iss")).toBe(gateway);
  const params = {
    grant_type: "authorization_code",
    client_id: registration.client_id,
    code: location.searchParams.get("code"),
    redirect_uri: redirect,
    resource: gateway + "/mcp",
    code_verifier: verifier,
  };
  const wrong = await fetch(gateway + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...params, code_verifier: "x".repeat(43) }),
  });
  expect(wrong.status).toBe(400);
  const tokens = await post(gateway + "/oauth/token", params);
  const replay = await fetch(gateway + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
  });
  expect(replay.status).toBe(400);
  return { ...tokens, client_id: registration.client_id };
}
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "showai-mcp-http-test-"));
  sync = await startSyncServer({
    home: join(directory, "server"),
    port: 0,
    publicUrl: "http://127.0.0.1/cloud",
    registrationKey: "isolated-integration-registration-key",
  });
  account = await post(sync.url + "/api/auth/register", {
    name: "integration-user",
    password: "test-only-passphrase-123",
    device: "local-test",
    registrationKey: "isolated-integration-registration-key",
  });
  local = new AgentService({ root: join(directory, "desktop") });
  const project = await local.createProject("Cross-harness integration");
  projectId = project.id;
  const manager = syncManager(local.store.root);
  const connection = await manager.connect({
    url: sync.url,
    token: account.token,
  });
  await manager.attach(connection.id, projectId);
  await manager.stop();
  http = await startMcpHttpServer({
    stateDirectory: join(directory, "gateway"),
    syncServers: [sync.url],
    port: 0,
  });
}, 60_000);
afterAll(async () => {
  for (const item of clients) await item.close();
  await http?.close();
  await sync?.close();
  if (local) await syncManager(local.store.root).stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("remote clients use installed Skills and receive capability facts without a guide tool", async () => {
  const anonymous = await client();
  expect(anonymous.getInstructions()).toContain("show-visual");
  expect(anonymous.getInstructions()).toContain("use-showai");
  expect(anonymous.getInstructions()).not.toContain("guide()");
  const tools = await anonymous.listTools();
  expect(tools.tools.map((tool) => tool.name)).not.toContain("guide");
  const capabilities = data(await anonymous.callTool({ name: "showai_capabilities", arguments: {} }));
  expect(capabilities).toMatchObject({
    transport: "http",
    projects: { access: "authorized" },
    templateWorkflow: { systemBaseline: "show-document Skill" },
  });
  expect(capabilities).not.toHaveProperty("workflow");
  expect(capabilities).not.toHaveProperty("next");
  expect(data(await anonymous.callTool({
    name: "showai_capabilities", arguments: { view: "presentation" },
  }))).toEqual({
    presentation: { declaredHostDisplay: "mcp-app", show: { maxComponents: 5, html: true } },
  });
  const removed = await anonymous.callTool({ name: "guide", arguments: {} });
  expect(removed.isError).toBe(true);
});

test("a public caller can recover the selected original HTML without a project or catalog", async () => {
  const anonymous = await client();
  const html = [{ html: "<p>First</p>" }, { html: "<button>第二幅</button>", title: "Second" }];
  const shown = data(await anonymous.callTool({ name: "show_component", arguments: { html } }));
  expect(shown.delivery).toMatchObject({ mode: "mcp-app" });
  expect(shown.persistence).toMatchObject({ savedToProject: false });
  const recovered = data(await anonymous.callTool({ name: "presentation_source", arguments: { artifactId: shown.artifactId } }));
  expect(JSON.parse(String(recovered.text))).toEqual({ html });
});

test("authorized Board reads deliver overlapping images without exposing local cache paths", async () => {
  const tokens = await authorize();
  const remote = await client(tokens.access_token);
  const created = data(
    await remote.callTool({
      name: "page_create",
      arguments: {
        projectId,
        document: {
          id: "remote-board",
          title: "Remote Board capture",
          comments: [],
          content: {
            type: "surface",
            attrs: { id: "remote-root", kind: "board" },
            content: [
              {
                type: "surface",
                attrs: {
                  id: "remote-page",
                  kind: "page",
                  name: "Original Page",
                },
                content: [
                  {
                    type: "paragraph",
                    attrs: { id: "remote-text" },
                    content: [
                      { type: "text", text: "REMOTE ORIGINAL PAGE SOURCE" },
                    ],
                  },
                ],
              },
              {
                type: "drawing",
                attrs: {
                  id: "remote-pen",
                  tool: "pen",
                  color: "#2563eb",
                  strokeWidth: 8,
                  extent: [2300, 100],
                  points: [
                    { x: 0, y: 20 },
                    { x: 2300, y: 80 },
                  ],
                },
              },
            ],
          },
          layout: {
            "remote-page": { x: 0, y: 0, width: 500, height: 400 },
            "remote-pen": { x: 0, y: 550, width: 2300, height: 100 },
          },
        },
      },
    }),
  );
  const pageId = (created.document as { id: string }).id;
  const readers = await authorize("projects.read");
  const reader = await client(readers.access_token);
  const response = await reader.callTool({
    name: "board_read",
    arguments: { projectId, pageId },
  });
  const result = data(response);
  expect(result.protocol).toBe("showai-board-reading-v1");
  expect(
    (response.content as { type: string }[]).filter((c) => c.type === "image"),
  ).toHaveLength(3);
  expect((result.images as object[]).every((i) => !("path" in i))).toBe(true);
  const captions = (response.content as { type: string; text?: string }[])
    .filter((c) => c.type === "text")
    .slice(1)
    .map((c) => JSON.parse(c.text!).imageKey);
  expect(captions).toEqual(["overview", "T1", "T2"]);
  const source = data(
    await reader.callTool({
      name: "page_read",
      arguments: {
        projectId,
        pageId,
        snapshotId: result.snapshotId,
        blockIds: ["remote-page"],
        rendered: false,
        response: "source",
      },
    }),
  );
  expect(JSON.stringify(source)).toContain("REMOTE ORIGINAL PAGE SOURCE");
  expect(source).not.toHaveProperty("path");
  const anonymous = await client();
  expect(
    (
      await anonymous.callTool({
        name: "board_read",
        arguments: {
          projectId,
          pageId,
          snapshotId: result.snapshotId,
          mode: "source",
        },
      })
    ).isError,
  ).toBe(true);
}, 60000);

test("anonymous clients discover and customize public resources without a project, while private tools challenge for OAuth", async () => {
  const anonymous = await client();
  const tools = await anonymous.listTools();
  expect(
    tools.tools.find((t) => t.name === "page_save")?.inputSchema.properties,
  ).toHaveProperty("projectId");
  expect(
    tools.tools.find((t) => t.name === "component_save")?.inputSchema
      .properties,
  ).not.toHaveProperty("directory");
  expect(
    (
      tools.tools.find((t) => t.name === "dataset_write")?.inputSchema
        .properties?.action as { enum?: string[] }
    ).enum,
  ).toEqual(["create", "apply", "link", "transform"]);
  const datasetWrite = tools.tools.find((t) => t.name === "dataset_write")
    ?.inputSchema.properties;
  expect(datasetWrite).toHaveProperty("url");
  expect(datasetWrite).not.toHaveProperty("path");
  expect(datasetWrite).toHaveProperty("script");
  expect(datasetWrite).not.toHaveProperty("scriptFile");
  expect(
    tools.tools.find((t) => t.name === "page_export")?.inputSchema.properties,
  ).not.toHaveProperty("out");
  const catalog = data(
    await anonymous.callTool({
      name: "public_catalog_list",
      arguments: { kind: "template" },
    }),
  );
  expect(catalog.synchronizationRequired).toBe(false);
  const publicIds = (catalog.items as { id: string }[]).map((item) => item.id);
  expect(publicIds).toEqual(
    expect.arrayContaining(["paper-explainer", "system-presentation"]),
  );
  expect(new Set(publicIds).size).toBe(publicIds.length);
  const folder = data(
    await anonymous.callTool({
      name: "public_catalog_describe",
      arguments: {
        id: "paper-explainer",
        kind: "template",
        view: "guide",
        version: "3.0.0",
      },
    }),
  );
  expect(
    (folder.guides as { path: string }[]).map((guide) => guide.path),
  ).toContain("guides/04-design.md");
  const folderRender = data(
    await anonymous.callTool({
      name: "render_document",
      arguments: {
        templateId: "paper-explainer",
        templateVersion: folder.version,
        templateIntegrity: folder.integrity,
        title: "Public folder output",
      },
    }),
  );
  const folderSource = await (
    await fetch((folderRender.delivery as { source: string }).source)
  ).json();
  expect(folderSource.document.title).toBe("Public folder output");
  const document = folderSource.document as { title: string };
  document.title = "Customized without synchronization";
  const rendered = await anonymous.callTool({
    name: "render_document",
    arguments: { document },
  });
  const result = data(rendered);
  const editable = data(
    await anonymous.callTool({
      name: "presentation_source",
      arguments: {
        artifactId: (result.delivery as { artifactId: string }).artifactId,
      },
    }),
  );
  expect(JSON.parse(String(editable.text)).document.title).toBe(
    "Customized without synchronization",
  );
  expect(result.persistence).toEqual({
    savedToProject: false,
    synchronized: false,
  });
  const delivery = result.delivery as { html: string; source: string };
  expect(await (await fetch(delivery.html)).text()).toContain(
    "Customized without synchronization",
  );
  expect(
    (
      await fetch(delivery.source, {
        headers: { origin: "https://chatgpt.com" },
      })
    ).status,
  ).toBe(200);
  expect(
    (rendered._meta as { showai: { inline: string } }).showai.inline,
  ).toContain("data-showai-inline-root");
  const denied = await anonymous.callTool({
    name: "pages_list",
    arguments: { projectId },
  });
  expect(denied.isError).toBe(true);
  expect(denied._meta).toHaveProperty("mcp/www_authenticate");
  const resource = await anonymous.readResource({
    uri: "ui://showai/reader-v3.html",
  });
  expect(resource.contents[0].mimeType).toBe("text/html;profile=mcp-app");
  const malformed = await anonymous.callTool({
    name: "render_document",
    arguments: {
      document: {
        id: "invalid-kind",
        title: "Invalid custom reference",
        content: {
          type: "doc",
          content: [
            { type: "widget", attrs: { kind: "triangle-area", data: {} } },
          ],
        },
      },
    },
  });
  expect(malformed.isError).toBe(true);
  expect(JSON.stringify(malformed.content)).toContain("kind='custom'");
}, 60_000);

test("a selected-block download and reader expose only the selected content through their URLs", async () => {
  const remote = await client((await authorize()).access_token);
  const created = data(
    await remote.callTool({
      name: "page_create",
      arguments: {
        projectId,
        title: "Excerpts",
        blocks: ["Share this paragraph", "Keep this paragraph private"].map(
          (content) => ({
            kind: "text",
            data: { format: "markdown", content },
          }),
        ),
      },
    }),
  );
  const document = created.document as {
    id: string;
    content: { content: { attrs: { id: string } }[] };
  };
  const blockIds = [document.content.content[0].attrs.id];
  const result = await remote.callTool({
    name: "page_present",
    arguments: { projectId, pageId: document.id, blockIds },
  });
  const receipt = data(result);
  const delivery = receipt.delivery as {
    html: string;
    source: string;
    inline: string;
    selection: { html: string; source: string; blockIds: string[] };
  };
  expect(delivery).toMatchObject({
    scopes: {
      html: "full-page",
      source: "full-page",
      inline: "selected-blocks",
      selection: "selected-blocks",
    },
    selection: { blockIds },
  });
  expect(receipt.display).toMatchObject({
    previewScope: "selected-blocks",
    blockIds,
  });
  for (const url of [
    delivery.html,
    delivery.source,
    delivery.selection.html,
    delivery.selection.source,
  ]) {
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain(
      new URL(url).pathname.split("/").at(-1),
    );
    const body = await response.text();
    expect(body).toContain("Share this paragraph");
    expect(body.includes("Keep this paragraph private")).toBe(
      url === delivery.html || url === delivery.source,
    );
  }
  for (const url of [
    delivery.selection.html,
    delivery.selection.source,
    delivery.inline,
  ])
    for (const full of ["page.html", "page.showai.json", "online.html"])
      expect((await fetch(new URL(full, url), { method: "HEAD" })).status).toBe(
        404,
      );

  const presentTool = (await remote.listTools()).tools.find((tool) => tool.name === "page_present");
  const readerUri = presentTool?._meta?.["openai/outputTemplate"];
  if (typeof readerUri !== "string") throw new Error("Missing MCP reader URI");
  const resource = await remote.readResource({ uri: readerUri });
  const readerResource = resource.contents[0];
  if (!("text" in readerResource)) throw new Error("Missing MCP reader");
  const path = join(directory, "selection-reader.html");
  await writeFile(path, readerResource.text);
  const browser = await chromium.launch({
    headless: true,
    executablePath: await readingBrowserExecutable(),
  });
  try {
    const reader = await browser.newPage({ locale: "en-US" });
    await reader.goto(pathToFileURL(path).href);
    await reader.evaluate(
      (result) =>
        window.postMessage(
          {
            jsonrpc: "2.0",
            method: "ui/notifications/tool-result",
            params: result,
          },
          "*",
        ),
      result,
    );
    await reader.getByText("Share this paragraph", { exact: true }).waitFor();
    expect(
      await reader
        .getByText("Keep this paragraph private", { exact: true })
        .count(),
    ).toBe(0);
    await reader.getByText("Selection files", { exact: true }).click();
    expect(
      await reader
        .getByRole("link", { name: "Selected blocks HTML" })
        .getAttribute("href"),
    ).toBe(delivery.selection.html);
    expect(
      await reader
        .getByRole("link", { name: "Selected blocks source" })
        .getAttribute("href"),
    ).toBe(delivery.selection.source);
    expect(await reader.locator("#files a").count()).toBe(2);
    const standalone = join(directory, "selected-blocks.html");
    await writeFile(
      standalone,
      await (await fetch(delivery.selection.html)).text(),
    );
    await reader.goto(pathToFileURL(standalone).href);
    await reader.getByText("Share this paragraph", { exact: true }).waitFor();
    await reader.locator(".portable-options-trigger").click();
    const download = reader.waitForEvent("download");
    await reader
      .getByRole("button", {
        name: /download selected blocks source|下载选区源文件/i,
      })
      .click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.selection\.showai\.json$/);
    const source = JSON.parse(await readFile(await file.path(), "utf8"));
    expect(source.selection.blockIds).toEqual(blockIds);
    expect(JSON.stringify(source.document)).not.toContain(
      "Keep this paragraph private",
    );
  } finally {
    await browser.close();
  }
}, 60_000);

test("a text-only remote client writes the same synchronized page seen by the desktop and preserves stale-write conflicts", async () => {
  const credentials = await authorize(),
    remote = await client(credentials.access_token);
  const projects = data(
    await remote.callTool({ name: "projects_list" }),
  ) as unknown as { id: string }[];
  expect(projects.map((p) => p.id)).toEqual([projectId]);
  const created = await remote.callTool({
    name: "page_create",
    arguments: { projectId, title: "Created by a text-only agent" },
  });
  const record = data(created) as {
    document: { id: string };
    hash: string;
    revision: string;
  };
  const listed = data(
    await remote.callTool({ name: "pages_list", arguments: { projectId } }),
  );
  expect(Array.isArray(listed)).toBe(true);
  expect(created.structuredContent).toMatchObject({
    synchronization: { state: "synced", projectId },
  });
  await syncManager(local.store.root).run(projectId);
  expect(
    (await local.store.readPage(projectId, record.document.id)).document.title,
  ).toBe("Created by a text-only agent");
  const initial = data(
    await remote.callTool({
      name: "page_read",
      arguments: { projectId, pageId: record.document.id, rendered: false },
    }),
  ) as { hash: string; revision: string; document: { title: string } };
  const onDesktop = await local.store.readPage(projectId, record.document.id);
  await local.savePage(
    projectId,
    record.document.id,
    { ...onDesktop.document, title: "Human edited the shared page" },
    onDesktop.hash,
    undefined,
    undefined,
    onDesktop.revision,
  );
  await syncManager(local.store.root).run(projectId);
  const stale = await remote.callTool({
    name: "page_save",
    arguments: {
      projectId,
      pageId: record.document.id,
      response: "receipt",
      document: { ...initial.document, title: "Stale replacement" },
      baseHash: initial.hash,
      baseRevision: initial.revision,
    },
  });
  const retained = data(stale) as {
    pageId: string;
    retainedSyncConflicts: { variants: { pageId: string; title: string }[] }[];
  };
  expect(retained.pageId).not.toBe(record.document.id);
  expect(stale.structuredContent).toMatchObject({
    synchronization: { state: "synced", projectId },
  });
  expect(retained.retainedSyncConflicts[0].variants).toHaveLength(2);
  expect(
    retained.retainedSyncConflicts[0].variants.some((v) =>
      v.title.startsWith("Human edited the shared page"),
    ),
  ).toBe(true);
  const latest = data(
    await remote.callTool({
      name: "page_read",
      arguments: { projectId, pageId: record.document.id, rendered: false },
    }),
  ) as { document: { title: string } };
  expect(latest.document.title).toContain("Human edited the shared page");
  const shown = await remote.callTool({
    name: "page_present",
    arguments: { projectId, pageId: record.document.id },
  });
  expect(data(shown).title).toContain("Human edited the shared page");
  expect(shown._meta).toHaveProperty("showai");
  const anonymous = await client();
  const privateSource = await anonymous.callTool({
    name: "presentation_source",
    arguments: {
      artifactId: (data(shown).delivery as { artifactId: string }).artifactId,
    },
  });
  expect(privateSource.isError).toBe(true);
  const other = await remote.callTool({
    name: "pages_list",
    arguments: { projectId: "unauthorized-project" },
  });
  expect(other.isError).toBe(true);
}, 120_000);

describe("synchronized HTTP page write receipts", () => {
  let onHeads: (() => Promise<void>) | undefined;
  let proxy: ReturnType<typeof createServer>;
  let gateway: Awaited<ReturnType<typeof startMcpHttpServer>>;
  let remote: Client;
  let local: AgentService;
  let projectId: string;
  let state: string;
  beforeAll(async () => {
    local = new AgentService({ root: join(directory, "receipt-desktop") });
    projectId = (await local.createProject("Write receipts")).id;
    const name = "receipt-writer";
    const account = await post(sync.url + "/api/auth/register", {
      name,
      password: "test-only-passphrase-123",
      device: "desktop",
      registrationKey: "isolated-integration-registration-key",
    });
    const manager = syncManager(local.store.root);
    const connection = await manager.connect({
      url: sync.url,
      token: account.token,
    });
    await manager.attach(connection.id, projectId);
    await manager.stop();
    proxy = createServer(async (req, res) => {
      try {
        if (req.url?.endsWith("/api/projects/heads")) await onHeads?.();
        const upstream = forwardRequest(
          new URL(req.url!, sync.url),
          {
            method: req.method,
            headers: { ...req.headers, host: new URL(sync.url).host },
          },
          (reply) => {
            res.writeHead(reply.statusCode!, reply.headers);
            reply.pipe(res);
          },
        );
        upstream.on("error", (error) => res.destroy(error));
        req.pipe(upstream);
      } catch (error) {
        res.destroy(error instanceof Error ? error : new Error(String(error)));
      }
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const syncUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}${new URL(sync.url).pathname}`;
    state = join(directory, "gateway-race");
    gateway = await startMcpHttpServer({
      stateDirectory: state,
      syncServers: [syncUrl],
      port: 0,
    });
    const credentials = await authorize(undefined, undefined, {
      gateway: gateway.url,
      syncUrl,
      project: projectId,
      name,
    });
    remote = await client(credentials.access_token, gateway.url);
  }, 60_000);
  afterAll(async () => {
    await gateway?.close();
    proxy?.closeAllConnections();
    if (proxy)
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    if (local) await syncManager(local.store.root).stop();
  });
  const call = (name: string, args: Record<string, unknown>) =>
    remote.callTool({ name, arguments: { projectId, ...args } });
  const read = async (pageId: string) =>
    data(await call("page_read", { pageId, rendered: false })) as {
      document: ShowDocument;
      hash: string;
      revision: string;
    };
  const desktopSync = async () => {
    const status = await syncManager(local.store.root).run(projectId);
    expect(status.projects.find((p) => p.projectId === projectId)?.status).toBe(
      "synced",
    );
  };
  const profiles = ["receipt", "source", "full"] as const;
  const cases = [
    "uncontested",
    "before-call",
    "before-upload",
    "merge",
  ].flatMap((timing) => profiles.flatMap((profile) => {
    const writes = timing === "before-upload"
      ? ["page_apply", "page_save"]
      : [profile === "source" ? "page_save" : "page_apply"];
    return writes.map((write) => [timing, profile, write] as const);
  }));
  test.each(cases)(
    "returns the saved page for %s with the %s response to %s",
    async (timing, profile, write) => {
      const created = data(
        await call("page_create", { title: "Shared title" }),
      );
      const original = (created.document as ShowDocument).id;
      const initial = await read(original);
      await desktopSync();
      const desktop = await local.store.readPage(projectId, original);
      let publications = 0;
      const publishDesktop = async () => {
        await local.savePage(
          projectId,
          original,
          {
            ...desktop.document,
            ...(timing === "merge"
              ? { title: "Desktop title" }
              : { icon: "desktop" }),
          },
          desktop.hash,
          undefined,
          undefined,
          desktop.revision,
        );
        await desktopSync();
        publications++;
      };
      if (timing === "before-call") await publishDesktop();
      if (timing === "before-upload" || timing === "merge") {
        const [grant] = await readdir(join(state, "replicas"));
        const replica = new AgentService({
          root: join(state, "replicas", grant),
        });
        onHeads = async () => {
          if (
            (await replica.store.readPage(projectId, original)).document
              .icon === "agent"
          ) {
            onHeads = undefined;
            await publishDesktop();
          }
        };
      }
      const result = await call(write, {
        pageId: original,
        baseHash: initial.hash,
        baseRevision: initial.revision,
        ...(profile === "receipt" ? {} : { response: profile }),
        ...(write === "page_save"
          ? { document: { ...initial.document, icon: "agent" } }
          : {
              operations: [{ type: "page.set", fields: { icon: "agent" } }],
            }),
      });
      onHeads = undefined;
      const saved = data(result);
      expect(publications).toBe(timing === "uncontested" ? 0 : 1);
      expect(result.structuredContent).toMatchObject({
        synchronization: { state: "synced", projectId },
      });
      const text = (result.content as { type: string; text: string }[]).find(
        (item) => item.type === "text",
      )!;
      expect(JSON.parse(text.text)).toEqual(result.structuredContent);
      const pageId = String(saved.pageId);
      const current = await read(pageId);
      expect(saved).toMatchObject({
        pageId: current.document.id,
        title: current.document.title,
        hash: current.hash,
        revision: current.revision,
        openUrl: `showai://project/${projectId}/page/${pageId}`,
      });
      expect(current.document.icon).toBe("agent");
      if (profile === "receipt") expect(saved.document).toBeUndefined();
      else expect(saved.document).toEqual(current.document);
      await desktopSync();
      const downloaded = await local.store.readPage(projectId, pageId);
      expect(downloaded.hash).toBe(current.hash);
      if (timing === "before-call" || timing === "before-upload") {
        expect(pageId).not.toBe(original);
        expect(saved.retainedSyncConflicts).toMatchObject([
          {
            originalPageId: original,
            originalOpenUrl: `showai://project/${projectId}/page/${original}`,
            variants: expect.arrayContaining(
              [{ pageId: original }, { pageId }].map((v) =>
                expect.objectContaining(v),
              ),
            ),
          },
        ]);
        const records = (
          await syncManager(local.store.root).retainedConflicts(projectId)
        ).filter((record) => record.originalPageId === original);
        expect(records).toHaveLength(1);
        expect(records[0].variants).toHaveLength(2);
        expect(saved.retainedSyncConflicts).toMatchObject(records);
        expect((await read(original)).document.icon).toBe("desktop");
        const followup = data(
          await call("page_apply", {
            pageId,
            baseHash: saved.hash,
            baseRevision: saved.revision,
            operations: [
              { type: "page.set", fields: { title: "Continued on copy" } },
            ],
          }),
        );
        expect(followup).toMatchObject({
          pageId,
          title: "Continued on copy",
        });
        expect(followup.retainedSyncConflicts).toBeUndefined();
        await desktopSync();
        expect((await local.store.readPage(projectId, pageId)).hash).toBe(
          followup.hash,
        );
        expect(
          (await local.store.readPage(projectId, original)).document.icon,
        ).toBe("desktop");
      } else {
        expect(pageId).toBe(original);
        expect(saved.retainedSyncConflicts).toBeUndefined();
        if (timing === "merge") expect(saved.title).toBe("Desktop title");
      }
      if (timing === "uncontested") {
        const missing = await call(write, {
          pageId,
          baseHash: current.hash,
          ...(write === "page_save"
            ? { document: current.document }
            : { operations: [] }),
        });
        expect(missing.isError).toBe(true);
        expect(JSON.stringify(missing.structuredContent)).toContain(
          "baseRevision",
        );
      }
      const evidence = process.env.SHOWAI_TEST_EVIDENCE_ROOT;
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await writeFile(
          join(evidence, `http-page-${timing}-${profile}-${write}.json`),
          JSON.stringify(
            {
              timing,
              profile,
              write,
              originalPageId: original,
              desktopPublications: publications,
              receipt: result.structuredContent,
              gatewayRead: {
                pageId: current.document.id,
                icon: current.document.icon,
                hash: current.hash,
                revision: current.revision,
              },
              desktopRead: {
                pageId: downloaded.document.id,
                icon: downloaded.document.icon,
                hash: downloaded.hash,
                revision: downloaded.revision,
              },
            },
            null,
            2,
          ) + "\n",
        );
      }
    },
    60_000,
  );
  test("a desktop ABA edit requires the new revision even when the Page hash matches", async () => {
    const created = data(await call("page_create", { title: "Baseline" }));
    const pageId = (created.document as ShowDocument).id;
    const baseline = await read(pageId);
    await desktopSync();
    for (const title of ["Intervening version", baseline.document.title]) {
      const current = await local.store.readPage(projectId, pageId);
      await local.savePage(
        projectId,
        pageId,
        { ...current.document, title },
        current.hash,
        undefined,
        undefined,
        current.revision,
      );
      await desktopSync();
    }
    const restored = await read(pageId);
    expect(restored.hash).toBe(baseline.hash);
    expect(restored.revision).not.toBe(baseline.revision);
    for (const name of ["page_apply", "page_save"]) {
      const attempt = await call(name, {
        pageId,
        baseHash: baseline.hash,
        baseRevision: baseline.revision,
        ...(name === "page_save"
          ? { document: { ...baseline.document, title: "Stale edit" } }
          : {
              operations: [
                { type: "page.set", fields: { title: "Stale edit" } },
              ],
            }),
      });
      expect(attempt.isError).toBe(true);
      expect(attempt.structuredContent).toMatchObject({
        error: { code: "CONFLICT" },
      });
    }
    expect((await read(pageId)).revision).toBe(restored.revision);
  }, 60_000);
});

test("anonymous custom component source compiles with pinned versions and is returned as reusable source", async () => {
  const anonymous = await client();
  const source = {
    manifest: {
      id: "public-interaction",
      name: "Public interaction",
      version: "1.0.0",
      description: "A supplied, editable interaction",
      scenarios: ["Independent presentation"],
      entry: "index.tsx",
      defaultData: { label: "Open details" },
      examples: [{ name: "Default", data: { label: "Open details" } }],
    },
    schema: {
      type: "object",
      properties: { label: { type: "string" } },
      required: ["label"],
      additionalProperties: false,
    },
    source:
      'import React,{useState} from "react";export default function Example({data}){const [open,setOpen]=useState(false);return <section><button onClick={()=>setOpen(!open)}>{data.label}</button>{open&&<p>Details supplied by the author.</p>}</section>}',
  };
  const result = await anonymous.callTool({
    name: "render_document",
    arguments: {
      document: {
        id: "public-example",
        title: "Editable public interaction",
        content: {
          type: "doc",
          content: [
            {
              type: "widget",
              attrs: {
                id: "interaction",
                kind: "custom",
                data: {
                  componentId: "public-interaction",
                  version: "1.0.0",
                  props: { label: "Show the explanation" },
                },
              },
            },
          ],
        },
      },
      componentSources: [source],
    },
  });
  const delivery = data(result).delivery as { source: string };
  const artifact = await (await fetch(delivery.source)).json();
  expect(artifact.components[0].id).toBe("public-interaction");
  expect(artifact.componentSources[0].source).toBe(source.source);
  expect(artifact.document.content.content[0].attrs.data.integrity).toMatch(
    /^sha256-/,
  );
  expect(
    (result._meta as { showai: { inline: string } }).showai.inline,
  ).toContain("data-showai-inline-root");
}, 60_000);

test("an oversized inline view preserves complete HTML/source and can select a smaller independent preview", async () => {
  const anonymous = await client();
  const document = {
    id: "large-public-page",
    title: "Independent large output",
    content: {
      type: "doc",
      content: [
        {
          type: "widget",
          attrs: {
            id: "summary",
            kind: "text",
            data: {
              content: "## Summary\nA selected standalone preview.",
              format: "markdown",
            },
          },
        },
        ...Array.from({ length: 3 }, (_, index) => ({
          type: "widget",
          attrs: {
            id: `large-${index}`,
            kind: "text",
            data: {
              content: randomBytes(400_000).toString("base64"),
              format: "plain",
            },
          },
        })),
      ],
    },
  };
  const full = data(
    await anonymous.callTool({
      name: "render_document",
      arguments: { document },
    }),
  );
  expect(full.inlineError).toBeTruthy();
  expect((full.delivery as { html: string }).html).toMatch(/^http/);
  const selected = await anonymous.callTool({
    name: "render_document",
    arguments: { document, blockIds: ["summary"] },
  });
  expect(data(selected).inlineError).toBeUndefined();
  const source = await (
    await fetch((data(selected).delivery as { source: string }).source)
  ).json();
  expect(source.document.content.content).toHaveLength(4);
  expect(
    (selected._meta as { showai: { inline: string } }).showai.inline,
  ).toContain("data-showai-inline-root");
}, 60_000);

test("OAuth scope, resource binding, refresh rotation and revocation are enforced", async () => {
  const credentials = await authorize("projects.read"),
    reader = await client(credentials.access_token);
  const denied = await reader.callTool({
    name: "page_create",
    arguments: { projectId, title: "Should not be written" },
  });
  expect(denied.isError).toBe(true);
  expect(denied._meta).toHaveProperty("mcp/www_authenticate");
  const badResource = await fetch(http.url + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: credentials.client_id,
      refresh_token: credentials.refresh_token,
      resource: "https://another-server.example/mcp",
    }),
  });
  expect(badResource.status).toBe(400);
  const refreshed = await post(http.url + "/oauth/token", {
    grant_type: "refresh_token",
    client_id: credentials.client_id,
    refresh_token: credentials.refresh_token,
    resource: http.url + "/mcp",
  });
  const replay = await fetch(http.url + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: credentials.client_id,
      refresh_token: credentials.refresh_token,
    }),
  });
  expect(replay.status).toBe(400);
  await post(http.url + "/oauth/revoke", {
    client_id: credentials.client_id,
    token: refreshed.access_token,
  });
  const revoked = await reader.callTool({ name: "projects_list" });
  expect(revoked.isError).toBe(true);
});

test("authorized HTTP clients use portable template folders, exact stage refs and compact source receipts", async () => {
  const credentials = await authorize(),
    remote = await client(credentials.access_token);
  const saved = data(
    await remote.callTool({
      name: "template_save",
      arguments: {
        projectId,
        input: { bundle: templateFixture("http-guided-template") },
      },
    }),
  );
  expect(saved.document).toBeUndefined();
  const context = data(
    await remote.callTool({
      name: "template_context",
      arguments: {
        projectId,
        templates: [
          {
            id: saved.id,
            version: saved.version,
            integrity: saved.integrity,
            scope: "project",
          },
        ],
      },
    }),
  );
  const binding = context.context as { templates: Record<string, unknown>[] };
  expect(context.components).toHaveLength(1);
  expect(JSON.stringify(context)).not.toContain("index.tsx");
  const whole = (context.templates as { guides: { path: string }[] }[])[0];
  expect(whole.guides.map((guide) => guide.path)).toEqual([
    "guides/method.md",
    "guides/design.md",
  ]);
  const page = data(
    await remote.callTool({
      name: "template_apply",
      arguments: {
        projectId,
        templateId: saved.id,
        version: saved.version,
        integrity: saved.integrity,
        scope: "project",
        title: "HTTP template Page",
      },
    }),
  );
  const document = page.document as { id: string };
  const read = data(
    await remote.callTool({
      name: "page_read",
      arguments: {
        projectId,
        pageId: document.id,
        rendered: false,
        response: "source",
      },
    }),
  );
  expect(read.document).toBeDefined();
  expect(read.markdown).toBeUndefined();
  expect(read.projectId).toBe(projectId);
  const changed = data(
    await remote.callTool({
      name: "page_apply",
      arguments: {
        projectId,
        pageId: document.id,
        baseHash: read.hash,
        baseRevision: read.revision,
        operations: [{ type: "page.set", fields: { title: "HTTP revised" } }],
        response: "receipt",
      },
    }),
  );
  expect(changed.document).toBeUndefined();
  expect(changed.hash).not.toBe(read.hash);
  const other = data(
    await remote.callTool({
      name: "template_context",
      arguments: {
        projectId,
        templates: [{ id: "paper-explainer", scope: "builtin" }],
      },
    }),
  );
  expect(
    (other.context as { templates: { id: string }[] }).templates[0].id,
  ).toBe("paper-explainer");
  const original = data(
    await remote.callTool({
      name: "template_context",
      arguments: { projectId, templates: binding.templates },
    }),
  );
  expect(
    (original.context as { templates: { id: string }[] }).templates[0].id,
  ).toBe(saved.id);
});

test("HTTP parameter queries preserve v2 semantics, anonymous compatibility and reject invalid input", async () => {
  const credentials = await authorize(),
    remote = await client(credentials.access_token),
    source = parameterComponent("http-region-reader");
  const saved = data(
    await remote.callTool({
      name: "component_save",
      arguments: { projectId, source },
    }),
  );
  const query = {
    projectId,
    kind: "component",
    id: saved.id,
    scope: "project",
    version: saved.version,
    integrity: saved.integrity,
    view: "parameters",
    parameterPath: "slides[].regions[].box",
  };
  const reference = data(
    await remote.callTool({ name: "catalog_describe", arguments: query }),
  );
  expect(reference.definitionValidated).toBe(true);
  expect(reference.entries).toHaveLength(5);
  const cached = data(
    await remote.callTool({
      name: "catalog_describe",
      arguments: { ...query, knownHash: reference.hash },
    }),
  );
  expect(cached.unchanged).toBe(true);
  expect(cached.entries).toBeUndefined();
  const document = {
    id: "invalid-http-region",
    title: "Invalid region",
    content: {
      type: "doc",
      content: [
        {
          type: "widget",
          attrs: {
            id: "regions",
            kind: "custom",
            data: {
              componentId: saved.id,
              version: saved.version,
              integrity: saved.integrity,
              props: { ...source.manifest.defaultData, selected: "not-an-id" },
            },
          },
        },
      ],
    },
  };
  const refused = await remote.callTool({
    name: "page_create",
    arguments: { projectId, document },
  });
  expect(refused.isError).toBe(true);
  const anonymous = await client();
  const publicRef = data(
    await anonymous.callTool({
      name: "public_catalog_describe",
      arguments: {
        id: "text",
        kind: "component",
        view: "parameters",
        parameterLimit: 1,
      },
    }),
  );
  expect(publicRef.entries).toHaveLength(1);
  expect(publicRef.protocol).toBe("showai-component-parameters-v1");
  const privateRef = await anonymous.callTool({
    name: "catalog_describe",
    arguments: query,
  });
  expect(privateRef.isError).toBe(true);
}, 60000);

test("account authorization discovers future projects and creates synchronized cloud projects with safe retries", async () => {
  const tokens = await authorize(
    "projects.read projects.write projects.create",
    "account",
  );
  const remote = await client(tokens.access_token);
  const operationId = crypto.randomUUID();
  const result = data(
    await remote.callTool({
      name: "project_create",
      arguments: { name: "Created from ChatGPT", operationId },
    }),
  );
  const id = (result.project as { id: string }).id;
  expect((result.synchronization as { state: string }).state).toBe("synced");
  const again = data(
    await remote.callTool({
      name: "project_create",
      arguments: { name: "Created from ChatGPT", operationId },
    }),
  );
  expect((again.project as { id: string }).id).toBe(id);
  const changed = await remote.callTool({
    name: "project_create",
    arguments: { name: "Different request", operationId },
  });
  expect(changed.isError).toBe(true);
  const localFuture = await local.createProject(
    "Added locally after authorization",
  );
  const manager = syncManager(local.store.root);
  const connection = (await manager.configuration()).connections[0];
  await manager.attach(connection.id, localFuture.id);
  await manager.stop();
  const projects = data(
    await remote.callTool({ name: "projects_list", arguments: {} }),
  ) as unknown as { id: string }[];
  expect(projects.map((p) => p.id)).toEqual(
    expect.arrayContaining([projectId, id, localFuture.id]),
  );
  const pages = data(
    await remote.callTool({ name: "pages_list", arguments: { projectId: id } }),
  );
  expect(pages).toEqual([]);
  const selectedTokens = await authorize();
  const selected = await client(selectedTokens.access_token);
  const selectedProjects = data(
    await selected.callTool({ name: "projects_list", arguments: {} }),
  ) as unknown as { id: string }[];
  expect(selectedProjects.map((p) => p.id)).toEqual([projectId]);
  expect(
    (
      await selected.callTool({
        name: "pages_list",
        arguments: { projectId: id },
      })
    ).isError,
  ).toBe(true);
  const readOnly = await client(
    (await authorize("projects.read", "account")).access_token,
  );
  expect(
    (
      await readOnly.callTool({
        name: "project_create",
        arguments: { name: "Forbidden" },
      })
    ).isError,
  ).toBe(true);
});

test("remote management persists real folders, dependencies, sidebar preferences and scoped drafts", async () => {
  const manager = syncManager(local.store.root);
  const a = await local.createProject("Remote workspace source"),
    b = await local.createProject("Remote workspace destination");
  const connection = (await manager.configuration()).connections[0];
  for (const p of [a, b]) {
    await manager.attach(connection.id, p.id);
    await manager.stop();
  }
  const c = await managementClient();
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    data(
      await c.callTool({ name, arguments: { projectId: a.id, ...args } }),
    ) as any;
  const tools = (await c.listTools()).tools;
  expect(
    (
      tools.find((t) => t.name === "page_export")!.inputSchema.properties!
        .format as any
    ).enum,
  ).toEqual(["html", "inline"]);
  for (const name of ["page_create", "page_save"]) {
    expect(
      tools.find((t) => t.name === name)!.inputSchema.properties,
    ).not.toHaveProperty("components");
    expect(
      tools.find((t) => t.name === name)!.inputSchema.properties,
    ).not.toHaveProperty("remoteComponents");
  }
  const folder = await call("organization_update", {
    action: "create_folder",
    name: "Promotion",
    icon: "📁",
  });
  const child = await call("organization_update", {
    action: "create_folder",
    name: "Sources",
    parentId: folder.id,
  });
  await call("organization_update", {
    action: "update_folder",
    folderId: folder.id,
    name: "Launch",
    pinned: true,
    archived: true,
  });
  expect(await call("organization_read", { action: "folders" })).toEqual([]);
  expect(
    await call("organization_read", {
      action: "folders",
      includeArchived: true,
    }),
  ).toHaveLength(2);
  await call("organization_update", {
    action: "update_folder",
    folderId: folder.id,
    archived: false,
  });
  await call("organization_update", {
    action: "move",
    kind: "folder",
    id: child.id,
    parentId: null,
  });
  await call("organization_update", {
    action: "sort",
    parentId: null,
    sortBy: "name",
  });
  const source = parameterComponent("workspace-move-reader");
  const component = await call("component_save", { source });
  const page = await call("page_create", {
    title: "Move dependencies",
    parentId: folder.id,
    document: {
      id: "transfer-input",
      title: "Move dependencies",
      content: {
        type: "doc",
        content: [
          {
            type: "widget",
            attrs: {
              id: "transfer-widget",
              kind: "custom",
              data: {
                componentId: component.id,
                version: component.version,
                integrity: component.integrity,
                props: source.manifest.defaultData,
              },
            },
          },
        ],
      },
    },
  });
  const refs = await call("catalog_references", {
    kind: "component",
    id: component.id,
    version: component.version,
  });
  expect(
    refs.items.some((item: any) => item.blockId === "transfer-widget"),
  ).toBe(true);
  expect(
    refs.items.every((item: any) =>
      item.source.startsWith(`projects/${a.id}/`),
    ),
  ).toBe(true);
  const selected = await client((await authorize()).access_token);
  expect(
    (
      await selected.callTool({
        name: "organization_update",
        arguments: {
          action: "move",
          projectId,
          destinationProjectId: b.id,
          kind: "page",
          id: "unread-page",
          parentId: null,
          baseHash: "invalid",
        },
      })
    ).isError,
  ).toBe(true);
  const movedResult = await c.callTool({
    name: "organization_update",
    arguments: {
      action: "move",
      projectId: a.id,
      destinationProjectId: b.id,
      kind: "page",
      id: page.document.id,
      parentId: null,
      baseHash: page.hash,
      baseRevision: page.revision,
    },
  });
  const moved = data(movedResult) as any;
  expect(
    (movedResult.structuredContent as any).synchronizations.map(
      (s: any) => s.state,
    ),
  ).toEqual(["synced", "synced"]);
  expect(moved.page.revision).toMatch(/^[a-f0-9]+$/);
  expect(moved.page).not.toHaveProperty("path");
  expect(await call("pages_list")).toEqual([]);
  expect(
    await call("catalog_describe", {
      projectId: b.id,
      kind: "component",
      id: component.id,
      version: component.version,
      integrity: component.integrity,
    }),
  ).toBeTruthy();
  expect(
    (
      await call("catalog_references", {
        projectId: b.id,
        kind: "component",
        id: component.id,
      })
    ).items.some((item: any) => item.blockId === "transfer-widget"),
  ).toBe(true);
  const sidebar = await call("organization_update", {
    action: "create_group",
    name: "Research",
  });
  const group = sidebar.groups.find((g: any) => g.name === "Research");
  await call("organization_update", {
    action: "move_project",
    sectionId: group.id,
  });
  await call("organization_update", {
    action: "move_project",
    projectId: b.id,
    sectionId: group.id,
    relativeProjectId: a.id,
    placement: "before",
  });
  expect(
    (await call("organization_read", { action: "sidebar" })).projectGroups[
      a.id
    ],
  ).toBe(group.id);
  await call("organization_update", {
    action: "update_group",
    sidebarGroupId: group.id,
    name: "Active research",
  });
  const draft = await call("draft_write", {
    action: "save",
    projectId: b.id,
    kind: "page",
    resourceId: page.document.id,
    clientId: "remote-editor",
    sequence: 1,
    content: moved.page.document,
    baseRevision: moved.page.revision,
    baseContent: moved.page.document,
  });
  expect(
    (
      await call("draft_read", {
        action: "read",
        projectId: b.id,
        draftId: draft.id,
      })
    ).content.id,
  ).toBe(page.document.id);
  expect(
    (
      await c.callTool({
        name: "draft_read",
        arguments: { action: "read", projectId: a.id, draftId: draft.id },
      })
    ).isError,
  ).toBe(true);
  expect(
    (await call("draft_read", { action: "list", projectId: b.id }))[0].id,
  ).toBe(draft.id);
  await call("draft_write", {
    action: "complete",
    projectId: b.id,
    draftId: draft.id,
    generation: draft.generation,
    revision: moved.page.revision,
  });
  const payload = {
    root: "authored root",
    home: "authored home",
    binding: { sourceDirectory: "authored data" },
  };
  const packageDraft = await call("draft_write", {
    action: "save",
    kind: "component",
    resourceId: "authored-metadata-keys",
    clientId: "remote-editor",
    content: payload,
  });
  expect(
    (await call("draft_read", { action: "read", draftId: packageDraft.id }))
      .content,
  ).toEqual(payload);
  await call("draft_remove", {
    draftId: packageDraft.id,
    generation: packageDraft.generation,
  });
  await call("organization_update", {
    action: "update_project",
    name: "Managed remotely",
    icon: "🧠",
    pinned: true,
    archived: true,
  });
  expect(
    (await c.callTool({ name: "projects_list", arguments: {} }))
      .structuredContent,
  ).toBeTruthy();
  const archived = data(
    await c.callTool({
      name: "projects_list",
      arguments: { includeArchived: true },
    }),
  ) as unknown as any[];
  expect(archived.find((p) => p.id === a.id)).toMatchObject({
    name: "Managed remotely",
    archived: true,
  });
  await call("organization_update", {
    action: "update_project",
    archived: false,
  });
  await manager.run(a.id);
  await manager.run(b.id);
  await manager.stop();
  expect(await local.store.readProject(a.id)).toMatchObject({
    name: "Managed remotely",
    pinned: true,
    icon: "🧠",
    sortBy: "name",
  });
  expect(
    (await local.store.listFolders(a.id)).find((f) => f.id === child.id)!
      .parentId,
  ).toBe(null);
  expect(await local.store.readPage(b.id, page.document.id)).toBeTruthy();
  const readOnly = await client(
    (await authorize("projects.read", "account")).access_token,
  );
  for (const [name, args] of [
    ["organization_update", { action: "create_folder", name: "Denied" }],
    ["organization_update", { action: "update_project", name: "Denied" }],
    ["organization_update", { action: "sort", parentId: null, sortBy: "name" }],
    [
      "draft_write",
      {
        action: "complete",
        draftId: "0".repeat(64),
        generation: "00000000-0000-4000-8000-000000000000",
        revision: "r",
      },
    ],
    ["organization_update", { action: "create_group", name: "Denied" }],
  ] as const) {
    const denied = await readOnly.callTool({
      name,
      arguments: { projectId: a.id, ...args },
    });
    expect(denied.isError).toBe(true);
    expect(denied._meta?.["mcp/www_authenticate"]).toBeTruthy();
  }
  expect(
    (
      await c.callTool({
        name: "page_create",
        arguments: {
          projectId: a.id,
          title: "Rejected opaque input",
          components: [],
        },
      })
    ).isError,
  ).toBe(true);
  expect(
    (
      await c.callTool({
        name: "page_export",
        arguments: {
          projectId: b.id,
          pageId: page.document.id,
          format: "site",
        },
      })
    ).isError,
  ).toBe(true);
}, 120000);

test("remote management rechecks viewer/editor membership and administrator-only archive changes", async () => {
  const c = await managementClient();
  const p = data(
    await c.callTool({
      name: "project_create",
      arguments: { name: "Membership boundary" },
    }),
  ) as any;
  const id = p.project.id;
  const backup = await post(sync.url + "/api/auth/register", {
    name: "management-backup-admin",
    password: "management-backup-password",
    registrationKey: "isolated-integration-registration-key",
  });
  const invitation = await post(
    sync.url + `/api/projects/${id}/invites`,
    { role: "admin" },
    account.token,
  );
  await post(
    sync.url + "/api/invites/accept",
    { invite: invitation.invite },
    backup.token,
  );
  const changeRole = async (role: string) => {
    const response = await fetch(sync.url + `/api/projects/${id}/members`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${backup.token}`,
      },
      body: JSON.stringify({ userId: account.user.id, role }),
    });
    expect(response.ok, await response.text()).toBe(true);
  };
  await changeRole("viewer");
  expect(
    (
      await c.callTool({
        name: "organization_update",
        arguments: {
          action: "create_folder",
          projectId: id,
          name: "Denied viewer write",
        },
      })
    ).isError,
  ).toBe(true);
  expect(
    (
      await c.callTool({
        name: "organization_update",
        arguments: {
          action: "move",
          projectId,
          destinationProjectId: id,
          kind: "page",
          id: "unread",
          parentId: null,
        },
      })
    ).isError,
  ).toBe(true);
  await changeRole("editor");
  data(
    await c.callTool({
      name: "organization_update",
      arguments: {
        action: "create_folder",
        projectId: id,
        name: "Allowed editor write",
      },
    }),
  );
  expect(
    (
      await c.callTool({
        name: "organization_update",
        arguments: { action: "update_project", projectId: id, archived: true },
      })
    ).isError,
  ).toBe(true);
  expect(
    data(
      await c.callTool({
        name: "organization_read",
        arguments: { action: "folders", projectId: id },
      }),
    ) as unknown as any[],
  ).toHaveLength(1);
  data(
    await c.callTool({
      name: "organization_update",
      arguments: {
        action: "update_project",
        projectId: id,
        name: "Editor renamed content",
      },
    }),
  );
  await changeRole("admin");
  data(
    await c.callTool({
      name: "organization_update",
      arguments: { action: "update_project", projectId: id, archived: true },
    }),
  );
  data(
    await c.callTool({
      name: "organization_update",
      arguments: { action: "update_project", projectId: id, archived: false },
    }),
  );
}, 60000);

test("third-party login rejects CSRF and reports unconfigured providers without leaking polling credentials", async () => {
  const redirect = "http://127.0.0.1:12345/callback";
  const registration = await post(http.url + "/oauth/register", {
    redirect_uris: [redirect],
  });
  const query = new URLSearchParams({
    client_id: registration.client_id,
    response_type: "code",
    redirect_uri: redirect,
    code_challenge: createHash("sha256")
      .update("test-verifier")
      .digest("base64url"),
    code_challenge_method: "S256",
  });
  const response = await fetch(http.url + "/oauth/authorize?" + query),
    html = await response.text();
  expect(html).toContain("使用 GitHub 登录");
  expect(html).toContain("使用 Google 登录");
  const flow = html.match(/name="flow" value="([^\"]+)"/)![1],
    csrf = html.match(/name="csrf" value="([^\"]+)"/)![1];
  const headers = {
    "content-type": "application/x-www-form-urlencoded",
    cookie: response.headers.get("set-cookie")!.split(";")[0],
    origin: http.url,
  };
  const missing = await fetch(http.url + "/oauth/external/start", {
    method: "POST",
    headers,
    body: new URLSearchParams({
      flow,
      csrf,
      server: sync.url,
      provider: "github",
    }),
  });
  expect(await missing.text()).toContain("此服务器尚未启用这种登录方式");
  const invalid = await fetch(http.url + "/oauth/external/start", {
    method: "POST",
    headers,
    body: new URLSearchParams({
      flow,
      csrf: "wrong",
      server: sync.url,
      provider: "google",
    }),
  });
  expect(invalid.status).toBe(400);
});

test("social login resumes a completed upstream account flow without exposing its session or polling secret", async () => {
  const root = join(directory, "social-server"),
    vaultKey = "e".repeat(64);
  const social = await startSyncServer({
    home: root,
    port: 0,
    vaultKey,
    githubLogin: { clientId: "test-client", clientSecret: "test-secret" },
    registrationKey: "social-test-register",
  });
  const gateway = await startMcpHttpServer({
    stateDirectory: join(directory, "social-gateway"),
    syncServers: [social.url],
    port: 0,
  });
  const db = new SQLiteMetadata(join(root, "metadata.sqlite"));
  try {
    const user = await post(social.url + "/api/auth/register", {
      name: "social-user",
      password: "social-test-password-123",
      registrationKey: "social-test-register",
    });
    const redirect = "http://127.0.0.1:12345/callback";
    const registration = await post(gateway.url + "/oauth/register", {
      redirect_uris: [redirect],
    });
    const query = new URLSearchParams({
      client_id: registration.client_id,
      response_type: "code",
      redirect_uri: redirect,
      code_challenge: createHash("sha256")
        .update("test-verifier")
        .digest("base64url"),
      code_challenge_method: "S256",
    });
    const start = await fetch(gateway.url + "/oauth/authorize?" + query),
      initial = await start.text();
    const flow = initial.match(/name="flow" value="([^\"]+)"/)![1],
      csrf = initial.match(/name="csrf" value="([^\"]+)"/)![1];
    const headers = {
      "content-type": "application/x-www-form-urlencoded",
      cookie: start.headers.get("set-cookie")!.split(";")[0],
      origin: gateway.url,
    };
    const response = await fetch(gateway.url + "/oauth/external/start", {
      method: "POST",
      headers,
      body: new URLSearchParams({
        flow,
        csrf,
        server: social.url,
        provider: "github",
      }),
    });
    const html = await response.text();
    expect(html).toContain("https://github.com/login/oauth/authorize");
    expect(html).not.toContain("pollSecret");
    const pending = await fetch(gateway.url + "/oauth/external/finish", {
      method: "POST",
      headers,
      body: new URLSearchParams({ flow, csrf }),
    });
    expect(await pending.text()).toContain("登录尚未完成");
    const row = (
      await db.all<{ id: string; secret: string }>(
        "SELECT id,secret FROM login_flows WHERE provider='github'",
      )
    )[0];
    const cipher = new AccountCipher(vaultKey),
      context = "showai-login:" + row.id;
    const secret = await cipher.open<Record<string, unknown>>(
      context,
      row.secret,
    );
    await db.run(
      "INSERT INTO login_identities(provider,subject,user_id,email,created_at) VALUES('github','social-subject',?,NULL,?)",
      [user.user.id, new Date().toISOString()],
    );
    const code = "ABCD2345";
    await db.run(
      "UPDATE login_flows SET status='completed',secret=? WHERE id=?",
      [
        await cipher.seal(context, {
          ...secret,
          externalIdentity: { subject: "social-subject", name: "social-user" },
          completionDigest: await hash(`${row.id}:${code}`),
        }),
        row.id,
      ],
    );
    const awaiting = await fetch(gateway.url + "/oauth/external/finish", {
      method: "POST",
      headers,
      body: new URLSearchParams({ flow, csrf }),
    });
    const prompt = await awaiting.text();
    expect(prompt).toContain("请输入登录页面显示的完成码");
    expect(prompt).toContain('name="completionCode"');
    const finish = await fetch(gateway.url + "/oauth/external/finish", {
      method: "POST",
      headers,
      body: new URLSearchParams({ flow, csrf, completionCode: "abcd-2345" }),
    });
    const consent = await finish.text();
    expect(consent).toContain("social-user");
    expect(consent).toContain('value="account"');
    expect(consent).not.toContain(user.token);
  } finally {
    db.close();
    await gateway.close();
    await social.close();
  }
});

test("a real browser completes provider start and password consent back to the client redirect", async () => {
  const root = join(directory, "browser-auth-server");
  const social = await startSyncServer({
    home: root,
    port: 0,
    vaultKey: "f".repeat(64),
    githubLogin: { clientId: "test-client", clientSecret: "test-secret" },
    registrationKey: "browser-test-register",
  });
  const gateway = await startMcpHttpServer({
    stateDirectory: join(directory, "browser-auth-gateway"),
    syncServers: [social.url],
    port: 0,
  });
  const received: string[] = [];
  const callback = createServer((request, response) => {
    received.push(request.url!);
    response.end("returned");
  });
  await new Promise<void>((done) => callback.listen(0, "127.0.0.1", done));
  const address = callback.address();
  if (!address || typeof address === "string")
    throw new Error("Callback server unavailable");
  const redirect = `http://localhost:${address.port}/callback`;
  const browser = await chromium.launch({
    executablePath: await readingBrowserExecutable(),
  });
  try {
    await post(social.url + "/api/auth/register", {
      name: "browser-user",
      password: "browser-test-password-123",
      registrationKey: "browser-test-register",
    });
    const registration = await post(gateway.url + "/oauth/register", {
      client_name: "Browser client",
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
    });
    const query = new URLSearchParams({
      client_id: registration.client_id,
      response_type: "code",
      redirect_uri: redirect,
      code_challenge: createHash("sha256")
        .update("browser-verifier")
        .digest("base64url"),
      code_challenge_method: "S256",
      scope: "projects.read projects.write",
      state: "browser-state",
    });
    const page = await browser.newPage();
    await page.goto(gateway.url + "/oauth/authorize?" + query);
    await page.getByRole("button", { name: "使用 GitHub 登录" }).click();
    await page.getByLabel("完成码").waitFor();
    expect(
      await page
        .getByRole("link", { name: "打开登录页面" })
        .getAttribute("href"),
    ).toContain("https://github.com/login/oauth/authorize");
    await page.getByRole("button", { name: "重新选择登录方式" }).click();
    await page.getByLabel("账号").fill("browser-user");
    await page.getByLabel("密码").fill("browser-test-password-123");
    await page.getByRole("button", { name: "使用账号密码登录" }).click();
    await Promise.all([
      page.waitForURL((url) => url.href.startsWith(redirect)),
      page.getByRole("button", { name: "确认授权" }).click(),
    ]);
    const returned = new URL(
      received.find((url) => url.startsWith("/callback"))!,
      redirect,
    );
    expect(returned.searchParams.get("state")).toBe("browser-state");
    expect(returned.searchParams.get("code")).toBeTruthy();
  } finally {
    await browser.close();
    await new Promise<void>((done) => callback.close(() => done()));
    await gateway.close();
    await social.close();
  }
});
