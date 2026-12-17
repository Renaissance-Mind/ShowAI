import { useCallback, useEffect, useRef, useState } from "react";
import type { ProblemTone, QueuedProblem } from "../../problems";
import type { LibraryState } from "./useLibraryState";
import type { RouteState } from "./useRouteState";
import type { DirectoryState } from "./useDirectory";
import type { PageState } from "./types";

export interface NoticeDescriptor {
  key: string;
  tone: ProblemTone;
  priority: number;
}

const SESSION_HIDDEN_KEY = "showai:hidden-notices";

function readSessionHidden(): string[] {
  try {
    const raw = globalThis.sessionStorage?.getItem(SESSION_HIDDEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function writeSessionHidden(keys: Iterable<string>) {
  try {
    const persisted = [...keys].filter(
      (key) => key.startsWith("expired:") || key.startsWith("readonly:"),
    );
    if (persisted.length)
      globalThis.sessionStorage?.setItem(
        SESSION_HIDDEN_KEY,
        JSON.stringify(persisted),
      );
    else globalThis.sessionStorage?.removeItem(SESSION_HIDDEN_KEY);
  } catch {
    // Ignore storage errors in restricted hosts.
  }
}

export function highestNoticeTone(
  items: readonly Pick<NoticeDescriptor, "tone">[],
): ProblemTone {
  if (items.some((item) => item.tone === "error")) return "error";
  if (items.some((item) => item.tone === "warning")) return "warning";
  return "info";
}

export function collectStudioNoticeMeta({
  problems,
  library,
  route,
  directory,
  page,
}: {
  problems: readonly Pick<QueuedProblem, "id">[];
  library: {
    unreadableProjects: readonly Pick<
      LibraryState["unreadableProjects"][number],
      "directory"
    >[];
    dismissedUnreadable: readonly string[];
    syncOverview: Pick<LibraryState["syncOverview"], "expired" | "bindings">;
  };
  route: Pick<RouteState, "view" | "selectedProject" | "settingsSection">;
  directory: Pick<DirectoryState, "syncReadOnly">;
  page: {
    backgroundIssues: readonly Pick<
      PageState["backgroundIssues"][number],
      "kind" | "projectId" | "pageId"
    >[];
    draftNotice: string;
    error: string;
    status: PageState["status"];
    record: PageState["record"];
    draft: Pick<NonNullable<PageState["draft"]>, "id"> | null;
    availableDrafts: readonly Pick<
      PageState["availableDrafts"][number],
      "id"
    >[];
  };
}): NoticeDescriptor[] {
  const list: NoticeDescriptor[] = [];
  const { view, selectedProject, settingsSection } = route;

  if (view === "page" && page.error && page.status !== "conflict") {
    list.push({ key: "save:failure", tone: "error", priority: 4 });
  }
  if (view === "page" && page.error && page.status === "conflict") {
    list.push({ key: "save:conflict", tone: "error", priority: 4 });
  }
  for (const entry of problems) {
    list.push({ key: `problem:${entry.id}`, tone: "error", priority: 3 });
  }
  const onSyncSettings = view === "settings" && settingsSection === "sync";
  if (!onSyncSettings) {
    for (const entry of library.syncOverview.expired) {
      list.push({
        key: `expired:${entry.connectionId}`,
        tone: "warning",
        priority: 3,
      });
    }
  }
  for (const issue of page.backgroundIssues) {
    if (issue.kind === "retire") {
      list.push({
        key: `retire:${issue.projectId}:${issue.pageId}`,
        tone: "error",
        priority: 3,
      });
    }
  }
  const nonRetireIssues = page.backgroundIssues.filter(
    (issue) => issue.kind !== "retire",
  );
  if (nonRetireIssues.length > 0) {
    const signature = nonRetireIssues
      .map((issue) => `${issue.projectId}:${issue.pageId}`)
      .sort()
      .join(",");
    list.push({
      key: `bg-save:${signature}`,
      tone: "error",
      priority: 3,
    });
  }
  if ((view === "page" || view === "project") && selectedProject && directory.syncReadOnly) {
    const revoked =
      library.syncOverview.bindings.get(selectedProject)?.status === "revoked";
    list.push({
      key: `readonly:${selectedProject}:${revoked ? "revoked" : "viewer"}`,
      tone: revoked ? "warning" : "info",
      priority: 2,
    });
  }
  for (const item of library.unreadableProjects) {
    if (!library.dismissedUnreadable.includes(item.directory)) {
      list.push({
        key: `unreadable:${item.directory}`,
        tone: "warning",
        priority: 2,
      });
    }
  }
  if (view === "page" && page.record?.retainedSyncConflicts?.length) {
    const variants = page.record.retainedSyncConflicts
      .flatMap((item) => item.variants)
      .filter((variant) => variant.pageId !== page.draft?.id);
    if (variants.length > 0) {
      list.push({
        key: `retained-conflict:${page.draft?.id ?? ""}`,
        tone: "info",
        priority: 2,
      });
    }
  }
  if (view === "page" && page.availableDrafts.length > 0) {
    list.push({
      key: `drafts:${page.draft?.id ?? ""}:${page.availableDrafts.map((item) => item.id).join(",")}`,
      tone: "info",
      priority: 2,
    });
  }
  if (view === "page" && page.draftNotice && !page.error) {
    list.push({
      key: `draft-notice:${page.draft?.id ?? ""}:${page.draftNotice}`,
      tone: "info",
      priority: 1,
    });
  }
  return list;
}

export function computeNoticeVisibility(
  descriptors: readonly NoticeDescriptor[],
  state: {
    hiddenKeys: ReadonlySet<string>;
    panelOpen: boolean;
    trayCollapsed: boolean;
    closedWhileOpen: ReadonlySet<string>;
  },
) {
  const total = descriptors.length;
  const tone = highestNoticeTone(descriptors);
  const visibleKeys = new Set<string>();
  if (state.panelOpen) {
    for (const item of descriptors) {
      if (!state.closedWhileOpen.has(item.key)) visibleKeys.add(item.key);
    }
  } else if (!state.trayCollapsed) {
    for (const item of descriptors) {
      if (!state.hiddenKeys.has(item.key)) visibleKeys.add(item.key);
    }
  }
  const shown = visibleKeys.size > 0;
  const hiddenCount = shown ? Math.max(0, total - visibleKeys.size) : total;
  return {
    total,
    tone,
    shown,
    visibleKeys,
    hiddenCount,
  };
}

export function useNoticeCenter() {
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(
    () => new Set(readSessionHidden()),
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [trayCollapsed, setTrayCollapsed] = useState(false);
  const [closedWhileOpen, setClosedWhileOpen] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const seenUnhidden = useRef<Set<string>>(new Set());

  const hide = useCallback((key: string) => {
    setHiddenKeys((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      writeSessionHidden(next);
      return next;
    });
    setClosedWhileOpen((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });
  }, []);

  const unhide = useCallback((key: string) => {
    setHiddenKeys((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      writeSessionHidden(next);
      return next;
    });
    setClosedWhileOpen((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  }, []);

  const open = useCallback((revealKey?: string) => {
    if (revealKey) {
      setHiddenKeys((current) => {
        if (!current.has(revealKey)) return current;
        const next = new Set(current);
        next.delete(revealKey);
        writeSessionHidden(next);
        return next;
      });
    }
    setClosedWhileOpen(new Set());
    setTrayCollapsed(false);
    setPanelOpen(true);
  }, []);

  const collapse = useCallback(() => {
    setPanelOpen(false);
    setTrayCollapsed(true);
    setClosedWhileOpen(new Set());
  }, []);

  const toggle = useCallback(
    (currentlyShown: boolean) => {
      if (currentlyShown) collapse();
      else open();
    },
    [collapse, open],
  );

  const syncActiveDescriptors = useCallback(
    (
      descriptors: readonly NoticeDescriptor[],
      syncLoaded: boolean,
      activeExpiredIds: ReadonlySet<string>,
    ) => {
      if (descriptors.length === 0) {
        if (panelOpen) setPanelOpen(false);
        if (trayCollapsed) setTrayCollapsed(false);
        seenUnhidden.current.clear();
      } else {
        if (
          panelOpen &&
          descriptors.every((item) => closedWhileOpen.has(item.key))
        ) {
          setPanelOpen(false);
          setClosedWhileOpen(new Set());
        }
        const currentUnhidden = descriptors
          .map((item) => item.key)
          .filter((key) => !hiddenKeys.has(key));
        const hasNewUnhidden = currentUnhidden.some(
          (key) => !seenUnhidden.current.has(key),
        );
        seenUnhidden.current = new Set(currentUnhidden);
        if (hasNewUnhidden && trayCollapsed) {
          setTrayCollapsed(false);
        }
      }

      if (syncLoaded) {
        setHiddenKeys((current) => {
          let changed = false;
          const next = new Set(current);
          for (const key of current) {
            if (key.startsWith("expired:")) {
              const id = key.slice("expired:".length);
              if (!activeExpiredIds.has(id)) {
                next.delete(key);
                changed = true;
              }
            }
          }
          if (!changed) return current;
          writeSessionHidden(next);
          return next;
        });
      }
    },
    [closedWhileOpen, hiddenKeys, panelOpen, trayCollapsed],
  );

  return {
    hiddenKeys,
    panelOpen,
    trayCollapsed,
    closedWhileOpen,
    hide,
    unhide,
    open,
    collapse,
    toggle,
    syncActiveDescriptors,
  };
}

export type NoticeCenterControl = ReturnType<typeof useNoticeCenter>;

export function useSyncNoticeCenter(
  noticeCenter: NoticeCenterControl,
  descriptors: readonly NoticeDescriptor[],
  syncLoaded: boolean,
  expiredConnectionIds: readonly string[],
) {
  const { syncActiveDescriptors } = noticeCenter;
  const expiredKey = expiredConnectionIds.join(",");
  const descriptorKey = descriptors.map((item) => item.key).join("|");
  useEffect(() => {
    syncActiveDescriptors(
      descriptors,
      syncLoaded,
      new Set(expiredConnectionIds),
    );
  }, [
    descriptorKey,
    descriptors,
    expiredConnectionIds,
    expiredKey,
    syncActiveDescriptors,
    syncLoaded,
  ]);
}
