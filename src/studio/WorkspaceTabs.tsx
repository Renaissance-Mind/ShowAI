import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Blocks,
  Columns2,
  Folder,
  History,
  LayoutTemplate,
  Pin,
  PinOff,
  Plus,
  Rows2,
  Settings2,
  X,
} from "../ui/icons";
import {
  LibraryContextMenu,
  type LibraryContextMenuItem,
  type LibraryMenuPoint,
} from "../ui/LibraryContextMenu";
import PageIcon from "../components/PageIcon";
import FolderIcon from "../components/FolderIcon";
import { isContextMenuShortcut } from "./keyboard-shortcuts";
import {
  currentEntry,
  type WorkspaceEntry,
  type WorkspaceSplit,
  type WorkspaceSplitSide,
  type WorkspaceTabsState,
} from "./workspace-tabs";
import {
  setWorkspaceSplitPreview,
  splitSideAtPoint,
} from "./workspace-split-drop";
import "./workspace-tabs.css";
import { useTranslator } from "../i18n/react";
import sidebarMessages from "../i18n/messages/sidebar";
import studioMessages from "../i18n/messages/studio";

const duration = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;

export function WorkspaceHistory({
  busy,
  canBack,
  canForward,
  onStep,
}: {
  busy: boolean;
  canBack: boolean;
  canForward: boolean;
  onStep: (offset: number) => void;
}) {
  const t = useTranslator(sidebarMessages);
  return (
    <div
      className="studio-tab-history"
      role="group"
      aria-label={t("tabHistory")}
    >
      <button
        type="button"
        aria-label={t("back")}
        title={t("back")}
        disabled={busy || !canBack}
        onClick={() => onStep(-1)}
      >
        <ArrowLeft size={16} />
      </button>
      <button
        type="button"
        aria-label={t("forward")}
        title={t("forward")}
        disabled={busy || !canForward}
        onClick={() => onStep(1)}
      >
        <ArrowRight size={16} />
      </button>
    </div>
  );
}

export default function WorkspaceTabs({
  tabs,
  activeId,
  busy,
  onSelect,
  onClose,
  onAdd,
  onMove,
  onSetPinned,
  onSplit,
  canSplit,
  split,
  focusedPane,
  onFocusPane,
  contextItems,
  shortcutHint = true,
}: WorkspaceTabsState & {
  busy: boolean;
  shortcutHint?: boolean;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onAdd: () => void;
  onMove: (id: string, targetId: string, placement: "before" | "after") => void;
  onSetPinned: (id: string, pinned: boolean) => void;
  onSplit: (id: string, side: WorkspaceSplitSide) => void;
  canSplit: boolean;
  split?: WorkspaceSplit;
  focusedPane: "primary" | "secondary";
  onFocusPane: (pane: "primary" | "secondary") => void;
  contextItems: (entry: WorkspaceEntry) => LibraryContextMenuItem[];
}) {
  const t = useTranslator(sidebarMessages);
  const ts = useTranslator(studioMessages);
  const list = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    anchor: HTMLButtonElement;
    point?: LibraryMenuPoint;
  } | null>(null);
  const contextTab =
    contextMenu && !busy
      ? tabs.find((tab) => tab.id === contextMenu.tabId)
      : undefined;
  useEffect(() => {
    if (contextMenu && !contextTab) setContextMenu(null);
  }, [contextMenu, contextTab]);
  const gesture = useRef<{
    id: string;
    x: number;
    y: number;
    startX: number;
    startY: number;
    pointerId: number;
    active: boolean;
    finishing: boolean;
    canSplit: boolean;
    splitRect: DOMRect | null;
    splitSide: WorkspaceSplitSide | null;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    firstIndex: number;
    lastIndex: number;
    original: string[];
    layout: Map<string, { left: number; width: number }>;
  } | null>(null);
  const original = gesture.current?.original;
  const tabsMatchDrag =
    original?.length === tabs.length &&
    tabs.every((tab, index) => tab.id === original[index]);
  const latest = useRef({ busy, onMove, onSplit });
  latest.current = { busy, onMove, onSplit };
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const shownOrder = useRef<string[] | null>(null);
  const flip = useRef<Map<string, DOMRect> | null>(null);
  const animations = useRef(new Map<string, Animation>());
  const measure = () =>
    new Map(
      Array.from(
        list.current?.querySelectorAll<HTMLElement>(".studio-tab") ?? [],
        (element) =>
          [element.dataset.tabId!, element.getBoundingClientRect()] as const,
      ),
    );
  const preview = (next: string[] | null) => {
    const current = shownOrder.current;
    if (
      current === next ||
      (current && next && current.join("\n") === next.join("\n"))
    )
      return;
    flip.current = measure();
    shownOrder.current = next;
    setOrder(next);
  };
  const finishDrag = () => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    if (list.current?.hasPointerCapture(current.pointerId))
      list.current.releasePointerCapture(current.pointerId);
    shownOrder.current = null;
    flip.current = null;
    setDragging(null);
    setOrder(null);
    document.body.classList.remove("studio-tab-drag-active");
    document.body.style.cursor = "";
    setWorkspaceSplitPreview(null);
  };
  const openContextMenu = (
    tabId: string,
    anchor: HTMLButtonElement,
    point?: LibraryMenuPoint,
  ) => {
    if (busy) return;
    finishDrag();
    setContextMenu({ tabId, anchor, point });
  };
  const closeAndRestoreFocus = (id: string) => {
    restoreFocus.current = true;
    onClose(id);
  };
  const locate = (x: number, y: number) => {
    const container = list.current;
    const current = gesture.current;
    if (!container || !current) return null;
    const bounds = container.getBoundingClientRect();
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top - current.height ||
      y > bounds.bottom + current.height
    )
      return null;
    const left = x - current.offsetX - bounds.left + container.scrollLeft;
    const right = left + current.width;
    const from = current.original.indexOf(current.id);
    const others = current.original.filter((id) => id !== current.id);
    const index = others.findIndex((id, position) => {
      const slot = current.layout.get(id)!;
      const middle = slot.left + slot.width / 2;
      return position < from ? left < middle : right <= middle;
    });
    const insertion = Math.max(
      current.firstIndex,
      Math.min(current.lastIndex, index < 0 ? others.length : index),
    );
    others.splice(insertion, 0, current.id);
    return others;
  };
  const update = () => {
    const current = gesture.current;
    if (!current) return;
    const side =
      current.canSplit && current.splitRect
        ? splitSideAtPoint(current.splitRect, current.x, current.y)
        : null;
    if (current.splitSide !== side) {
      current.splitSide = side;
      setWorkspaceSplitPreview(side);
    }
    if (side) {
      preview(null);
      document.body.style.cursor = "grabbing";
      return;
    }
    const next = locate(current.x, current.y);
    preview(next);
    document.body.style.cursor = next ? "grabbing" : "not-allowed";
  };
  const moveGhost = () => {
    const current = gesture.current;
    if (!current || !ghost.current) return;
    ghost.current.style.transform = `translate3d(${current.x - current.offsetX}px, ${current.y - current.offsetY}px, 0)`;
  };
  useLayoutEffect(() => {
    const before = flip.current;
    flip.current = null;
    if (!before || !list.current) return;
    for (const animation of animations.current.values()) animation.cancel();
    animations.current.clear();
    for (const element of list.current.querySelectorAll<HTMLElement>(
      ".studio-tab",
    )) {
      const id = element.dataset.tabId!;
      const old = before.get(id);
      if (!old || id === dragging) continue;
      const offset = old.left - element.getBoundingClientRect().left;
      if (Math.abs(offset) < 0.5) continue;
      const animation = element.animate(
        [
          { transform: `translateX(${offset}px)` },
          { transform: "translateX(0)" },
        ],
        { duration: duration(), easing: "cubic-bezier(.2,.8,.2,1)" },
      );
      animations.current.set(id, animation);
      animation.onfinish = () => {
        if (animations.current.get(id) === animation)
          animations.current.delete(id);
      };
    }
  }, [order, dragging]);
  useLayoutEffect(moveGhost, [dragging]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = gesture.current;
      if (
        !current ||
        current.finishing ||
        event.pointerId !== current.pointerId
      )
        return;
      if (latest.current.busy) return finishDrag();
      current.x = event.clientX;
      current.y = event.clientY;
      if (!current.active) {
        if (
          Math.hypot(current.x - current.startX, current.y - current.startY) < 5
        )
          return;
        const container = list.current;
        if (!container) return finishDrag();
        const rects = measure();
        const box = rects.get(current.id);
        if (!box || rects.size < 2) return finishDrag();
        const bounds = container.getBoundingClientRect();
        container.setPointerCapture(current.pointerId);
        current.active = true;
        suppressClick.current = true;
        current.offsetX = current.startX - box.left;
        current.offsetY = current.startY - box.top;
        current.width = box.width;
        current.height = box.height;
        current.original = [...rects.keys()];
        current.splitRect = current.canSplit
          ? (document
              .querySelector<HTMLElement>("[data-workspace-split-target]")
              ?.getBoundingClientRect() ?? null)
          : null;
        current.layout = new Map(
          Array.from(rects, ([id, rect]) => [
            id,
            {
              left: rect.left - bounds.left + container.scrollLeft,
              width: rect.width,
            },
          ]),
        );
        document.body.classList.add("studio-tab-drag-active");
        setDragging(current.id);
      }
      event.preventDefault();
      moveGhost();
      update();
    };
    const up = async (event: PointerEvent) => {
      const current = gesture.current;
      if (
        !current ||
        current.finishing ||
        event.pointerId !== current.pointerId
      )
        return;
      if (!current.active) return finishDrag();
      event.preventDefault();
      current.finishing = true;
      current.x = event.clientX;
      current.y = event.clientY;
      const side =
        !latest.current.busy && current.canSplit && current.splitRect
          ? splitSideAtPoint(current.splitRect, current.x, current.y)
          : null;
      const target =
        latest.current.busy || side ? null : locate(current.x, current.y);
      flushSync(() => {
        preview(null);
        if (!target) return;
        const index = target.indexOf(current.id);
        const from = current.original.indexOf(current.id);
        if (index > from)
          latest.current.onMove(current.id, target[index - 1], "after");
        else if (index < from)
          latest.current.onMove(current.id, target[index + 1], "before");
      });
      if (side) latest.current.onSplit(current.id, side);
      const ghostElement = ghost.current;
      const slot = list.current?.querySelector<HTMLElement>(
        `.studio-tab[data-tab-id="${CSS.escape(current.id)}"]`,
      );
      if (ghostElement && side) {
        const transform = ghostElement.style.transform;
        const animation = ghostElement.animate(
          [
            { transform, opacity: 0.78 },
            { transform: `${transform} scale(0.96)`, opacity: 0 },
          ],
          { duration: duration(), easing: "cubic-bezier(.2,.8,.2,1)" },
        );
        await animation.finished.catch(() => undefined);
      } else if (ghostElement && slot) {
        const to = slot.getBoundingClientRect();
        const from = ghostElement.getBoundingClientRect();
        const animation = ghostElement.animate(
          [
            { transform: `translate3d(${from.x}px, ${from.y}px, 0)` },
            { transform: `translate3d(${to.x}px, ${to.y}px, 0)` },
          ],
          {
            duration: duration(),
            easing: "cubic-bezier(.2,.8,.2,1)",
            fill: "forwards",
          },
        );
        await animation.finished.catch(() => undefined);
      }
      if (gesture.current === current) finishDrag();
    };
    const cancelPointer = (event: PointerEvent) => {
      if (gesture.current?.pointerId === event.pointerId) finishDrag();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        event.stopPropagation();
        finishDrag();
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelPointer);
    window.addEventListener("blur", finishDrag);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("blur", finishDrag);
      window.removeEventListener("keydown", key, true);
      finishDrag();
    };
  }, []);
  useLayoutEffect(() => {
    const current = gesture.current;
    if (!dragging || !current || current.finishing) return;
    if (busy || !tabsMatchDrag) {
      finishDrag();
      return;
    }
    let frame = 0;
    const scroll = () => {
      const container = list.current;
      const point = gesture.current;
      if (!container || !point || point.finishing) return;
      const bounds = container.getBoundingClientRect();
      if (
        point.y >= bounds.top &&
        point.y <= bounds.bottom &&
        point.x >= bounds.left &&
        point.x <= bounds.right
      ) {
        const distance =
          point.x < bounds.left + 32
            ? -10
            : point.x > bounds.right - 32
              ? 10
              : 0;
        if (distance) {
          container.scrollLeft += distance;
          update();
        }
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [dragging, busy, tabsMatchDrag]);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, tabs.length]);
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    list.current
      ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      ?.focus();
  }, [activeId, busy, tabs.length]);
  const draggedTab = tabs.find((tab) => tab.id === dragging);
  const pinnedCount = tabs.filter((tab) => tab.pinned).length;
  const shown =
    order && tabsMatchDrag
      ? order.map((id) => tabs.find((tab) => tab.id === id)!)
      : tabs;
  const tabIcon = (tab: (typeof tabs)[number]) => {
    const entry = currentEntry(tab);
    const view = entry.location.view;
    if (view === "project")
      return <FolderIcon value={entry.icon} size={15} strokeWidth={2} />;
    const Icon =
      view === "projects"
        ? History
        : view === "templates"
          ? LayoutTemplate
          : view === "components"
            ? Blocks
            : view === "settings"
              ? Settings2
              : Folder;
    return (
      <PageIcon
        value={entry.icon}
        size={15}
        fallback={view === "page" ? undefined : <Icon size={15} />}
      />
    );
  };

  return (
    <div
      className="studio-tabs-bar"
      onClickCapture={(event) => {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDownCapture={(event) => {
        if (!event.isPrimary) return;
        if (gesture.current?.finishing) finishDrag();
        if (!gesture.current) suppressClick.current = false;
      }}
    >
      <div
        ref={list}
        className="studio-tabs"
        role="tablist"
        aria-label={t("workspaceTabs")}
        onLostPointerCapture={(event) => {
          const current = gesture.current;
          if (
            event.target === event.currentTarget &&
            current?.pointerId === event.pointerId &&
            !current.finishing
          )
            finishDrag();
        }}
      >
        {shown.map((tab) => {
          const index = tabs.indexOf(tab);
          const entry = currentEntry(tab);
          const active = tab.id === activeId;
          const reorderable =
            !busy && (tab.pinned ? pinnedCount : tabs.length - pinnedCount) > 1;
          const splittable =
            canSplit && !active && entry.location.view === "page";
          const draggable = reorderable || splittable;
          const dragHint = draggable ? t("tabDragHint") : undefined;
          const activeSplit = active ? split : undefined;
          const reversedSplit =
            activeSplit?.side === "left" || activeSplit?.side === "top";
          const startDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
            if (
              !draggable ||
              event.button !== 0 ||
              !event.isPrimary ||
              gesture.current
            )
              return;
            gesture.current = {
              id: tab.id,
              x: event.clientX,
              y: event.clientY,
              startX: event.clientX,
              startY: event.clientY,
              pointerId: event.pointerId,
              active: false,
              finishing: false,
              canSplit: splittable,
              splitRect: null,
              splitSide: null,
              offsetX: 0,
              offsetY: 0,
              width: 0,
              height: 0,
              firstIndex: tab.pinned ? 0 : pinnedCount,
              lastIndex: tab.pinned ? pinnedCount - 1 : tabs.length - 1,
              original: [],
              layout: new Map(),
            };
          };
          return (
            <div
              key={tab.id}
              className="studio-tab"
              data-active={active || undefined}
              data-pinned={tab.pinned || undefined}
              data-split-active={activeSplit ? "" : undefined}
              data-split-side={activeSplit?.side}
              data-tab-id={tab.id}
              data-dragging={dragging === tab.id || undefined}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const anchor =
                  event.currentTarget.querySelector<HTMLButtonElement>(
                    'button[role="tab"]',
                  );
                if (anchor)
                  openContextMenu(tab.id, anchor, {
                    x: event.clientX,
                    y: event.clientY,
                  });
                if (event.ctrlKey) suppressClick.current = true;
              }}
            >
              <button
                type="button"
                role="tab"
                id={`workspace-tab-${tab.id}`}
                aria-selected={active}
                aria-controls="studio-tab-panel"
                aria-label={
                  tab.pinned && !activeSplit ? entry.title : undefined
                }
                aria-haspopup="menu"
                tabIndex={active ? 0 : -1}
                disabled={busy}
                title={dragHint ? `${entry.title}\n${dragHint}` : entry.title}
                aria-description={dragHint}
                data-reorderable={draggable || undefined}
                data-split-slot={
                  activeSplit ? (reversedSplit ? "end" : "start") : undefined
                }
                data-pane-focused={
                  activeSplit && focusedPane === "primary" ? "" : undefined
                }
                onDragStart={(event) => event.preventDefault()}
                onPointerDown={startDrag}
                onClick={() => {
                  restoreFocus.current = true;
                  onFocusPane("primary");
                  onSelect(tab.id);
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    onClose(tab.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (isContextMenuShortcut(event)) {
                    event.preventDefault();
                    event.stopPropagation();
                    openContextMenu(tab.id, event.currentTarget);
                    return;
                  }
                  if (
                    event.altKey &&
                    event.shiftKey &&
                    (event.key === "ArrowLeft" || event.key === "ArrowRight")
                  ) {
                    event.preventDefault();
                    const offset = event.key === "ArrowLeft" ? -1 : 1;
                    const target = tabs[index + offset];
                    if (target)
                      onMove(
                        tab.id,
                        target.id,
                        offset < 0 ? "before" : "after",
                      );
                    return;
                  }
                  const next =
                    event.key === "ArrowRight"
                      ? (index + 1) % tabs.length
                      : event.key === "ArrowLeft"
                        ? (index - 1 + tabs.length) % tabs.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? tabs.length - 1
                            : null;
                  if (next !== null) {
                    event.preventDefault();
                    restoreFocus.current = true;
                    onSelect(tabs[next].id);
                  } else if (event.key === "Delete") {
                    event.preventDefault();
                    closeAndRestoreFocus(tab.id);
                  }
                }}
              >
                {tabIcon(tab)}
                {(!tab.pinned || activeSplit) && (
                  <span className="studio-tab-title">{entry.title}</span>
                )}
              </button>
              {activeSplit && (
                <button
                  type="button"
                  className="studio-tab-split-peer"
                  data-reorderable={reorderable || undefined}
                  data-split-slot={reversedSplit ? "start" : "end"}
                  data-pane-focused={
                    focusedPane === "secondary" ? "" : undefined
                  }
                  tabIndex={-1}
                  disabled={busy}
                  aria-label={ts("splitPane", {
                    title: activeSplit.entry.title,
                  })}
                  title={
                    dragHint
                      ? `${activeSplit.entry.title}\n${dragHint}`
                      : activeSplit.entry.title
                  }
                  onDragStart={(event) => event.preventDefault()}
                  onPointerDown={startDrag}
                  onClick={() => onFocusPane("secondary")}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onClose(tab.id);
                    }
                  }}
                >
                  <PageIcon value={activeSplit.entry.icon} size={15} />
                  <span className="studio-tab-title">
                    {activeSplit.entry.title}
                  </span>
                </button>
              )}
              {!tab.pinned && (
                <button
                  type="button"
                  className="studio-tab-close"
                  tabIndex={active ? 0 : -1}
                  disabled={busy}
                  aria-label={t("closeTabNamed", { title: entry.title })}
                  title={t("closeTab")}
                  onClick={() => closeAndRestoreFocus(tab.id)}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="studio-tab-add"
        disabled={busy}
        aria-label={t("newTab")}
        title={shortcutHint ? t("newTabShortcut") : t("newTab")}
        onClick={() => {
          restoreFocus.current = true;
          onAdd();
        }}
      >
        <Plus size={18} />
      </button>
      {draggedTab &&
        createPortal(
          <div
            ref={ghost}
            className="studio-tab-drag-ghost"
            aria-hidden="true"
            data-active={draggedTab.id === activeId || undefined}
            data-pinned={draggedTab.pinned || undefined}
            style={{
              width: gesture.current?.width,
              height: gesture.current?.height,
            }}
          >
            {tabIcon(draggedTab)}
            {!draggedTab.pinned && (
              <span className="studio-tab-title">
                {currentEntry(draggedTab).title}
              </span>
            )}
          </div>,
          document.body,
        )}
      {contextMenu && contextTab && (
        <LibraryContextMenu
          anchor={contextMenu.anchor}
          point={contextMenu.point}
          label={t("itemActions", { title: currentEntry(contextTab).title })}
          onClose={() => setContextMenu(null)}
          items={[
            {
              label: t(contextTab.pinned ? "unpinTab" : "pinTab"),
              icon: contextTab.pinned ? (
                <PinOff size={15} />
              ) : (
                <Pin size={15} />
              ),
              onSelect: () => {
                onSetPinned(contextTab.id, !contextTab.pinned);
                requestAnimationFrame(() =>
                  contextMenu.anchor.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  }),
                );
              },
            },
            ...(canSplit && currentEntry(contextTab).location.view === "page"
              ? [
                  {
                    label: ts("splitRight"),
                    icon: <Columns2 size={15} />,
                    onSelect: () => onSplit(contextTab.id, "right"),
                  },
                  {
                    label: ts("splitDown"),
                    icon: <Rows2 size={15} />,
                    onSelect: () => onSplit(contextTab.id, "bottom"),
                  },
                ]
              : []),
            ...contextItems(currentEntry(contextTab)),
            {
              label: t("closeTab"),
              icon: <X size={15} />,
              separatorBefore: true,
              onSelect: () => closeAndRestoreFocus(contextTab.id),
            },
          ]}
        />
      )}
    </div>
  );
}
