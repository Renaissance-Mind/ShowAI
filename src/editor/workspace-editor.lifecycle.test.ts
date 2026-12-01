import { expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Page } from "playwright-core";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { createServer } from "node:http";
import { basename, resolve } from "node:path";

async function withEditors(run: (page: Page) => Promise<void>) {
  const { outputFiles } = await build({
    entryPoints: [resolve("src/editor/fixtures/retained-editor-host.tsx")],
    bundle: true,
    platform: "browser",
    format: "esm",
    jsx: "automatic",
    outfile: "fixture.js",
    write: false,
    define: { "process.env.NODE_ENV": '"development"' },
  });
  const assets = new Map(
    outputFiles.map((file) => [`/${basename(file.path)}`, file]),
  );
  const server = createServer((request, response) => {
    const asset = assets.get(request.url ?? "");
    if (asset) {
      response.setHeader(
        "Content-Type",
        asset.path.endsWith(".css") ? "text/css" : "text/javascript",
      );
      response.end(asset.contents);
    } else {
      response.setHeader("Content-Type", "text/html");
      response.end(
        '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
      );
    }
  });
  const browser = await chromium.launch({ headless: true });
  try {
    await new Promise<void>((accept) => server.listen(0, "127.0.0.1", accept));
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected loopback listener");
    const page = await browser.newPage({ locale: "en-US" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${address.port}/`);
    await run(page);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await new Promise<void>((accept, reject) =>
      server.close((error) => (error ? reject(error) : accept())),
    );
  }
}

it("moves a real retained Editor between hosts, preserves undo/selection and Activity, and isolates independent view scopes", async () => {
  await withEditors(async (page) => {
    const a = page.locator('[data-scope="A"]'),
      b = page.locator('[data-scope="B"]');
    const text = a.locator(".tiptap");
    await text.waitFor();
    await b.locator(".tiptap").waitFor();
    const independentView = await b.locator(".tiptap").elementHandle();
    await b
      .getByRole("button", { name: "Node view count 0", exact: true })
      .click();
    expect(await text.innerText()).toContain("Saved A Page content");
    await text.locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.insertText("!");
    const edited = await text.innerText();
    expect(edited).toContain("!");
    await a
      .getByRole("button", { name: "Inspect Editor A", exact: true })
      .click();
    const before = JSON.parse(
      await a.locator("[data-editor-report]").innerText(),
    );
    expect(before.stableSlots).toBe(3);
    for (let index = 0; index < 4; index++) {
      await a
        .getByRole("button", { name: "Switch Page host A", exact: true })
        .click();
      await text.waitFor();
      expect(await text.innerText()).toBe(edited);
      await a
        .getByRole("button", { name: "Inspect Editor A", exact: true })
        .click();
      expect(
        JSON.parse(await a.locator("[data-editor-report]").innerText()),
      ).toEqual(before);
      expect(await b.locator(".tiptap").innerText()).toContain(
        "Saved B Page content",
      );
      expect(
        await independentView!.evaluate((element) => element.isConnected),
      ).toBe(true);
      expect(
        await b
          .getByRole("button", { name: "Node view count 1", exact: true })
          .count(),
      ).toBe(1);
    }
    await text.locator("p").first().click();
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+z" : "Control+z",
    );
    expect(await text.innerText()).not.toContain("!");
    await a
      .getByRole("button", { name: "Switch Page host A", exact: true })
      .click();
    await text
      .locator("p")
      .first()
      .click({ position: { x: 4, y: 4 } });
    expect(await a.locator("[data-interaction-host]").innerText()).toBe(
      "click:expanded",
    );
    await page.keyboard.press("F8");
    expect(await a.locator("[data-interaction-host]").innerText()).toBe(
      "key:expanded",
    );
    await page.keyboard.insertText("new host edit");
    expect(await a.locator("[data-publication-host]").innerText()).toBe(
      "expanded",
    );
    await a
      .getByRole("button", { name: "Node view count 0", exact: true })
      .click();
    const frame = a.frameLocator('iframe[title="Retained frame"]');
    await frame.getByLabel("Frame draft").fill("unsaved iframe state");
    const iframe = await a
      .locator('iframe[title="Retained frame"]')
      .elementHandle();
    await a
      .getByRole("button", { name: "Toggle Activity A", exact: true })
      .click();
    expect(await text.isVisible()).toBe(false);
    await a
      .getByRole("button", { name: "Toggle Activity A", exact: true })
      .click();
    await text.waitFor();
    expect(
      await a
        .getByRole("button", { name: "Node view count 1", exact: true })
        .count(),
    ).toBe(1);
    expect(await frame.getByLabel("Frame draft").inputValue()).toBe(
      "unsaved iframe state",
    );
    expect(await iframe!.evaluate((element) => element.isConnected)).toBe(true);
  });
}, 30000);

it("keeps a backward text selection through a container mount, paste, undo and host switch", async () => {
  await withEditors(async (page) => {
    const root = page.locator('[data-scope="A"] .tiptap');
    const body = root.locator(".toggle-body p");
    await body.waitFor();
    const before = await root.evaluate((element: TiptapEditorHTMLElement) => {
      const editor = element.editor!;
      const pos =
        editor.view.posAtDOM(element.querySelector(".callout-content p")!, 0) -
        2;
      const note = editor.schema.nodeFromJSON({
        type: "callout",
        attrs: { id: "new-note", title: "Inserted" },
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Inserted text" }],
          },
        ],
      });
      editor.view.dispatch(
        editor.state.tr.insert(pos, note).setMeta("addToHistory", false),
      );
      const head =
        editor.view.posAtDOM(element.querySelector(".toggle-body p")!, 0) + 2;
      editor.view.focus();
      editor.commands.setTextSelection({ from: pos + 5, to: head });
      return editor.getJSON();
    });
    await root.locator('[data-block-id="new-note"] .callout-icon').waitFor();
    const endpoints = () =>
      root.evaluate((element: TiptapEditorHTMLElement) => {
        const selection = element.ownerDocument.getSelection()!;
        const { view, state } = element.editor!;
        return {
          anchor: [selection.anchorNode?.textContent, selection.anchorOffset],
          head: [selection.focusNode?.textContent, selection.focusOffset],
          matchesEditor:
            state.selection.anchor ===
              view.posAtDOM(selection.anchorNode!, selection.anchorOffset) &&
            state.selection.head ===
              view.posAtDOM(selection.focusNode!, selection.focusOffset),
        };
      });
    const backwardRange = {
      anchor: ["Inserted text", 3],
      head: ["Toggle text", 2],
      matchesEditor: true,
    };
    expect(await endpoints()).toEqual(backwardRange);
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(() =>
      navigator.clipboard.writeText("First pasted\n\nSecond pasted"),
    );
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await page.keyboard.press(`${modifier}+v`);
    await expect.poll(() => root.textContent()).toContain("Second pasted");
    await page.keyboard.press(`${modifier}+z`);
    await expect
      .poll(() =>
        root.evaluate((el: TiptapEditorHTMLElement) => el.editor!.getJSON()),
      )
      .toEqual(before);
    expect(await endpoints()).toEqual(backwardRange);
    await page.getByRole("button", { name: "Switch Page host A" }).click();
    await root.evaluate((el: TiptapEditorHTMLElement) =>
      el.editor!.view.focus(),
    );
    expect(await endpoints()).toEqual(backwardRange);
  });
}, 30000);

it("commits Chinese composition once when controls update on the composing container", async () => {
  await withEditors(async (page) => {
    const root = page.locator('[data-scope="A"] .tiptap');
    const body = root.locator(".toggle-body p");
    await body.click();
    await root.evaluate((el: TiptapEditorHTMLElement) => {
      const p = el.querySelector(".toggle-body p")!;
      el.editor!.commands.setTextSelection(
        el.editor!.view.posAtDOM(p, p.childNodes.length),
      );
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", {
      text: "ni",
      selectionStart: 2,
      selectionEnd: 2,
    });
    expect(
      await root.evaluate((el: TiptapEditorHTMLElement) => {
        const editor = el.editor!;
        const pos =
          editor.view.posAtDOM(el.querySelector(".toggle-body p")!, 0) - 2;
        editor.view.dispatch(
          editor.state.tr
            .setNodeAttribute(pos, "title", "Renamed")
            .setMeta("addToHistory", false),
        );
        return editor.view.composing;
      }),
    ).toBe(true);
    await expect
      .poll(() => root.locator(".toggle-heading input").inputValue())
      .toBe("Renamed");
    await cdp.send("Input.imeSetComposition", {
      text: "你好",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await cdp.send("Input.insertText", { text: "你好" });
    await expect.poll(() => body.textContent()).toBe("Toggle text你好");
    expect(
      await root.evaluate(
        (el: TiptapEditorHTMLElement) => el.editor!.state.doc.textContent,
      ),
    ).toContain("Toggle text你好");
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+z" : "Control+z",
    );
    await expect.poll(() => body.textContent()).toBe("Toggle text");
  });
}, 30000);

it("opens the step containing a caret placed before the new controls mount", async () => {
  await withEditors(async (page) => {
    const root = page.locator('[data-scope="A"] .tiptap');
    await root.locator(".stepper-bar").waitFor();
    await root.evaluate((el: TiptapEditorHTMLElement) => {
      const editor = el.editor!;
      const original = editor.$node("stepper")!.node;
      const stepper = original.type.create(
        { id: "active-step" },
        original.content,
      );
      const pos = editor.state.doc.content.size;
      editor.view.focus();
      editor.view.dispatch(editor.state.tr.insert(pos, stepper));
      editor.commands.setTextSelection(pos + 1 + stepper.child(0).nodeSize + 2);
    });
    const inserted = root.locator('[data-block-id="active-step"]');
    await expect
      .poll(() => inserted.getByRole("tab", { selected: true }).innerText())
      .toContain("Second");
    await page.keyboard.insertText("At the caret ");
    expect(
      await inserted.locator("section[data-step]").nth(1).innerText(),
    ).toBe("At the caret Second body");
  });
}, 30000);

it("keeps container controls, shared reading state and print styles with fixed content slots", async () => {
  await withEditors(async (page) => {
    const a = page.locator('[data-scope="A"] .tiptap');
    const b = page.locator('[data-scope="B"] .tiptap');
    const toggle = a.locator(".document-toggle");
    const callout = a.locator(".document-callout");
    const steps = a.locator(".document-stepper");
    await callout.locator(".callout-icon").waitFor();
    await a.evaluate((el: TiptapEditorHTMLElement) => {
      const editor = el.editor!;
      const pos =
        editor.view.posAtDOM(el.querySelector(".callout-content p")!, 0) - 2;
      editor.commands.setNodeSelection(pos);
      editor.view.dispatch(
        editor.state.tr.setNodeAttribute(pos, "componentStyle", {
          padding: 11,
          color: "teal",
        }),
      );
    });
    expect(
      await a.locator(".ProseMirror-selectednode > .document-callout").count(),
    ).toBe(1);
    expect(
      await callout.evaluate((el) => getComputedStyle(el).paddingTop),
    ).toBe("11px");
    await a.evaluate((el: TiptapEditorHTMLElement) => {
      const editor = el.editor!;
      editor.view.dispatch(
        editor.state.tr.setNodeAttribute(
          editor.state.selection.from,
          "componentStyle",
          null,
        ),
      );
    });
    expect(await callout.evaluate((el) => el.style.padding)).toBe("");
    await callout.locator(".callout-icon").click();
    expect(await callout.locator(".callout-icon").innerText()).toBe("🌱");
    await callout.locator(".callout-color").click();
    expect(await callout.getAttribute("class")).toContain("tone-sand");
    await toggle.locator("input").fill("Renamed toggle");
    const panels = steps.locator("section[data-step]");
    expect(await panels.first().isVisible()).toBe(true);
    expect(await panels.nth(1).isVisible()).toBe(false);
    await steps.getByRole("tab", { name: /Second/ }).click();
    await expect.poll(() => panels.nth(1).isVisible()).toBe(true);
    expect(await panels.first().isVisible()).toBe(false);
    await steps.locator(".stepper-edit input").fill("Revised step");
    await steps.getByRole("button", { name: "Move this step earlier" }).click();
    expect(await steps.getByRole("tab").first().innerText()).toContain(
      "Revised step",
    );
    await steps.getByRole("button", { name: "Move this step later" }).click();
    await steps
      .getByRole("button", { name: "Add a step after this one" })
      .click();
    expect(await steps.getByRole("tab").count()).toBe(3);
    await steps.getByRole("button", { name: "Delete this step" }).click();
    expect(await steps.getByRole("tab").count()).toBe(2);

    const saved = await a.evaluate((el: TiptapEditorHTMLElement) =>
      el.editor!.getJSON(),
    );
    for (const root of [a, b]) {
      await root.evaluate((el: TiptapEditorHTMLElement) => {
        const editor = el.editor!;
        editor.setEditable(false, false);
        editor.view.dispatch(editor.state.tr.setMeta("editableChanged", true));
      });
    }
    expect(await callout.locator(".callout-icon").isDisabled()).toBe(true);
    expect(await callout.locator(".callout-color").count()).toBe(0);
    expect(await toggle.locator(".toggle-heading span").innerText()).toBe(
      "Renamed toggle",
    );
    expect(await steps.locator(".stepper-edit").count()).toBe(0);
    await toggle.getByRole("button").click();
    await expect.poll(() => b.locator(".toggle-body").isVisible()).toBe(false);
    await b.getByRole("tab", { name: /First/ }).click();
    await expect
      .poll(() => steps.getByRole("tab", { selected: true }).innerText())
      .toContain("First");
    expect(
      await a.evaluate((el: TiptapEditorHTMLElement) => el.editor!.getJSON()),
    ).toEqual(saved);
    await page.emulateMedia({ media: "print" });
    expect(await toggle.locator(".toggle-body").isVisible()).toBe(true);
    expect(await steps.locator(".stepper-bar").isVisible()).toBe(false);
  });
}, 30000);
