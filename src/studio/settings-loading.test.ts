import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { RuntimeRegistrationStatus } from "../agent/runtime";
import { RuntimeRegistration } from "./PluginInstallSettings";
import { SettingsPath } from "./SettingsPath";

const runtime: RuntimeRegistrationStatus = {
  path: "/library/agent-runtime.json",
  state: "missing",
  current: { version: "0.13.16", entry: "/library/cli.mjs" },
};

test("a pending settings path keeps its loading indicator accessible", () => {
  const html = renderToStaticMarkup(
    createElement(SettingsPath, {
      value: "正在读取内容库…",
      copyLabel: "复制内容库路径",
      pending: true,
      onCopy: () => true,
    }),
  );
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain("studio-spin");
  expect(html).toContain("正在读取内容库…");
  expect(html).toContain("disabled");
});

test("runtime repair distinguishes the active operation from other busy work", () => {
  const pending = renderToStaticMarkup(
    createElement(RuntimeRegistration, {
      runtime,
      busy: true,
      onRepair: () => {},
    }),
  );
  expect(pending).toContain('aria-busy="true"');
  expect(pending).toContain("studio-spin");
  expect(pending).toContain("正在登记…");

  const background = renderToStaticMarkup(
    createElement(RuntimeRegistration, {
      runtime,
      busy: true,
      pending: false,
      onRepair: () => {},
    }),
  );
  expect(background).toContain('aria-busy="false"');
  expect(background).not.toContain("studio-spin");
  expect(background).toContain("修复登记");
});
