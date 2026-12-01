import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { expect, test } from "vitest";
import { startBrowserServer } from "../browser/server";
import { openLibrary } from "../core/open-library";
import { FileStore } from "../core/store";

test("edits group headers from their context menu and restores hidden groups after reload", async ({
  onTestFinished,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "showai-group-settings-"));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const home = join(directory, "library");
  await openLibrary(home);
  const store = new FileStore(home);
  const project = await store.createProject({ name: "Reading list" });
  const pinned = await store.createProject({ name: "Pinned notes" });
  await store.updateProject(pinned.id, { pinned: true });
  const first = (await store.createProjectGroup("Research")).groups[0];
  const second = (await store.createProjectGroup("Studio")).groups[1];
  await store.moveProjectToGroup(project.id, first.id);
  await store.moveProjectToGroup(pinned.id, first.id);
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
  const sidebar = page.locator(".studio-sidebar-projects");
  const edit = page.getByRole("menuitem", { name: "编辑项目分组" });
  const dialog = page.getByRole("dialog", { name: "编辑项目分组" });
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  const group = sidebar.getByRole("button", { name: "Studio", exact: true });
  await group.click({ button: "right" });
  await edit.click();
  const name = dialog.getByRole("textbox", { name: "「Studio」的分组名称" });
  expect(await name.evaluate((input) => input === document.activeElement)).toBe(
    true,
  );
  await name.fill(" ");
  expect(await save.isDisabled()).toBe(true);
  await name.fill("Draft");
  await dialog
    .getByTitle("拖动「Draft」调整顺序")
    .dragTo(dialog.getByRole("listitem").first(), {
      targetPosition: { x: 24, y: 4 },
    });
  expect(await dialog.getByRole("textbox").first().inputValue()).toBe("Draft");
  await dialog.getByRole("switch").first().click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  expect((await store.readSidebar()).groups).toEqual([first, second]);

  await group.focus();
  await group.press("Shift+F10");
  await edit.click();
  await name.fill("Design");
  const up = dialog.getByRole("button", { name: "上移「Design」" });
  await up.press("Space");
  expect(await up.evaluate((button) => document.activeElement === button)).toBe(
    true,
  );
  for (const toggle of await dialog.getByRole("switch").all())
    await toggle.click();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  expect((await store.readSidebar()).groups).toEqual([
    { ...second, name: "Design", hidden: true },
    { ...first, hidden: true },
  ]);
  await page.reload();
  const rootMenu = sidebar.getByRole("button", { name: "项目列表操作" });
  await rootMenu.waitFor();
  await sidebar
    .getByRole("region", { name: "置顶" })
    .getByText(pinned.name)
    .waitFor();
  expect(await sidebar.getByRole("region", { name: "Research" }).count()).toBe(
    0,
  );
  expect(await sidebar.getByText(project.name, { exact: true }).count()).toBe(
    0,
  );
  await rootMenu.click();
  await edit.click();
  for (const toggle of await dialog.getByRole("switch").all())
    await toggle.click();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await sidebar
    .getByRole("region", { name: "Research" })
    .getByText(project.name)
    .waitFor();
  expect(
    await sidebar.locator(".studio-section-toggle").allTextContents(),
  ).toEqual(["Design", "Research"]);
  expect((await store.readSidebar()).projectGroups[project.id]).toBe(first.id);
}, 60000);
