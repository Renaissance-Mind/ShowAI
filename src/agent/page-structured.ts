import { markdownList } from "../lib/document";
import { richTextDocument } from "../document/rich-text.mjs";
import type { JSONContent } from "@tiptap/core";
import type { ShowDocument } from "../types";
export interface OutlineItem {
  id?: string;
  type: string;
  title: string;
  depth: number;
  kind?: string;
}

function text(node: JSONContent): string {
  return node.text ?? (node.content ?? []).map(text).join("");
}

function markdownText(node: JSONContent): string {
  if (node.type === "hardBreak") return "  \n";
  if (node.type === "mathInline") return `$${node.attrs?.latex ?? ""}$`;
  if (node.type === "inlineWidget")
    return `@[${node.attrs?.kind ?? ""}]${JSON.stringify(node.attrs?.data ?? {})}`;
  if (node.type !== "text")
    return (node.content ?? []).map(markdownText).join("");
  let value = node.text ?? "";
  for (const mark of node.marks ?? []) {
    if (mark.type === "link") value = `[${value}](${mark.attrs?.href ?? ""})`;
    else if (mark.type === "bold") value = `**${value}**`;
    else if (mark.type === "italic") value = `*${value}*`;
    else if (mark.type === "strike") value = `~~${value}~~`;
    else if (mark.type === "code")
      value = `\`${value.replaceAll("`", "\\`")}\``;
    else if (mark.type === "annotation")
      value = `[${value}]{${mark.attrs?.note ?? ""}}`;
  }
  return value;
}

export function structuredContent(document: ShowDocument, { markdown = true } = {}) {
  const outline: OutlineItem[] = [];
  const lines = markdown ? [`# ${document.title}`, ""] : undefined;
  function visit(node: JSONContent, depth: number, output: string[] | undefined) {
    const attrs = node.attrs ?? {};
    if (node.type === "text") return;
    const kind = node.type === "widget" ? String(attrs.kind ?? "") : undefined;
    const title =
      node.type === "surface" || node.type === "region"
        ? String(attrs.name ?? attrs.title ?? "")
        : node.type === "widget"
          ? String(attrs.data?.props?.title ?? attrs.data?.title ?? kind)
          : node.type === "drawing"
            ? String(attrs.label ?? attrs.name ?? "")
            : node.type === "step"
              ? String(attrs.title ?? "")
              : node.type === "stepper"
                ? (node.content ?? [])
                    .map((step) => String(step.attrs?.title ?? ""))
                    .join(" → ")
                : text(node);
    if (attrs.id)
      outline.push({
        id: attrs.id,
        type: node.type ?? "unknown",
        title: title.slice(0, 200),
        depth,
        ...(kind ? { kind } : {}),
      });
    if (node.type === "widget") {
      if (attrs.kind === "text") {
        if (typeof attrs.data?.content === "string")
          output?.push(attrs.data.content, "");
        else
          for (const child of richTextDocument(attrs.data ?? {}).content ?? [])
            visit(child, depth + 1, output);
        return;
      }
      output?.push(
        `### ${title || "组件"} [${attrs.id ?? ""}]`,
        "",
        "```json",
        JSON.stringify(
          attrs.kind === "custom"
            ? {
                componentId: attrs.data?.componentId,
                version: attrs.data?.version,
                props: attrs.data?.props,
              }
            : attrs.data,
          null,
          2,
        ),
        "```",
        "",
      );
      return;
    }
    if (node.type === "drawing") {
      if (typeof attrs.label === "string") {
        const link =
          attrs.tool === "arrow"
            ? `${attrs.bindings?.start?.targetId ?? "?"} → ${attrs.bindings?.end?.targetId ?? "?"}: `
            : "";
        output?.push(
          `- ${link}${attrs.label.replaceAll("\n", " / ")} [${attrs.id ?? ""}]`,
          "",
        );
      }
      return;
    }
    if (node.type === "heading") {
      output?.push(
        `${"#".repeat(Math.min(6, Math.max(1, Number(attrs.level ?? 2))))} ${markdownText(node)}`,
        "",
      );
      return;
    }
    if (["paragraph", "codeBlock"].includes(node.type ?? "")) {
      output?.push(
        node.type === "codeBlock"
          ? `\`\`\`${attrs.language ?? ""}\n${text(node)}\n\`\`\``
          : markdownText(node),
        "",
      );
      return;
    }
    if (node.type === "mathBlock") {
      output?.push(`$$\n${attrs.latex ?? ""}\n$$`, "");
      return;
    }
    if (node.type === "image") {
      output?.push(
        `![${attrs.alt ?? "图片"}](${String(attrs.src ?? "").startsWith("data:") ? "embedded-image" : (attrs.src ?? "")})`,
        "",
      );
      return;
    }
    if (node.type === "table") {
      if (!output) return;
      const rows = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) =>
          markdownText(cell).replaceAll("|", "\\|").replaceAll("\n", " "),
        ),
      );
      if (rows.length) {
        output?.push(
          `| ${rows[0].join(" | ")} |`,
          `| ${rows[0].map(() => "---").join(" | ")} |`,
          ...rows.slice(1).map((row) => `| ${row.join(" | ")} |`),
          "",
        );
      }
      return;
    }
    if ((node.type === "surface" || node.type === "region") && title)
      output?.push(`${"#".repeat(Math.min(6, depth + 2))} ${title}`, "");
    if (node.type === "toggle")
      output?.push(`### ${attrs.title ?? "折叠内容"}`, "");
    if (node.type === "stepper") {
      (node.content ?? []).forEach((step, index) => {
        output?.push(
          `### ${index + 1}. ${step.attrs?.title || `第 ${index + 1} 步`} [${step.attrs?.id ?? ""}]`,
          "",
        );
        visit(step, depth + 1, output);
      });
      return;
    }
    if (output && ["bulletList", "orderedList", "taskList"].includes(node.type ?? "")) {
      const list = markdownList(node, (item) => {
        const body: string[] = [];
        visit(item, depth + 1, body);
        return body.join("\n");
      });
      output.push(list, "");
      return;
    }
    for (const child of node.content ?? []) visit(child, depth + 1, output);
  }
  visit(document.content, 0, lines);
  return { outline, markdown: lines?.join("\n").trim() ?? "" };
}
