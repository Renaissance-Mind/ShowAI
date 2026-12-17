import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { expect, test } from "vitest";
import { startBrowserServer } from "../browser/server";
import { openLibrary } from "../core/open-library";
import { FileStore } from "../core/store";
import type { ProjectConnection, SyncConfiguration } from "../sync/protocol";

test("renders concise expired-login notice without raw UUIDs and supports expand, collapse and hiding", async ({
  onTestFinished,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "showai-notice-center-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const expiredSyncServer = createServer((_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        error: { code: "UNAUTHORIZED", message: "Session expired" },
      }),
    );
  });
  await new Promise<void>((done) =>
    expiredSyncServer.listen(0, "127.0.0.1", done),
  );
  onTestFinished(
    () => new Promise<void>((done) => expiredSyncServer.close(() => done())),
  );
  const syncPort = (expiredSyncServer.address() as AddressInfo).port;

  const home = join(directory, "library");
  await openLibrary(home);
  const store = new FileStore(home);
  const showai = await store.createProject({ name: "ShowAI" });
  const review = await store.createProject({ name: "Review" });
  const paper = await store.createProject({ name: "论文讲解" });
  const rsi = await store.createProject({ name: "RSI" });
  const archived = await store.createProject({ name: "2025.12 VAE" });
  await store.updateProject(archived.id, { archived: true });
  const hidden = await store.createProject({ name: "个人管理台" });

  const orphanIds = [
    "f2cbb881-0585-4cea-8aff-41a1468db37d",
    "356a34e8-cf4d-4ef6-9b57-6eaad8a68851",
    "aa45be1b-5864-4843-a754-f0e46ead9ac4",
  ];
  const allProjectIds = [
    ...orphanIds,
    showai.id,
    review.id,
    paper.id,
    rsi.id,
    archived.id,
    hidden.id,
  ];
  const connectionId = "conn-main";
  const bindings: ProjectConnection[] = allProjectIds.map((projectId) => ({
    projectId,
    connectionId,
    remoteProjectId: projectId,
    role: "editor",
    remoteHead: null,
    localRevision: null,
    status: "offline",
    error: "Session expired",
    errorKind: "auth",
  }));
  const syncConfig: SyncConfiguration = {
    version: 1,
    deviceId: "device-test-1",
    connections: [
      {
        id: connectionId,
        serverId: "srv-main",
        name: "RenaissanceMind",
        url: `http://127.0.0.1:${syncPort}`,
        user: { id: "u-1", name: "Sariel" },
        token: "expired-token",
        sessionExpired: true,
      },
    ],
    projects: bindings,
    defaultConnectionId: connectionId,
    hiddenProjectIds: [hidden.id],
  };
  await mkdir(join(home, "local", "sync"), { recursive: true });
  await writeFile(
    join(home, "local", "sync", "config.json"),
    JSON.stringify(syncConfig, null, 2),
    "utf8",
  );

  const server = await startBrowserServer({
    home,
    webRoot: resolve("dist-runtime/web"),
    cliEntry: resolve("dist-runtime/scripts/cli.mjs"),
    settingsPath: join(directory, "settings.json"),
    registerAgentRuntime: false,
  });
  onTestFinished(() => server.close());

  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  await page.goto(server.url);

  const panel = page.locator("#studio-notice-center");
  await panel.waitFor({ state: "visible" });
  await panel.getByText("服务器登录已过期").waitFor();
  await panel.getByText("RenaissanceMind · Sariel").waitFor();
  await panel
    .getByText("「ShowAI」「Review」「论文讲解」 等共 9 个项目已暂停同步。")
    .waitFor();

  // Raw orphan UUIDs must never appear in the notice panel.
  const panelText = await panel.textContent();
  expect(panelText).not.toContain("f2cbb881-0585-4cea-8aff-41a1468db37d");
  expect(panelText).not.toContain("356a34e8-cf4d-4ef6-9b57-6eaad8a68851");

  // Expand affected project list and inspect active + archived/hidden project chips.
  const expandBtn = panel.getByRole("button", {
    name: "查看受影响项目（9）",
  });
  await expandBtn.click();
  await panel.locator(".notice-chip", { hasText: "RSI" }).waitFor();
  await panel.locator(".notice-chip.is-muted", { hasText: "2025.12 VAE" }).waitFor();
  await panel.locator(".notice-chip.is-muted", { hasText: "个人管理台" }).waitFor();
  await panel.getByText("另有 3 条未在本机显示的同步记录").waitFor();
  expect(await panel.textContent()).not.toContain(
    "f2cbb881-0585-4cea-8aff-41a1468db37d",
  );

  // Collapse project list back down.
  await panel.getByRole("button", { name: "收起项目列表" }).click();
  expect(await panel.locator(".notice-expand-box").count()).toBe(0);

  // Hide the notice via "稍后处理" — panel disappears and stays hidden after reload, while topbar pill remains.
  await panel.getByRole("button", { name: "稍后处理" }).click();
  await panel.waitFor({ state: "hidden" });

  const trigger = page.locator(".studio-notice-trigger");
  await trigger.waitFor({ state: "visible" });
  expect(await trigger.getAttribute("aria-expanded")).toBe("false");

  await page.reload();
  await trigger.waitFor({ state: "visible" });
  expect(await panel.count()).toBe(0);

  // Expand from topbar pill, then collapse back via panel header "收起".
  await trigger.click();
  await panel.waitFor({ state: "visible" });
  expect(await trigger.getAttribute("aria-expanded")).toBe("true");

  await panel.getByRole("button", { name: "收起", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  expect(await trigger.getAttribute("aria-expanded")).toBe("false");
}, 60000);
