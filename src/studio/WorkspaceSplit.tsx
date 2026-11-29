import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { X } from "../ui/icons";
import PageIcon from "../components/PageIcon";
import { useTranslator } from "../i18n/react";
import studioMessages from "../i18n/messages/studio";
import type { WorkspaceSplit as WorkspaceSplitState } from "./workspace-tabs";
import "./workspace-split.css";

type ResizeGesture = {
  pointerId: number;
  horizontal: boolean;
  before: boolean;
  bounds: DOMRect;
  original: number;
  ratio: number;
};

export default function WorkspaceSplit({
  split,
  visible,
  dropEnabled,
  primary,
  secondary,
  onResize,
  onClose,
}: {
  split?: WorkspaceSplitState;
  visible: boolean;
  dropEnabled: boolean;
  primary: ReactNode;
  secondary: ReactNode;
  onResize: (ratio: number) => void;
  onClose: () => void;
}) {
  const t = useTranslator(studioMessages);
  const stage = useRef<HTMLDivElement>(null);
  const resizing = useRef<ResizeGesture | null>(null);
  const latest = useRef(onResize);
  latest.current = onResize;
  const shown = visible && split ? split : undefined;

  const paint = (ratio: number) =>
    stage.current?.style.setProperty("--split-main", `${ratio * 100}%`);
  const finish = (commit: boolean) => {
    const current = resizing.current;
    if (!current) return;
    resizing.current = null;
    stage.current?.removeAttribute("data-resizing");
    document.body.classList.remove("studio-split-resizing");
    const separator = stage.current?.querySelector<HTMLElement>(
      ".studio-split-divider",
    );
    if (separator?.hasPointerCapture(current.pointerId))
      separator.releasePointerCapture(current.pointerId);
    if (commit) latest.current(current.ratio);
    else paint(current.original);
  };
  useEffect(() => {
    const cancel = () => finish(false);
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !resizing.current) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
      finish(false);
    };
  }, []);
  useEffect(() => {
    if (!shown) finish(false);
  }, [shown]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = resizing.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const position = current.horizontal
      ? (event.clientX - current.bounds.left) / current.bounds.width
      : (event.clientY - current.bounds.top) / current.bounds.height;
    const ratio = current.before ? 1 - position : position;
    current.ratio = Math.max(0.2, Math.min(0.8, ratio));
    paint(current.ratio);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!shown) return;
    const horizontal = shown.side === "left" || shown.side === "right";
    const forward = horizontal ? "ArrowRight" : "ArrowDown";
    const backward = horizontal ? "ArrowLeft" : "ArrowUp";
    if (event.key !== forward && event.key !== backward) return;
    event.preventDefault();
    const direction = event.key === forward ? 1 : -1;
    const placement = shown.side === "left" || shown.side === "top" ? -1 : 1;
    const step = (event.shiftKey ? 0.1 : 0.02) * direction * placement;
    onResize(Math.max(0.2, Math.min(0.8, shown.ratio + step)));
  };
  const style = {
    "--split-main": `${(shown?.ratio ?? 0.5) * 100}%`,
  } as CSSProperties;
  return (
    <div
      ref={stage}
      className="studio-split-stage"
      data-workspace-split-target={dropEnabled ? "" : undefined}
      data-side={shown?.side}
      style={style}
    >
      <div className="studio-split-primary">{primary}</div>
      {shown && (
        <>
          <div
            className="studio-split-divider"
            role="separator"
            tabIndex={0}
            aria-label={t("resizeSplit")}
            aria-orientation={
              shown.side === "left" || shown.side === "right"
                ? "vertical"
                : "horizontal"
            }
            aria-valuemin={20}
            aria-valuemax={80}
            aria-valuenow={Math.round(
              (shown.side === "left" || shown.side === "top"
                ? 1 - shown.ratio
                : shown.ratio) * 100,
            )}
            title={t("resetSplit")}
            onDoubleClick={() => onResize(0.5)}
            onKeyDown={keyDown}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary || resizing.current)
                return;
              event.preventDefault();
              event.currentTarget.focus();
              event.currentTarget.setPointerCapture(event.pointerId);
              const before = shown.side === "left" || shown.side === "top";
              const gesture: ResizeGesture = {
                pointerId: event.pointerId,
                horizontal: shown.side === "left" || shown.side === "right",
                before,
                bounds: stage.current!.getBoundingClientRect(),
                original: shown.ratio,
                ratio: shown.ratio,
              };
              resizing.current = gesture;
              stage.current?.setAttribute("data-resizing", "");
              document.body.classList.add("studio-split-resizing");
            }}
            onPointerMove={move}
            onPointerUp={(event) => {
              if (resizing.current?.pointerId === event.pointerId) finish(true);
            }}
            onPointerCancel={() => finish(false)}
            onLostPointerCapture={() => finish(false)}
          >
            <span aria-hidden="true" />
          </div>
          <section
            className="studio-split-secondary"
            aria-label={t("splitPane", { title: shown.entry.title })}
            data-split-pane
          >
            <header className="studio-split-secondary-header">
              <PageIcon value={shown.entry.icon} size={15} />
              <span
                className="studio-split-secondary-title"
                title={shown.entry.title}
              >
                {shown.entry.title}
              </span>
              <button
                type="button"
                className="showai-button"
                aria-label={t("closeSplit")}
                title={t("closeSplit")}
                onClick={onClose}
              >
                <X size={15} />
              </button>
            </header>
            {secondary}
          </section>
        </>
      )}
      <div className="studio-split-preview" aria-hidden="true" />
    </div>
  );
}
