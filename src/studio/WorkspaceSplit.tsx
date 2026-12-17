import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { X } from "../ui/icons";
import { useTranslator } from "../i18n/react";
import studioMessages from "../i18n/messages/studio";
import type { WorkspaceSplit as WorkspaceSplitState } from "./workspace-tabs";
import "./workspace-split.css";

type Pane = "primary" | "secondary";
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
  inlineAddress,
  primaryAddress,
  secondaryAddress,
  primaryTitle,
  findBar,
  notices,
  focusedPane,
  primary,
  secondary,
  onFocusPane,
  onResize,
  onClose,
}: {
  split?: WorkspaceSplitState;
  visible: boolean;
  dropEnabled: boolean;
  inlineAddress: boolean;
  primaryAddress: ReactNode;
  secondaryAddress: ReactNode;
  primaryTitle: string;
  findBar?: ReactNode;
  notices?: ReactNode;
  focusedPane: Pane;
  primary: ReactNode;
  secondary: ReactNode;
  onFocusPane: (pane: Pane) => void;
  onResize: (ratio: number) => void;
  onClose: (pane: Pane) => void;
}) {
  const t = useTranslator(studioMessages);
  const shell = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const resizing = useRef<ResizeGesture | null>(null);
  const latest = useRef(onResize);
  latest.current = onResize;
  const shown = visible && split ? split : undefined;

  const paint = (ratio: number) =>
    shell.current?.style.setProperty("--split-main", `${ratio * 100}%`);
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
  const closeButton = (pane: Pane, title: string) => (
    <button
      type="button"
      className="studio-split-close showai-button"
      aria-label={t("closeSplitNamed", { title })}
      title={t("closeSplit")}
      onClick={() => onClose(pane)}
    >
      <X size={15} />
    </button>
  );
  return (
    <div
      ref={shell}
      className="studio-split-shell"
      data-side={shown?.side}
      style={style}
    >
      {inlineAddress && !shown ? (
        primaryAddress
      ) : (
        <div className="studio-split-address-row">
          <div
            className="studio-split-address-primary"
            data-focused={shown && focusedPane === "primary" ? "" : undefined}
            onPointerDownCapture={() => onFocusPane("primary")}
          >
            {primaryAddress}
            {shown && closeButton("primary", primaryTitle)}
          </div>
          {shown && (
            <div className="studio-split-address-gap" aria-hidden="true" />
          )}
          {shown && (
            <div
              className="studio-split-address-secondary"
              data-focused={focusedPane === "secondary" ? "" : undefined}
              onPointerDownCapture={() => onFocusPane("secondary")}
            >
              {secondaryAddress}
              {closeButton("secondary", shown.entry.title)}
            </div>
          )}
        </div>
      )}
      <div
        ref={stage}
        className="studio-split-stage"
        data-workspace-split-target={dropEnabled ? "" : undefined}
        data-side={shown?.side}
      >
        {notices}
        <div
          className="studio-split-primary"
          data-focused={shown && focusedPane === "primary" ? "" : undefined}
          onPointerDownCapture={() => onFocusPane("primary")}
        >
          {(!shown || focusedPane === "primary") && findBar}
          {primary}
        </div>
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
                if (resizing.current?.pointerId === event.pointerId)
                  finish(true);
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
              data-focused={focusedPane === "secondary" ? "" : undefined}
              onPointerDownCapture={() => onFocusPane("secondary")}
            >
              {focusedPane === "secondary" && findBar}
              {secondary}
            </section>
          </>
        )}
        <div className="studio-split-preview" aria-hidden="true" />
      </div>
    </div>
  );
}
