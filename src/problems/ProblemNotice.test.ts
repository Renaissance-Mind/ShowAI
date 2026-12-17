import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { setLocale } from "../i18n";
import { describeError } from "./describe";
import {
  NoticeCard,
  NoticeStack,
  ProblemNotice,
  ToastViewport,
} from "./ProblemNotice";

describe("ProblemNotice", () => {
  it("renders what happened, safety, cause, actions and collapsed details", () => {
    setLocale("zh-CN");
    const problem = describeError(
      { code: "ERROR", errno: "ENOSPC", message: "ENOSPC: no space left on device" },
      { action: "导出页面", safety: "draftKept" },
    );
    const html = renderToStaticMarkup(
      createElement(ProblemNotice, {
        problem,
        category: "导出页面",
        actions: [{ label: "重试", onSelect: () => {} }],
        onDismiss: () => {},
      }),
    );
    expect(html).toContain('class="problem-notice-category">导出页面</span>');
    expect(html).toContain("导出页面失败");
    expect(html).toContain("修改已保留在本机草稿中。");
    expect(html).toContain("磁盘空间不足");
    expect(html).toContain('class="is-primary"');
    expect(html).toMatch(
      /<details class="problem-notice-details"><summary>技术详情<\/summary>/,
    );
    expect(html).toContain("复制详情");
    expect(html).toContain("报告问题");
    expect(html).toContain('role="alert"');
  });

  it("separates banner header, cause and safety lines and can leave out details", () => {
    setLocale("zh-CN");
    const problem = describeError(
      { code: "LOCKED", message: "library is locked" },
      { action: "保存", object: "周报", safety: "saved" },
    );
    const html = renderToStaticMarkup(
      createElement(ProblemNotice, {
        problem,
        category: "保存",
        details: false,
        actions: [
          { label: "重试保存", onSelect: () => {} },
          { label: "放弃保存", onSelect: () => {}, destructive: true },
        ],
      }),
    );
    expect(html).toContain('class="problem-notice-category">保存</span>');
    expect(html).toContain(
      '<strong class="problem-notice-title">「周报」保存失败</strong>',
    );
    expect(html).toContain(
      '<p class="problem-notice-cause">内容库正在进行另一项操作，完成后再试。</p>',
    );
    expect(html).toContain(
      '<p class="problem-notice-safety is-saved">内容已保存，没有受到影响。</p>',
    );
    expect(html).toContain('class="problem-notice-actions"');
    expect(html).toContain('class="is-destructive">放弃保存');
    expect(html).not.toContain("技术详情");
  });

  it("renders structured NoticeCard with category, meta, safety and expandable content", () => {
    setLocale("zh-CN");
    const html = renderToStaticMarkup(
      createElement(
        NoticeCard,
        {
          tone: "warning",
          category: "同步",
          title: "服务器登录已过期",
          meta: "主服务器 · Sariel",
          summary: "「ShowAI」等共 81 个项目已暂停同步。",
          safety: "本机修改会安全保留，重新登录后自动继续同步。",
          actions: [{ label: "重新登录", primary: true, onSelect: () => {} }],
          onDismiss: () => {},
        },
        createElement("div", { className: "notice-expand" }, "项目列表"),
      ),
    );
    expect(html).toContain('class="problem-notice-category">同步</span>');
    expect(html).toContain("服务器登录已过期");
    expect(html).toContain("主服务器 · Sariel");
    expect(html).toContain("「ShowAI」等共 81 个项目已暂停同步。");
    expect(html).toContain("本机修改会安全保留");
    expect(html).toContain("项目列表");
    expect(html).toContain('aria-label="隐藏提醒"');
  });

  it("stacks notices by priority behind 还有 N 项 and supports panel header controls", () => {
    setLocale("zh-CN");
    const standalone = renderToStaticMarkup(
      createElement(
        NoticeStack,
        null,
        createElement("div", { key: "a", "data-priority": 1 }, "low"),
        false,
        createElement("div", { key: "b", "data-priority": 4 }, "high"),
        createElement("div", { key: "c", "data-priority": 1 }, "low2"),
      ),
    );
    expect(standalone).toContain("high");
    expect(standalone).not.toContain("low");
    expect(standalone).toContain("还有 2 项");

    const panel = renderToStaticMarkup(
      createElement(
        NoticeStack,
        {
          id: "studio-notice-center",
          hiddenCount: 1,
          onShowHidden: () => {},
          onCollapse: () => {},
        },
        createElement("div", { key: "b", "data-priority": 4 }, "high"),
      ),
    );
    expect(panel).toContain("消息提醒");
    expect(panel).toContain(">2</span>");
    expect(panel).toContain("收起");
    expect(panel).toContain("显示已隐藏的 1 条提醒");
  });

  it("renders unified toast stack with manual dismiss for every toast kind and nested receipts", () => {
    setLocale("zh-CN");
    const html = renderToStaticMarkup(
      createElement(
        ToastViewport,
        {
          toasts: [{ id: 1, message: "已保存设置", kind: "success" }],
          onDismiss: () => {},
        },
        createElement("div", { className: "studio-export-receipt" }, "已导出"),
      ),
    );
    expect(html).toContain("studio-export-receipt");
    expect(html).toContain("已保存设置");
    expect(html).toContain('class="studio-toast-close"');
  });
});
