import type { WorkspaceSplitSide } from "./workspace-tabs";

type SplitRect = Pick<
  DOMRect,
  "left" | "right" | "top" | "bottom" | "width" | "height"
>;

export function splitSideAtPoint(
  rect: SplitRect,
  x: number,
  y: number,
): WorkspaceSplitSide | null {
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)
    return null;
  const horizontal = Math.max(56, Math.min(180, rect.width * 0.24));
  const vertical = Math.max(56, Math.min(150, rect.height * 0.24));
  const candidates: [WorkspaceSplitSide, number, number][] = [
    ["left", x - rect.left, horizontal],
    ["right", rect.right - x, horizontal],
    ["top", y - rect.top, vertical],
    ["bottom", rect.bottom - y, vertical],
  ];
  return (
    candidates
      .filter(([, distance, threshold]) => distance <= threshold)
      .sort((a, b) => a[1] - b[1])[0]?.[0] ?? null
  );
}

export function setWorkspaceSplitPreview(side: WorkspaceSplitSide | null) {
  const target = side
    ? document.querySelector<HTMLElement>("[data-workspace-split-target]")
    : document.querySelector<HTMLElement>("[data-split-preview]");
  if (!target) return;
  if (side) target.dataset.splitPreview = side;
  else delete target.dataset.splitPreview;
}
