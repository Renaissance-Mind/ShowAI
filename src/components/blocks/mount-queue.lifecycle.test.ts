import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright-core";
import { createServer } from "node:http";
import { basename } from "node:path";

let browser: Browser;
let page: Page;
let url: string;
let errors: string[];
const assets = new Map<string, Uint8Array>();
const server = createServer((request, response) => {
  const asset = assets.get(request.url ?? "");
  if (asset) {
    response.setHeader(
      "Content-Type",
      request.url?.endsWith(".css") ? "text/css" : "text/javascript",
    );
    response.end(asset);
  } else {
    const mode = new URL(
      request.url ?? "/",
      "http://localhost",
    ).searchParams.has("production")
      ? "production"
      : "development";
    response.setHeader("Content-Type", "text/html");
    response.end(
      `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/${mode}.css"><div id="root"></div><script type="module" src="/${mode}.js"></script>`,
    );
  }
});

beforeAll(async () => {
  for (const mode of ["development", "production"]) {
    const result = await build({
      entryPoints: ["src/components/blocks/fixtures/queued-mount.tsx"],
      outfile: mode + ".js",
      write: false,
      bundle: true,
      minify: true,
      platform: "browser",
      format: "esm",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": JSON.stringify(mode) },
    });
    for (const file of result.outputFiles)
      assets.set("/" + basename(file.path), file.contents);
  }
  await new Promise<void>((accept) => server.listen(0, "127.0.0.1", accept));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Expected loopback listener");
  url = `http://127.0.0.1:${address.port}/`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
});
afterEach(async () => {
  await page.close();
  expect(errors).toEqual([]);
});
afterAll(async () => {
  await browser?.close();
  if (server.listening)
    await new Promise<void>((accept, reject) =>
      server.close((error) => (error ? reject(error) : accept())),
    );
});

it.each([
  ["development", 1],
  ["development", 0.75],
  ["production", 1],
  ["production", 0.75],
])(
  "mounts visible and nested content before paint, preserving real geometry and Activity in %s at scale %s",
  async (mode, scale) => {
    await page.goto(`${url}?${mode}&scale=${scale}`);
    await expect.poll(() => page.locator("[data-mounted]").count()).toBe(9);
    await page.waitForFunction(
      () => window.queuedMountReport.firstFrame.length,
    );
    const report = await page.evaluate(() => ({
      ...window.queuedMountReport,
      actualAnchor: document
        .querySelector('[data-anchor="6"]')!
        .getBoundingClientRect().top,
    }));
    expect(report.firstFrame).toEqual(expect.arrayContaining(report.expected));
    expect(report.firstFrame).toContain("nested");
    expect(Math.abs(report.actualAnchor - report.anchor)).toBeLessThan(1);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const text = localStorage.getItem(
            "showai.reader-state.v1:queued-page",
          );
          return text
            ? Object.values(JSON.parse(text))
                .map(
                  (value) => (value as Record<string, number>)["layout.height"],
                )
                .sort((a, b) => a - b)
            : [];
        }),
      )
      .toEqual([80, ...Array(8).fill(400)]);
    await page
      .getByRole("button", { name: "Component 6", exact: true })
      .click();
    const retained = await page.locator('[data-mounted="6"]').elementHandle();
    for (let index = 0; index < 3; index++) {
      await page
        .getByRole("button", { name: "Toggle page", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Toggle page", exact: true })
        .click();
      await page.locator('[data-mounted="6"]').waitFor();
      const top = await page
        .locator('[data-anchor="6"]')
        .evaluate((element) => element.getBoundingClientRect().top);
      expect(Math.abs(top - report.anchor)).toBeLessThan(1);
    }
    expect(await retained!.evaluate((element) => element.isConnected)).toBe(
      true,
    );
    expect(await page.locator('[data-mounted="6"] > button').innerText()).toBe(
      "Kept",
    );
  },
  30000,
);

it("prioritizes the new viewport and keyboard input while scrolling, then finishes after Activity resumes", async () => {
  await page.goto(url + "?scroll");
  await page
    .getByRole("button", { name: "Component 0", exact: true })
    .waitFor();
  await page.mouse.move(700, 180);
  await page.mouse.down();
  const pending = page
    .locator("[data-chart]")
    .getByRole("status", { name: /.+/ });
  expect(await pending.getAttribute("aria-busy")).toBe("true");
  expect((await pending.boundingBox())?.height).toBe(350);

  const destination = page.locator('[data-component="35"]');
  expect(await destination.locator("[data-placeholder]").count()).toBe(1);
  const distance = await destination.evaluate(
    (element) =>
      element.getBoundingClientRect().top -
      element.closest(".container-page")!.getBoundingClientRect().top,
  );
  await page.mouse.wheel(0, Math.round(distance));
  const button = destination.getByRole("button", {
    name: "Component 35",
    exact: true,
  });
  await button.waitFor();
  expect(
    await button.evaluate((el) => {
      const viewport = el.closest(".container-page")!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.top >= viewport.top && box.bottom <= viewport.bottom;
    }),
  ).toBe(true);
  await button.press("Enter");
  expect(await destination.getByRole("button", { name: "Kept" }).count()).toBe(
    1,
  );
  const offscreen = page.locator('[data-placeholder="20"]');
  expect(await offscreen.count()).toBe(1);

  const toggle = page.getByRole("button", { name: "Toggle page" });
  await toggle.press("Enter");
  await page.locator(".container-page").waitFor({ state: "hidden" });
  await page.mouse.up();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  expect(await offscreen.count()).toBe(1);
  await toggle.press("Enter");
  await expect
    .poll(() => page.locator("[data-mounted]").count(), { timeout: 15000 })
    .toBe(49);
  await page
    .getByRole("img", { name: /Queued chart/ })
    .waitFor({ state: "attached" });
  expect(await destination.getByRole("button", { name: "Kept" }).count()).toBe(
    1,
  );
}, 30000);

it("flushes a transition before commit and synchronously mounts its newly registered child for print", async () => {
  await page.goto(url + "?print");
  await page.waitForFunction(
    () => window.queuedMountReport.print !== undefined,
  );
  expect(await page.evaluate(() => window.queuedMountReport.print)).toEqual({
    pendingBefore: true,
    nestedAfter: true,
  });
});

it("prints the offscreen chart into Chromium's PDF using its saved placeholder height", async () => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "showai.reader-state.v1:queued-page",
      JSON.stringify({
        chart: { "layout.height": 418 },
      }),
    );
  });
  await page.goto(url + "?scroll");
  const placeholder = page.locator("[data-chart] [data-preview-pending]");
  expect((await placeholder.boundingBox())?.height).toBe(418);
  await page.mouse.move(700, 180);
  await page.mouse.down();
  const data = new Uint8Array(await page.pdf());
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data });
  try {
    const pdf = await loading.promise;
    const text: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const sheet = await pdf.getPage(i);
      const { items } = await sheet.getTextContent();
      for (const item of items) if ("str" in item) text.push(item.str);
    }
    expect(text.join(" ")).toContain("Queued chart");
  } finally {
    await loading.destroy();
  }
});
