import { expect, it } from "vitest";
import { markdownToRichText } from "../document/rich-text.mjs";
import { blocksDocument } from "./page-authoring";
import { structuredContent } from "./page-structured";

it("preserves list numbering, nested items and manual line breaks when an Agent reads Markdown", () => {
  const input = [
    "8. Review materials",
    "   - Check the **edition**",
    "   - Check the date",
    "9. Archive",
    "",
    "Contact the author  ",
    "Copy the editor",
    "",
    "- [x] Published",
  ].join("\n");
  const document = blocksDocument([{ kind: "text", data: { format: "markdown", content: input } }], "Procedure");
  const { markdown } = structuredContent(document);
  const original = markdownToRichText(input).content ?? [];
  const readback = markdownToRichText(markdown).content ?? [];
  expect(original).toHaveLength(3);
  expect(readback.slice(-original.length)).toEqual(original);
});

it("indents child lists under a two-digit ordered marker", () => {
  const input = "19. Draft\n    - Proofread\n20. Publish";
  const document = blocksDocument([{ kind: "text", data: { content: input } }]);
  expect(structuredContent(document).markdown).toMatch(/19\. Draft\n+ {4}- Proofread\n+20\. Publish/);
});
