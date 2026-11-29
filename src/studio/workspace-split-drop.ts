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
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    x < rect.left ||
    x > rect.right ||
    y < rect.top ||
    y > rect.bottom
  )
    return null;
  const nxLeft = (x - rect.left) / rect.width;
  const nxRight = (rect.right - x) / rect.width;
  const nyTop = (y - rect.top) / rect.height;
  const nyBottom = (rect.bottom - y) / rect.height;
  const horizontal = Math.min(nxLeft, nxRight);
  const vertical = Math.min(nyTop, nyBottom);
  if (vertical <= 0.28 && vertical < horizontal)
    return nyTop <= nyBottom ? "top" : "bottom";
  return nxLeft < nxRight ? "left" : "right";
}

export function setWorkspaceSplitPreview(side: WorkspaceSplitSide | null) {
  const target = side
    ? document.querySelector<HTMLElement>("[data-workspace-split-target]")
    : document.querySelector<HTMLElement>("[data-split-preview]");
  if (!target) return;
  if (side) target.dataset.splitPreview = side;
  else delete target.dataset.splitPreview;
}
