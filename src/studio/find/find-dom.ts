import type { Editor } from "@tiptap/core";
import { textRangeEditMeta } from "../../components/rich-text/text-range-edit";
import {
  findInSegments,
  replacementOrder,
  type EditorRange,
  type FindOptions,
  type SegmentMatch,
} from "./find-model";

const TEXT_ROOT = ".ProseMirror, .portable-content";
const SKIPPED =
  '.stepper-print-title, [contenteditable="false"], .portable-widget, [aria-hidden="true"], [data-surface-ui], svg, canvas, script, style, template, textarea, input, button, select';
const BLOCKS = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "UL",
  "OL",
  "TD",
  "TH",
  "TR",
  "TABLE",
  "PRE",
  "BLOCKQUOTE",
  "DIV",
  "SECTION",
  "FIGCAPTION",
  "DT",
  "DD",
  "SUMMARY",
  "DETAILS",
  "HR",
  "BR",
]);

interface Piece {
  node: Text;
  start: number;
}
interface ReaderSegment {
  text: string;
  pieces: Piece[];
}

interface EditorSegment {
  text: string;
  editor: Editor;
  from: number;
}

type TextSegment = ReaderSegment | EditorSegment;
export interface PageMatch extends SegmentMatch {
  range: Range;
  edit: (EditorRange & { editor: Editor }) | null;
}

const visible = (element: Element) =>
  typeof element.checkVisibility === "function"
    ? element.checkVisibility()
    : element.getClientRects().length > 0;

function collectSegments(container: HTMLElement): TextSegment[] {
  const segments: TextSegment[] = [];
  let reader: ReaderSegment | null = null;

  function visitEditor(editor: Editor) {
    editor.state.doc.descendants((node, pos) => {
      if (node.isText) {
        const previous = segments.at(-1);
        if (
          previous &&
          "editor" in previous &&
          previous.editor === editor &&
          previous.from + previous.text.length === pos
        )
          previous.text += node.text;
        else segments.push({ editor, from: pos, text: node.text! });
      } else if (
        ["pageModule", "widget", "inlineWidget"].includes(node.type.name)
      ) {
        // Embedded modules own their editors. Visit them at the atom's position.
        const dom = editor.view.nodeDOM(pos);
        if (dom instanceof HTMLElement && dom.querySelector(TEXT_ROOT))
          visit(dom, false);
      }
    });
  }

  function visit(element: Element, inReader: boolean) {
    if (element.matches(".ProseMirror")) {
      const editor = (element as HTMLElement & { editor?: Editor }).editor;
      if (editor && !editor.isDestroyed) visitEditor(editor);
      reader = null;
      return;
    }
    const isRoot = element.matches(".portable-content");
    const block = isRoot || BLOCKS.has(element.tagName);
    if (block) reader = null;
    if (inReader && !isRoot && element.matches(SKIPPED)) {
      reader = null;
      if (!element.querySelector(TEXT_ROOT)) return;
      inReader = false;
    }
    if (
      block &&
      !visible(element) &&
      !element.closest(
        ".portable-toggle-body, .stepper-step, .toggle-body, [data-step]",
      )
    )
      return;
    inReader ||= isRoot;
    for (const child of element.childNodes) {
      if (child instanceof Element) visit(child, inReader);
      else if (inReader && child instanceof Text && child.data) {
        if (!reader) {
          reader = { text: "", pieces: [] };
          segments.push(reader);
        }
        reader.pieces.push({ node: child, start: reader.text.length });
        reader.text += child.data;
      }
    }
    if (block) reader = null;
  }
  visit(container, false);
  return segments;
}

function boundary(segment: ReaderSegment, offset: number, isEnd: boolean) {
  const { pieces } = segment;
  let low = 0,
    high = pieces.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    const start = pieces[middle].start;
    if (start < offset || (!isEnd && start === offset)) low = middle;
    else high = middle - 1;
  }
  const piece = pieces[low];
  return { node: piece.node, offset: offset - piece.start };
}

export function findInPage(
  container: HTMLElement,
  query: string,
  options: FindOptions,
): PageMatch[] {
  if (!query) return [];
  const segments = collectSegments(container);
  return findInSegments(
    segments.map((segment) => segment.text),
    query,
    options,
  ).map((match) => {
    const segment = segments[match.segment];
    const range = container.ownerDocument.createRange();
    if ("editor" in segment) {
      const { editor } = segment;
      const from = segment.from + match.start,
        to = segment.from + match.end;
      const start = editor.view.domAtPos(from, 1),
        end = editor.view.domAtPos(to, -1);
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return { ...match, range, edit: { editor, from, to } };
    }
    const start = boundary(segment, match.start, false);
    const end = boundary(segment, match.end, true);
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return { ...match, range, edit: null };
  });
}

let replacementGroup = 0;

export function replaceMatches(matches: readonly PageMatch[], text: string) {
  const byEditor = new Map<Editor, EditorRange[]>();
  for (const match of matches) {
    const edit = match.edit;
    if (!edit || edit.editor.isDestroyed || !edit.editor.isEditable) continue;
    const { editor } = edit;
    const ranges = byEditor.get(editor) ?? [];
    ranges.push(edit);
    byEditor.set(editor, ranges);
  }
  const group = `find-replace:${++replacementGroup}`;
  let replaced = 0;
  // A host transaction publishes its embedded modules too. Apply it before the
  // modules' own transactions, even when the first text match is inside one.
  const editors = [...byEditor].sort(([a], [b]) =>
    a.view.dom.compareDocumentPosition(b.view.dom) &
    Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1,
  );
  for (const [editor, ranges] of editors) {
    const tr = editor.state.tr;
    for (const range of replacementOrder(ranges)) {
      tr.insertText(text, range.from, range.to);
      replaced++;
    }
    editor.view.dispatch(
      tr.setMeta(textRangeEditMeta, group).setMeta("preventAutolink", true),
    );
  }
  return replaced;
}

interface HighlightRegistry {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}
const registry = () =>
  (globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined)
    ?.highlights;
const HighlightClass = () =>
  (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown })
    .Highlight;

export function paintMatches(matches: readonly PageMatch[], current: number) {
  const highlights = registry(),
    Highlight = HighlightClass();
  if (!highlights || !Highlight) return;
  highlights.set(
    "showai-find",
    new Highlight(
      ...matches.filter((_, index) => index !== current).map((m) => m.range),
    ),
  );
  if (matches[current])
    highlights.set(
      "showai-find-current",
      new Highlight(matches[current].range),
    );
  else highlights.delete("showai-find-current");
}

export function clearPaint() {
  const highlights = registry();
  highlights?.delete("showai-find");
  highlights?.delete("showai-find-current");
}

const scrollable = (element: HTMLElement) => {
  const style = getComputedStyle(element);
  return (
    /(auto|scroll|overlay)/.test(style.overflowY + style.overflowX) &&
    (element.scrollHeight > element.clientHeight ||
      element.scrollWidth > element.clientWidth)
  );
};

export function scrollToMatch(match: PageMatch, within: HTMLElement) {
  const rect = () => match.range.getBoundingClientRect();
  for (
    let element = match.range.startContainer.parentElement;
    element && element !== document.body;
    element = element.parentElement
  ) {
    if (!scrollable(element)) continue;
    const box = element.getBoundingClientRect(),
      target = rect();
    if (target.top < box.top + 48 || target.bottom > box.bottom - 24)
      element.scrollTop += target.top - (box.top + box.height / 2);
    if (target.left < box.left || target.right > box.right)
      element.scrollLeft += target.left - (box.left + box.width / 2);
    if (element === within) break;
  }
  const target = rect(),
    view = within.getBoundingClientRect();
  return (
    target.bottom > view.top &&
    target.top < view.bottom &&
    target.right > view.left &&
    target.left < view.right
  );
}
