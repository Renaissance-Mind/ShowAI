import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import type { MountQueue } from "./mount-queue";

declare global {
  interface Window {
    queueModule: { MountQueue: typeof MountQueue };
  }
}

let browser: Browser;
let page: Page;
let bundle: string;
beforeAll(async () => {
  const result = await build({
    entryPoints: ["src/components/blocks/mount-queue.ts"],
    bundle: true,
    write: false,
    globalName: "queueModule",
    format: "iife",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => {
  page = await browser.newPage();
  await page.addScriptTag({ content: bundle });
});
afterEach(async () => page.close());
afterAll(async () => browser?.close());

it("batches visible bodies and promotes a scrolled target while an idle body awaits commit", async () => {
  const state = await page.evaluateHandle(() => {
    const queue = new window.queueModule.MountQueue();
    const mounted: string[] = [];
    const releases = new Map<string, () => void>();
    const request = (name: string, top: number, left = 0) => {
      const el = document.createElement("div");
      el.dataset.mount = name;
      el.style.cssText = `position:absolute;top:${top}px;left:${left}px;width:100px;height:20px`;
      document.body.append(el);
      releases.set(
        name,
        queue.request(el, () => mounted.push(name)),
      );
    };
    request("far", 0, 5000);
    request("last", 4000);
    for (let i = 0; i < 3; i++) request(`target ${i}`, 9000 + 20 * i);
    for (let i = 0; i < 3; i++) request(String(i), 20 * i);
    return { mounted, release: (name: string) => releases.get(name)!() };
  });
  const mounts = () => state.evaluate((s) => s.mounted);
  await expect.poll(mounts).toEqual(["0", "1", "2"]);
  await state.evaluate(async (s) => {
    s.release("0");
    s.release("1");
    await new Promise(requestAnimationFrame);
  });
  expect(await mounts()).toEqual(["0", "1", "2"]);
  await state.evaluate((s) => s.release("2"));
  await expect.poll(mounts).toEqual(["0", "1", "2", "far"]);
  await page
    .locator('[data-mount="target 0"]')
    .evaluate((el) => el.scrollIntoView());
  const visible = ["0", "1", "2", "far", "target 0", "target 1"];
  await expect.poll(mounts).toEqual(visible);
  await state.evaluate((s) => s.release("target 0"));
  await expect.poll(mounts).toEqual([...visible, "target 2"]);
  await state.evaluate((s) => {
    s.release("target 1");
    s.release("target 2");
  });
  await state.evaluate((s) => s.release("far"));
  await expect.poll(mounts).toEqual([...visible, "target 2", "last"]);
  await state.evaluate((s) => s.release("last"));
});

it("cancels removed and disposed requests and flushes only live bodies", async () => {
  const mounted = await page.evaluate(async () => {
    const queue = new window.queueModule.MountQueue();
    const mounted: string[] = [];
    const request = (name: string) =>
      queue.request(document.createElement("div"), () => mounted.push(name));
    const remove = request("removed");
    request("kept");
    remove();
    queue.flush();
    queue.flush();
    request("disposed");
    await new Promise(requestAnimationFrame);
    queue.dispose();
    await new Promise<void>((done) => {
      queue.request(document.createElement("div"), () => {
        mounted.push("next");
        done();
      });
    });
    queue.dispose();
    return mounted;
  });
  expect(mounted).toEqual(["kept", "next"]);
});
