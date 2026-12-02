import { desktopTestEnvironment } from "./desktop-test-env.mjs";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium, _electron } from "playwright-core";
import { checkBoardGestures } from "./containers-board-gestures.mjs";

process.env.SHOWAI_LANGUAGE ??= "zh-CN";
const root = resolve(import.meta.dirname, "..");
const outputRoot = resolve(
  process.env.SHOWAI_SMOKE_OUTPUT || join(root, "output/playwright"),
);
await mkdir(outputRoot, { recursive: true });
const output = await mkdtemp(join(outputRoot, "containers-"));
const cli = resolve(
  process.env.SHOWAI_CONTAINERS_CLI ||
    join(root, "dist-runtime/scripts/cli.mjs"),
);
const node = process.env.SHOWAI_CONTAINERS_NODE || process.execPath;
const desktop =
  process.argv.includes("--desktop") ||
  Boolean(process.env.SHOWAI_SMOKE_BINARY);
const env = {
  ...desktopTestEnvironment(),
  SHOWAI_HOME: join(output, "home"),
  SHOWAI_USER_DATA: join(output, "profile"),
};
delete env.ELECTRON_RUN_AS_NODE;
const execute = promisify(execFile);
let cliCommand = node,
  cliPrefix = [cli],
  cliEnv = env;
const run = async (...args) =>
  JSON.parse(
    (
      await execute(cliCommand, [...cliPrefix, ...args, "--json"], {
        env: cliEnv,
      }).catch((error) => {
        throw new Error(error.stdout || error.stderr || error.message);
      })
    ).stdout,
  ).data;
const server = desktop
  ? null
  : spawn(node, [cli, "serve", "--no-open", "--json"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
let serverErrors = "";
server?.stderr.on("data", (data) => {
  serverErrors += data;
});
const startup = desktop
  ? null
  : new Promise((resolve, reject) => {
      let out = "";
      server.stdout.on("data", (chunk) => {
        out += chunk;
        if (out.includes("\n")) resolve(JSON.parse(out.split("\n")[0]).data);
      });
      server.once("error", reject);
      server.once("exit", (code) =>
        reject(new Error(`Server exited ${code}: ${serverErrors}`)),
      );
    });
const startupTimer = desktop
  ? null
  : setTimeout(() => server.kill("SIGTERM"), 20000);
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
async function poll(read, test, label) {
  const deadline = Date.now() + 15000;
  let value;
  while (Date.now() < deadline) {
    value = await read();
    if (test(value)) return value;
    await delay(70);
  }
  throw new Error(`Timed out: ${label}: ${JSON.stringify(value).slice(-1500)}`);
}
const editorOnly = process.argv.includes("--editor-only");
const gesturesOnly = process.argv.includes("--gestures-only");
const result = {
  passed: false,
  scope: gesturesOnly ? "gestures" : editorOnly ? "editor" : "full",
  output,
  cli,
  checks: [],
  errors: [],
};
let browser, page, application, fixturePath;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.SHOWAI_BROWSER_EXECUTABLE,
  });
  if (desktop) {
    application = await _electron.launch({
      executablePath:
        process.env.SHOWAI_SMOKE_BINARY || (await import("electron")).default,
      args: process.env.SHOWAI_SMOKE_BINARY
        ? []
        : [process.env.SHOWAI_CONTAINERS_APP || root],
      cwd: root,
      env,
    });
    page = await application.firstWindow();
    await page.setViewportSize({ width: 1440, height: 960 });
    const info = await page.evaluate(() => window.showai.invoke("app:info"));
    cliCommand = info.cli.command;
    cliPrefix = info.cli.args;
    cliEnv = { ...env, ...info.cli.env };
    result.runtime = info;
  } else {
    const { url } = await startup;
    clearTimeout(startupTimer);
    page = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1440, height: 960 },
    });
    await page.goto(url);
  }
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => result.errors.push(error.message));
  await page
    .getByRole("button", { name: "新建项目", exact: true })
    .first()
    .waitFor();
  const api = (action, args = {}) =>
    page.evaluate(async ({ action, args }) => {
      try{return await window.showai.invoke(action,args)}
      catch(reason){throw new Error(JSON.stringify({action,code:reason?.code,message:reason?.message}))}
    }, {action,args});
  const project = await api("projects:create", { name: "Page / Board 验收" });
  if (!gesturesOnly) {
  const created = await api("pages:create", {
    projectId: project.id,
    title: "递归内容工作页",
    document: {
      id: "continuous-page",
      title: "递归内容工作页",
      content: {
        type: "surface",
        attrs: { id: "continuous-root", kind: "page", name: "Page" },
        content: [
          {
            type: "paragraph",
            attrs: { id: "continuous-a" },
            content: [{ type: "text", text: "连续第一段" }],
          },
          {
            type: "region",
            attrs: { id: "continuous-region", name: "内容区域" },
            content: [
              {
                type: "paragraph",
                attrs: { id: "continuous-b" },
                content: [{ type: "text", text: "连续第二段" }],
              },
            ],
          },
          {
            type: "richText",
            attrs: { id: "continuous-text", name: "文本" },
            content: [
              {
                type: "paragraph",
                attrs: { id: "continuous-c" },
                content: [{ type: "text", text: "连续第三段" }],
              },
            ],
          },
        ],
      },
    },
  });
  const pageId = created.document.id,
    rootId = created.document.content.attrs.id;
  fixturePath = created.path;
  const read = () => api("pages:get", { projectId: project.id, pageId });
  const find = (node, id) =>
    node.attrs?.id === id
      ? node
      : node.content?.map((child) => find(child, id)).find(Boolean);
  const object = (id) => page.locator(`[data-surface-id="${id}"]`);
  const scene = (id) => page.locator(`[data-container-root="${id}"]`);
  const savedText = async (text) =>
    poll(
      read,
      (record) => JSON.stringify(record.document.content).includes(text),
      "saved text",
    );
  assert.equal(created.document.content.attrs.kind, "page");
  assert.equal(JSON.parse(await readFile(created.path, "utf8")).version, 3);
  await page
    .getByRole("button", { name: "Page / Board 验收", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "递归内容工作页", exact: true })
    .click();
  const continuous = scene(rootId).locator(".tiptap");
  await continuous.waitFor();
  assert.equal(await continuous.count(), 1);
  assert.equal(await scene(rootId).locator(".surface-object").count(), 0);

  const splitPrimaryTitle = page.locator(
    ".studio-split-primary textarea.studio-page-heading-title:visible",
  );
  await splitPrimaryTitle.evaluate((element) => {
    window.splitPrimaryTitle = element;
  });
  const splitReference = await api("pages:create", {
    projectId: project.id,
    title: "分屏参考页",
  });
  const splitDragged = await api("pages:create", {
    projectId: project.id,
    title: "分屏拖放页",
  });
  const splitRow = (id) =>
    page.locator(`.studio-sidebar .studio-tree-row[data-library-id="${id}"]`);
  const splitStage = page.locator(".studio-split-stage");
  const splitShell = page.locator(".studio-split-shell");
  const splitSecondary = page.locator(".studio-split-secondary");
  const splitSecondaryTitle = page.locator(
    ".studio-split-secondary textarea.studio-page-heading-title",
  );
  const closeSplit = async () => {
    await page.locator(".studio-split-address-secondary .studio-split-close").click();
    await splitSecondary.waitFor({ state: "detached" });
  };
  const menuSplit = async (id, label) => {
    await splitRow(id).locator(".studio-tree-main").click({ button: "right" });
    await page.getByRole("menuitem", { name: label, exact: true }).click();
    await splitSecondaryTitle.waitFor();
  };
  await menuSplit(splitReference.document.id, "在右侧分屏");
  assert.equal(await splitPrimaryTitle.inputValue(), "递归内容工作页");
  assert.equal(await splitSecondaryTitle.inputValue(), "分屏参考页");
  assert.equal(await splitStage.getAttribute("data-side"), "right");
  assert.equal(
    await page.locator(".studio-tab[data-split-active] .studio-tab-split-peer").count(),
    1,
  );
  const readSplitTabHalves = () =>
    page.locator(".studio-tab[data-split-active]").evaluate((tab) => {
      const primary = tab.querySelector('[role="tab"]');
      const peer = tab.querySelector(".studio-tab-split-peer");
      const tabRect = tab.getBoundingClientRect();
      const describe = (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          bottom: Math.round(rect.bottom),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          background: style.backgroundColor,
          color: style.color,
          focused: element.hasAttribute("data-pane-focused"),
        };
      };
      return {
        tabWidth: Math.round(tabRect.width),
        tabHeight: Math.round(tabRect.height),
        primary: describe(primary),
        peer: describe(peer),
      };
    });
  const secondaryFocusedTab = await poll(
    readSplitTabHalves,
    (state) =>
      !state.primary.focused &&
      state.peer.focused &&
      state.primary.background === "rgb(255, 255, 255)" &&
      state.peer.background === "rgb(255, 255, 255)" &&
      state.primary.color === "rgb(55, 53, 47)" &&
      state.peer.color === "rgb(55, 53, 47)",
    "split tab renders both halves simultaneously active",
  );
  assert.ok(secondaryFocusedTab.tabWidth <= 296);
  assert.equal(secondaryFocusedTab.primary.height, secondaryFocusedTab.peer.height);
  assert.ok(Math.abs(secondaryFocusedTab.primary.width - secondaryFocusedTab.peer.width) <= 1);
  assert.equal(secondaryFocusedTab.primary.top, secondaryFocusedTab.peer.top);
  assert.equal(secondaryFocusedTab.primary.bottom, secondaryFocusedTab.peer.bottom);
  assert.ok(secondaryFocusedTab.primary.left < secondaryFocusedTab.peer.left);
  await page.locator('.studio-tab[data-split-active] > [role="tab"]').click();
  await page.mouse.move(0, 0);
  const primaryFocusedTab = await poll(
    readSplitTabHalves,
    (state) =>
      state.primary.focused &&
      !state.peer.focused &&
      state.primary.background === state.peer.background &&
      state.primary.color === state.peer.color,
    "split tab switches focused pane while keeping both halves active",
  );
  assert.equal(primaryFocusedTab.primary.height, primaryFocusedTab.peer.height);
  await page.locator(".studio-tab[data-split-active] .studio-tab-split-peer").click();
  const addressTops = await page
    .locator(".studio-split-address-primary, .studio-split-address-secondary")
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top),
    );
  assert.equal(addressTops.length, 2);
  assert.equal(addressTops[0], addressTops[1]);
  assert.equal(
    await page.locator(".studio-split-address-secondary .studio-page-title-input").inputValue(),
    "分屏参考页",
  );
  await page.reload();
  await splitPrimaryTitle.waitFor();
  await splitSecondaryTitle.waitFor();
  assert.equal(await splitPrimaryTitle.inputValue(), "递归内容工作页");
  assert.equal(await splitSecondaryTitle.inputValue(), "分屏参考页");
  assert.equal(await splitStage.getAttribute("data-side"), "right");
  await splitPrimaryTitle.evaluate((element) => {
    window.splitPrimaryTitle = element;
  });
  await page.screenshot({ path: join(output, "split-right-restored.png") });
  const divider = page.getByRole("separator", { name: "调整分屏比例" });
  let dividerBox = await divider.boundingBox();
  assert.ok(dividerBox);
  await page.mouse.move(
    dividerBox.x + dividerBox.width / 2,
    dividerBox.y + dividerBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(dividerBox.x - 80, dividerBox.y + dividerBox.height / 2, {
    steps: 8,
  });
  assert.notEqual(
    await splitShell.evaluate((element) =>
      element.style.getPropertyValue("--split-main"),
    ),
    "50%",
  );
  assert.equal(
    await divider.getAttribute("aria-valuenow"),
    "50",
    "Continuous resizing paints without publishing workspace state",
  );
  await page.mouse.up();
  await poll(
    () => divider.getAttribute("aria-valuenow"),
    (value) => Number(value) < 50,
    "pointer resize commits the split ratio",
  );
  const resized = Number(await divider.getAttribute("aria-valuenow"));
  await divider.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(Number(await divider.getAttribute("aria-valuenow")), resized + 2);
  await divider.dblclick();
  assert.equal(await divider.getAttribute("aria-valuenow"), "50");
  dividerBox = await divider.boundingBox();
  assert.ok(dividerBox);
  await page.mouse.move(
    dividerBox.x + dividerBox.width / 2,
    dividerBox.y + dividerBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(dividerBox.x - 45, dividerBox.y + dividerBox.height / 2, {
    steps: 4,
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await divider.getAttribute("aria-valuenow"), "50");
  await closeSplit();
  await menuSplit(splitReference.document.id, "在下方分屏");
  assert.equal(await splitStage.getAttribute("data-side"), "bottom");
  assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
  await page.setViewportSize({ width: 720, height: 900 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const narrowSplit = await splitStage.evaluate((element) => {
    const stage = element.getBoundingClientRect();
    const primary = element
      .querySelector(".studio-split-primary")
      .getBoundingClientRect();
    const secondary = element
      .querySelector(".studio-split-secondary")
      .getBoundingClientRect();
    return {
      fits:
        primary.top >= stage.top &&
        secondary.bottom <= stage.bottom + 1 &&
        primary.height > 100 &&
        secondary.height > 100,
      animation: getComputedStyle(
        element.querySelector(".studio-split-secondary"),
      ).animationName,
    };
  });
  assert.equal(narrowSplit.fits, true);
  assert.equal(narrowSplit.animation, "none");
  await page.screenshot({ path: join(output, "split-bottom-dark-narrow.png") });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await closeSplit();

  const sidebarSplit = async (side, cancel = false) => {
    const source = splitRow(splitDragged.document.id).locator(".studio-tree-main");
    await source.hover();
    const start = await source.boundingBox();
    const bounds = await splitStage.boundingBox();
    assert.ok(start && bounds);
    await page.mouse.move(start.x + 70, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + 84, start.y + start.height / 2);
    await page.locator(".library-drag-ghost").waitFor();
    const point = {
      left: { x: bounds.x + 20, y: bounds.y + bounds.height / 2 },
      right: {
        x: bounds.x + bounds.width - 20,
        y: bounds.y + bounds.height / 2,
      },
      top: { x: bounds.x + bounds.width / 2, y: bounds.y + 20 },
      bottom: {
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height - 20,
      },
    }[side];
    await page.mouse.move(point.x, point.y, { steps: 8 });
    await page.locator(`.studio-split-stage[data-split-preview="${side}"]`).waitFor();
    if (cancel) {
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.locator(".library-drag-ghost").waitFor({ state: "detached" });
      assert.equal(await splitSecondary.count(), 0);
      assert.equal(await splitStage.getAttribute("data-split-preview"), null);
      await page.waitForTimeout(300);
      return;
    }
    await page.mouse.up();
    await splitSecondaryTitle.waitFor();
    assert.equal(await splitSecondaryTitle.inputValue(), "分屏拖放页");
    assert.equal(await splitStage.getAttribute("data-side"), side);
    const tabHalves = await readSplitTabHalves();
    assert.equal(tabHalves.primary.height, tabHalves.peer.height);
    assert.ok(Math.abs(tabHalves.primary.width - tabHalves.peer.width) <= 1);
    if (side === "left" || side === "top") {
      assert.ok(tabHalves.peer.left < tabHalves.primary.left);
    } else {
      assert.ok(tabHalves.primary.left < tabHalves.peer.left);
    }
    await closeSplit();
  };
  for (const side of ["left", "right", "top", "bottom"])
    await sidebarSplit(side);
  await sidebarSplit("right", true);
  await menuSplit(splitReference.document.id, "在右侧分屏");
  await page.locator(".studio-split-address-primary .studio-split-close").click();
  await splitSecondary.waitFor({ state: "detached" });
  await poll(
    () => splitPrimaryTitle.inputValue(),
    (value) => value === "分屏参考页",
    "closing one pane keeps the other as the current page",
  );
  await splitRow(pageId).locator(".studio-tree-main").click();
  await poll(
    () => splitPrimaryTitle.inputValue(),
    (value) => value === "递归内容工作页",
    "return to the original page after closing either pane",
  );

  await splitRow(splitReference.document.id)
    .locator(".studio-tree-main")
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "在新标签页打开", exact: true }).click();
  const splitTab = page.getByRole("tab", { name: "分屏参考页", exact: true });
  await splitTab.waitFor();
  await page.getByRole("tab", { name: "递归内容工作页", exact: true }).click();
  await poll(
    () => splitPrimaryTitle.inputValue(),
    (value) => value === "递归内容工作页",
    "switch back to the primary tab before dragging the other tab",
  );
  await splitPrimaryTitle.evaluate((element) => {
    window.splitPrimaryTitle = element;
  });
  const tabBox = await splitTab.boundingBox();
  const stageBox = await splitStage.boundingBox();
  assert.ok(tabBox && stageBox);
  await page.mouse.move(tabBox.x + 50, tabBox.y + tabBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(tabBox.x + 64, tabBox.y + tabBox.height / 2);
  await page.locator(".studio-tab-drag-ghost").waitFor();
  await page.mouse.move(
    stageBox.x + stageBox.width * 0.68,
    stageBox.y + stageBox.height / 2,
    { steps: 8 },
  );
  await page.locator('.studio-split-stage[data-split-preview="right"]').waitFor();
  await page.mouse.up();
  await splitSecondaryTitle.waitFor();
  assert.equal(await splitSecondaryTitle.inputValue(), "分屏参考页");
  assert.equal(await page.getByRole("tab").count(), 2);
  await closeSplit();
  await page
    .getByRole("button", { name: "关闭标签页 分屏参考页", exact: true })
    .click();
  await splitTab.waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() => window.splitPrimaryTitle?.isConnected),
    true,
    "Splitting and closing must not remount the primary editor",
  );
  result.checks.push(
    "Pages split from sidebar menus, sidebar drags and other tabs on all four edges; merged tabs and same-row addresses stay aligned, either pane can close, Escape cancels, divider movement paints without workspace renders, restored splits survive reload, and dark narrow reduced-motion layouts stay usable",
  );

  await continuous.locator('[data-block-id="continuous-a"]').click();
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+ArrowRight" : "End",
  );
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await page.evaluate(() =>
      window
        .getSelection()
        ?.anchorNode?.parentElement?.closest("[data-block-id]")
        ?.getAttribute("data-block-id"),
    ),
    "continuous-b",
  );
  for (const _ of "连续第二段") await page.keyboard.press("Shift+ArrowRight");
  assert.equal(
    await page.evaluate(() => window.getSelection()?.toString()),
    "连续第二段",
  );
  await page.keyboard.insertText("区域内继续写作");
  await savedText("区域内继续写作");
  await page.getByRole("button", { name: "撤销操作", exact: true }).click();
  await savedText("连续第二段");
  assert.equal(
    find((await read()).document.content, "continuous-region").type,
    "region",
  );
  result.checks.push(
    "Page text and flowing regions share one caret, selection, undo history and frameless editor",
  );
  const toolbar = page.locator(".rich-text-selection-toolbar");
  const firstParagraph = continuous.locator('[data-block-id="continuous-a"]');
  await firstParagraph.click();
  await continuous.press("Escape");
  const paragraphBounds = await firstParagraph.evaluate((paragraph) => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const bounds = range.getBoundingClientRect();
    return { x: bounds.x, y: bounds.y, height: bounds.height };
  });
  const textY = paragraphBounds.y + paragraphBounds.height / 2;
  await page.mouse.move(paragraphBounds.x + 8, textY);
  await page.mouse.down();
  await page.mouse.move(paragraphBounds.x + 35, textY, { steps: 8 });
  await poll(
    () => page.evaluate(() => window.getSelection()?.toString()),
    (text) => Boolean(text),
    "dragging text selection",
  );
  assert.equal(
    await toolbar.count(),
    0,
    "Selection menu stays hidden during drag",
  );
  await page.mouse.move(paragraphBounds.x + 65, textY, { steps: 8 });
  assert.equal(
    await toolbar.count(),
    0,
    "Extending the selection does not open the menu",
  );
  await page.mouse.up();
  await toolbar.waitFor();
  const selectedText = await page.evaluate(() =>
    window.getSelection()?.toString(),
  );
  const buttonScale = await toolbar
    .locator(".editor-tool")
    .first()
    .evaluate(
      (button) => button.getBoundingClientRect().width / button.offsetWidth,
    );
  assert.ok(Math.abs(buttonScale - 0.8) < 0.001, "Selection menu scales to 80%");
  await toolbar.locator(".editor-tool").first().click();
  assert.equal(
    await page.evaluate(() => window.getSelection()?.toString()),
    selectedText,
  );
  await toolbar.locator(".editor-tool").first().click();
  await continuous.press("Escape");
  await toolbar.waitFor({ state: "detached" });
  await firstParagraph.click();
  await continuous.press("Home");
  await continuous.press("Shift+End");
  await toolbar.waitFor();
  await page.setViewportSize({ width: 640, height: 900 });
  await poll(
    () => toolbar.boundingBox(),
    (bounds) => bounds && bounds.height > 40,
    "selection menu wraps in a narrow page",
  );
  const layout = await toolbar.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const boundary = document
      .querySelector(".container-page-column")
      .getBoundingClientRect();
    return {
      left: bounds.left,
      right: bounds.right,
      pageLeft: Math.max(0, boundary.left),
      pageRight: Math.min(innerWidth, boundary.right),
      controlsFit: [...element.querySelectorAll("button, select")].every(
        (control) => {
          const rect = control.getBoundingClientRect();
          return rect.left >= bounds.left && rect.right <= bounds.right + 1;
        },
      ),
    };
  });
  assert.ok(layout.left >= layout.pageLeft + 7);
  assert.ok(layout.right <= layout.pageRight - 7);
  assert.ok(layout.controlsFit, "Wrapped controls stay inside the menu");
  await toolbar.locator(".rich-format-colors-toggle").first().click();
  const colorPanel = toolbar.locator(".rich-format-color-panel");
  await colorPanel.waitFor();
  const panelBounds = await colorPanel.boundingBox();
  assert.ok(panelBounds.x >= 0 && panelBounds.x + panelBounds.width <= 640);
  await page.keyboard.press("Escape");
  await colorPanel.waitFor({ state: "detached" });
  await page.screenshot({ path: join(output, "selection-menu-narrow.png") });
  await page.keyboard.press("Escape");
  await toolbar.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1440, height: 960 });
  result.checks.push(
    "Text selection menu waits for pointer release, preserves formatting selection, scales to 80%, wraps inside a narrow page and supports keyboard dismissal",
  );
  await scene(rootId)
    .locator(".tiptap")
    .fill(
      "文章按顺序阅读，局部白板可以展开编辑。" +
        "长内容保留自然的上下阅读与文字选择。".repeat(110),
    );
  await savedText("文章按顺序阅读");
  const add = async (owner, label) => {
    const container = scene(owner);
    assert.equal(
      await page
        .locator(
          ".container-add-component, .container-page-add, .surface-add-to-region",
        )
        .count(),
      0,
    );
    if (
      await container.evaluate((element) =>
        element.classList.contains("container-page"),
      )
    ) {
      const text = container
        .locator(
          ":scope > .container-page-column > .page-continuous-content > .rich-text-component > .document-editor > .editor-canvas > div > .tiptap",
        )
        .last();
      await text.click();
      await text.press("ControlOrMeta+End");
      await text.press("Enter");
      await text.pressSequentially("/" + label);
    } else {
      const board = container.locator(
        ":scope > .container-board-scene > .page-surface",
      );
      await board.focus();
      await board.press("/");
      await page
        .getByRole("dialog", { name: "插入内容", exact: true })
        .getByRole("button", { name: "搜索内容块", exact: true })
        .click();
      await page
        .getByRole("searchbox", { name: "搜索内容块", exact: true })
        .fill(label);
    }
    const menu = page.getByRole("dialog", { name: "插入内容", exact: true });
    if (label === "白板" || label === "页面")
      await page.screenshot({
        path: join(
          output,
          label === "白板" ? "document-slash.png" : "board-slash.png",
        ),
      });
    await menu
      .getByRole("option")
      .filter({ has: page.getByText(label, { exact: true }) })
      .last()
      .click();
    await menu.waitFor({ state: "detached" });
  };

  await add(rootId, "白板");
  let saved = await poll(
    read,
    (record) =>
      record.document.content.content.some((node) => node.type === "surface"),
    "embedded Board",
  );
  const boardId = saved.document.content.content.find(
    (node) => node.type === "surface",
  ).attrs.id;
  const initialFrame = structuredClone(saved.document.layout[boardId]);
  await page.getByRole("button", { name: "撤销操作", exact: true }).click();
  await poll(
    read,
    (record) => !find(record.document.content, boardId),
    "slash insertion undoes as one action",
  );
  await page.getByRole("button", { name: "重做操作", exact: true }).click();
  await poll(
    read,
    (record) => !!find(record.document.content, boardId),
    "slash insertion restores the same container",
  );
  assert.equal(
    await scene(boardId)
      .getByRole("button", { name: "解锁白板", exact: true })
      .count(),
    1,
  );
  assert.equal(
    await scene(boardId)
      .locator(".page-surface")
      .getAttribute("data-input-surface"),
    null,
  );
  const parentPage = scene(rootId);
  const world = () =>
    scene(boardId)
      .locator(".surface-world")
      .first()
      .evaluate((element) => getComputedStyle(element).transform);
  await object(boardId).scrollIntoViewIfNeeded();
  const inactiveCamera = await world();
  const scrollBefore = await parentPage.evaluate(
    (element) => element.scrollTop,
  );
  const embedRect = await object(boardId).boundingBox();
  await page.mouse.move(embedRect.x + 60, embedRect.y + 160);
  await page.mouse.wheel(0, -100);
  await poll(
    () => parentPage.evaluate((element) => element.scrollTop),
    (value) => value < scrollBefore - 20,
    "inactive Board preserves Page scrolling",
  );
  assert.equal(await world(), inactiveCamera);
  await scene(boardId)
    .getByRole("button", { name: "解锁白板", exact: true })
    .click();
  await add(boardId, "页面");
  saved = await poll(
    read,
    (record) =>
      find(record.document.content, boardId).content.some(
        (node) => node.type === "surface",
      ),
    "Page inside Board",
  );
  const nestedPageId = find(saved.document.content, boardId).content[0].attrs
    .id;
  await object(nestedPageId)
    .locator(".tiptap")
    .fill("同一个 Page 在白板中编辑。");
  await savedText("同一个 Page 在白板中编辑");
  const activeBoard = scene(boardId).locator(".page-surface").first();
  await poll(
    () => activeBoard.getAttribute("data-settling"),
    (value) => value === null,
    "board focused",
  );
  const outerScroll = await parentPage.evaluate((element) => element.scrollTop),
    innerCamera = await world();
  const bounds = await activeBoard.boundingBox();
  await page.mouse.move(bounds.x + 18, bounds.y + 90);
  await page.mouse.wheel(60, 0);
  await poll(
    world,
    (value) => value !== innerCamera,
    "active Board moves independently",
  );
  assert.ok(
    Math.abs(
      (await parentPage.evaluate((element) => element.scrollTop)) - outerScroll,
    ) < 1,
  );
  await delay(900);
  result.checks.push(
    "new content defaults to Page; an embedded Board owns its viewport and contains an editable Page",
  );
  assert.ok((await object(nestedPageId).getAttribute("class")).split(/\s+/).includes("is-selected"));
  const expandSelected=scene(boardId).getByRole("button",{name:"展开选中容器",exact:true});
  const expandBounds=await expandSelected.boundingBox();
  assert.ok(expandBounds);
  await page.mouse.move(expandBounds.x+expandBounds.width/2,expandBounds.y+expandBounds.height/2);
  await page.mouse.down();
  assert.ok((await object(nestedPageId).getAttribute("class")).split(/\s+/).includes("is-selected"),"Pressing an embedded toolbar must retain its selected child");
  await page.mouse.move(expandBounds.x+expandBounds.width/2+100,expandBounds.y+expandBounds.height/2-70,{steps:8});
  await page.mouse.up();
  assert.equal(await page.locator(".container-workspace-bar").count(),0,"A real toolbar drag must not activate its starting button");
  assert.ok((await object(nestedPageId).getAttribute("class")).split(/\s+/).includes("is-selected"),"Dragging an embedded toolbar must retain its selected child");
  await expandSelected.click();
  await page.locator(".container-workspace-bar").waitFor();
  assert.equal(await page.locator(".container-workspace-bar").count(), 1);
  assert.equal(
    await page
      .locator(".container-workspace-bar")
      .getByRole("button", { name: "撤销操作", exact: true })
      .count(),
    0,
  );
  await scene(nestedPageId)
    .locator(".tiptap")
    .fill("展开后继续编辑同一个 Page。");
  await savedText("展开后继续编辑同一个 Page");
  assert.equal(
    await page.locator(`[data-container-root="${nestedPageId}"]`).count(),
    1,
  );
  assert.equal(
    await page.locator(".studio-sidebar-shell").getAttribute("data-sidebar-mode"),
    "docked",
  );
  await page
    .getByRole("navigation", { name: "主要导航" })
    .getByRole("button", { name: "组件", exact: true })
    .click();
  await page
    .locator(".studio-component-card")
    .filter({ has: page.getByRole("heading", { name: /^关键指标/ }) })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^插入到「/ })
    .click();
  saved = await poll(
    read,
    (record) =>
      find(record.document.content, nestedPageId).content.some(
        (node) => node.type === "widget",
      ),
    "component inserted into active nested Page",
  );
  assert.equal(
    saved.document.content.content.some((node) => node.type === "widget"),
    false,
  );
  await scene(nestedPageId).locator(".sb-metrics").waitFor();
  const customComponent = await api("components:createExample", {
    projectId: project.id,
  });
  await add(nestedPageId, customComponent.name);
  const customFrame = scene(nestedPageId).frameLocator(
    `iframe[title="${customComponent.name}"]`,
  );
  await customFrame.getByRole("button", { name: "增加", exact: true }).click();
  await poll(
    read,
    (record) =>
      find(record.document.content, nestedPageId).content.some(
        (node) =>
          node.attrs?.data?.componentId === customComponent.id &&
          node.attrs.data.props.value === customComponent.defaultData.value + 1,
      ),
    "custom component inserted and edited through slash menu",
  );
  result.checks.push(
    "component catalog inserts into the active nested container and returns to that container",
  );
  await add(nestedPageId, "白板");
  saved = await poll(
    read,
    (record) =>
      find(record.document.content, nestedPageId).content.some(
        (node) => node.type === "surface",
      ),
    "deep Board",
  );
  const sketchId = find(saved.document.content, nestedPageId).content.find(
    (node) => node.type === "surface",
  ).attrs.id;
  await object(sketchId)
    .getByRole("button", { name: "展开 白板", exact: true })
    .click();
  await scene(sketchId)
    .locator('.page-surface[data-viewport-locked="false"]')
    .waitFor();
  assert.equal(
    await scene(sketchId)
      .getByRole("button", { name: /^(解锁|锁定)白板$/ })
      .count(),
    0,
  );
  await scene(sketchId)
    .getByRole("button", { name: "矩形", exact: true })
    .click();
  const drawing = scene(sketchId).getByLabel("绘画区域", { exact: true });
  const rect = await drawing.boundingBox();
  await page.mouse.move(rect.x + 140, rect.y + 120);
  await page.mouse.down();
  await page.mouse.move(rect.x + 340, rect.y + 240, { steps: 12 });
  await page.mouse.up();
  saved = await poll(
    read,
    (record) =>
      find(record.document.content, sketchId).content.some(
        (node) => node.type === "drawing",
      ),
    "drawing persistence",
  );
  const drawingId = find(saved.document.content, sketchId).content[0].attrs.id;
  assert.equal(find(saved.document.content, drawingId).attrs.tool, "rectangle");
  assert.ok(saved.document.layout[drawingId].width > 190);
  assert.ok(saved.document.layout[drawingId].height > 110);
  assert.deepEqual(saved.document.layout[boardId], initialFrame);
  await page.getByRole("button", { name: "撤销操作", exact: true }).click();
  await poll(
    read,
    (record) => !find(record.document.content, drawingId),
    "drawing undo",
  );
  await page.getByRole("button", { name: "重做操作", exact: true }).click();
  await poll(
    read,
    (record) => !!find(record.document.content, drawingId),
    "drawing redo",
  );
  await scene(sketchId)
    .getByRole("button", { name: "画笔", exact: true })
    .click();
  await page.mouse.move(rect.x + 180, rect.y + 300);
  await page.mouse.down();
  await page.mouse.move(rect.x + 260, rect.y + 340, { steps: 8 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await delay(650);
  assert.equal(
    find((await read()).document.content, sketchId).content.length,
    1,
  );
  result.checks.push(
    "Page → Board → Page → Board edits share one source; drawing, undo/redo and Escape cancellation preserve parent frames",
  );
  await page.getByRole("button", { name: "返回上层", exact: true }).click();
  assert.match(
    await scene(nestedPageId).locator(".tiptap").first().innerText(),
    /展开后继续编辑/,
  );
  await page.getByRole("button", { name: "返回上层", exact: true }).click();
  await scene(boardId)
    .locator(":scope > .container-board-scene > .page-surface > .board-dockable-toolbar")
    .getByRole("button", { name: "选择工具", exact: true })
    .click();
  await scene(nestedPageId)
    .locator(":scope > .container-page-column > .container-page-heading")
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "对象操作", exact: true })
    .getByRole("menuitem", { name: "对象设置", exact: true })
    .click();
  await page.getByLabel("所属容器", { exact: true }).selectOption(rootId);
  saved = await poll(
    read,
    (record) =>
      record.document.content.content.some(
        (node) => node.attrs.id === nestedPageId,
      ),
    "cross-container move",
  );
  assert.ok(find(saved.document.content, sketchId));
  assert.equal(find(saved.document.content, boardId).content.length, 0);
  await page.getByRole("button", { name: "撤销操作", exact: true }).click();
  saved = await poll(
    read,
    (record) =>
      find(record.document.content, boardId).content.some(
        (node) => node.attrs.id === nestedPageId,
      ),
    "atomic move undo",
  );
  assert.equal(
    saved.document.content.content.some(
      (node) => node.attrs.id === nestedPageId,
    ),
    false,
  );
  result.checks.push(
    "cross-container moves retain every descendant id and undo as one transaction",
  );
  assert.equal(await page.locator(".container-workspace-bar").count(), 0);
  assert.equal(
    await page
      .locator(".studio-header-actions")
      .getByRole("button", { name: "撤销操作", exact: true })
      .count(),
    1,
  );
  await page.getByRole("button", { name: "页面操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "放入白板", exact: true }).click();
  saved = await poll(
    read,
    (record) => record.document.content.attrs.kind === "board",
    "root wrapping",
  );
  assert.equal(saved.document.content.content[0].attrs.id, rootId);
  await page.getByRole("button", { name: "撤销操作", exact: true }).click();
  saved = await poll(
    read,
    (record) => record.document.content.attrs.id === rootId,
    "wrap undo",
  );
  assert.equal(saved.document.content.attrs.kind, "page");
  const latestHash = saved.hash;
  await page.reload();
  await page
    .getByRole("button", { name: "关闭标签页 递归内容工作页", exact: true })
    .waitFor();
  await object(boardId).waitFor();
  await object(nestedPageId).locator(".tiptap").first().waitFor();
  assert.match(
    await object(nestedPageId).locator(".tiptap").first().innerText(),
    /展开后继续编辑/,
  );
  await object(boardId).scrollIntoViewIfNeeded();
  await page.screenshot({
    path: join(output, "page-with-board.png"),
    fullPage: true,
  });
  assert.equal((await read()).hash, latestHash);
  const template = await run(
    "template",
    "save",
    "--project",
    project.id,
    "--page",
    pageId,
    "--name",
    "Recursive template",
  );
  const applied = await run(
    "template",
    "apply",
    template.id,
    "--project",
    project.id,
    "--title",
    "Nested copy",
  );
  const copy = applied.document;
  assert.equal(copy.content.attrs.kind, "page");
  const originalIds = new Set();
  const walk = (node) => {
    if (node.attrs?.id) originalIds.add(node.attrs.id);
    node.content?.forEach(walk);
  };
  walk(saved.document.content);
  const copiedIds = [];
  const walkCopy = (node) => {
    if (node.attrs?.id) copiedIds.push(node.attrs.id);
    node.content?.forEach(walkCopy);
  };
  walkCopy(copy.content);
  assert.ok(copiedIds.every((id) => !originalIds.has(id)));
  if (!editorOnly) {
    const standalone = await run(
      "export",
      "--project",
      project.id,
      "--page",
      pageId,
      "--format",
      "html",
      "--out",
      join(output, "nested.html"),
    );
    const partial = await run(
      "export",
      "--project",
      project.id,
      "--page",
      pageId,
      "--blocks",
      sketchId,
      "--format",
      "inline",
      "--out",
      join(output, "sketch-inline.html"),
    );
    const source = JSON.parse(
      await readFile(join(output, "nested.showai.json"), "utf8"),
    );
    assert.equal(source.version, 3);
    assert.equal(source.document.content.attrs.kind, "page");
    const reader = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1280, height: 900 },
    });
    reader.on("pageerror", (error) => result.errors.push(error.message));
    await reader.goto(pathToFileURL(standalone.path).href);
    await reader.locator(".container-page.is-root").waitFor();
    assert.equal(await reader.locator('[contenteditable="true"]').count(), 0);
    await reader
      .locator(`[data-surface-id="${boardId}"]`)
      .locator(":scope > .surface-object-header")
      .getByRole("button", { name: "展开 白板", exact: true })
      .click();
    await reader
      .locator(`[data-surface-id="${nestedPageId}"]`)
      .locator(":scope > .surface-object-header")
      .getByRole("button", { name: "展开 页面", exact: true })
      .click();
    await reader
      .locator(`[data-surface-id="${sketchId}"]`)
      .locator(":scope > .surface-object-header")
      .getByRole("button", { name: "展开 白板", exact: true })
      .click();
    await reader.locator(".board-drawing").waitFor();
    await reader.screenshot({ path: join(output, "expanded-drawing.png") });
    await reader.goto(pathToFileURL(partial.path).href);
    await reader.locator(".container-workspace").waitFor();
    assert.equal(
      await reader
        .getByText("文章按顺序阅读，局部白板可以展开编辑。", { exact: true })
        .count(),
      0,
    );
    await reader.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await reader.evaluate(() => document.documentElement.scrollWidth <= 391),
    );
    await reader.emulateMedia({ media: "print" });
    await reader.locator(".board-drawing").waitFor();
    assert.equal(await reader.locator(".surface-toolbar:visible").count(), 0);
    assert.equal(await reader.getByLabel("区域与视图", { exact: true }).filter({ visible: true }).count(), 0);
    const printGeometry = await reader
      .locator(".board-drawing rect")
      .first()
      .boundingBox();
    assert.ok(
      printGeometry && printGeometry.width > 5 && printGeometry.height > 3,
    );
    assert.ok(
      Math.abs(printGeometry.width / printGeometry.height - 200 / 120) < 0.12,
    );
    await reader.screenshot({
      path: join(output, "print-layout.png"),
      fullPage: true,
    });
    await reader.pdf({ path: join(output, "nested.pdf"), format: "A4" });
    await reader.close();
    result.checks.push(
      "reload, templates, recursive offline HTML, partial inline delivery and narrow-screen reading preserve container structure",
    );
  }
  result.finalSourceHash = (await read()).hash;
  }
  const gestures = await checkBoardGestures({ page, api, project, output, poll });
  result.boardGestures = gestures.result;
  result.checks.push(...gestures.result.checks);
  if (gesturesOnly) {
    fixturePath = gestures.record.path;
    result.finalSourceHash = gestures.record.hash;
  }
  assert.deepEqual(result.errors, []);
  result.passed = true;
} catch (error) {
  result.error = error.stack ?? String(error);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page
      .screenshot({ path: join(output, "failure.png") })
      .catch(() => {});
} finally {
  clearTimeout(startupTimer);
  await browser?.close();
  await application?.close();
  server?.kill("SIGTERM");
  if (server?.pid && server.exitCode === null && server.signalCode === null)
    await once(server, "exit");
  if (fixturePath) {
    const bytes = await readFile(fixturePath);
    await writeFile(join(output, "final-page.json"), bytes);
    result.finalArtifactSHA256 = createHash("sha256").update(bytes).digest("hex");
  }
  result.keptTestFixtures = process.env.SHOWAI_KEEP_TEST_FIXTURES === "1";
  if (!result.keptTestFixtures)
    await Promise.all([
      rm(env.SHOWAI_HOME, { recursive: true, force: true }),
      rm(env.SHOWAI_USER_DATA, { recursive: true, force: true }),
    ]);
  await writeFile(join(output, "result.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
