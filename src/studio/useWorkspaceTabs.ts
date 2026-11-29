import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  antigravityWorkbench,
  browserSearch,
  codexWorkbench,
  isSinglePageWorkbench,
} from "../browser/codex-workbench";
import {
  addWorkspaceTab,
  closeWorkspaceSplit,
  closeWorkspaceTab,
  createWorkspace,
  currentEntry,
  moveWorkspaceTab,
  parseWorkspaceTabs,
  pruneWorkspace,
  relocateWorkspace,
  resizeWorkspaceSplit,
  sameEntry,
  sameLocation,
  setWorkspaceAssistantOpen,
  setWorkspaceTabPinned,
  splitWorkspaceTab,
  visitWorkspace,
  type WorkspaceEntry,
  type WorkspaceLocation,
  type WorkspaceSplitSide,
  type WorkspaceTabsState,
} from "./workspace-tabs";

export function useWorkspaceTabs({
  home,
  ready,
  entry,
  restore,
  getScroll,
  onError,
  beforeClose,
  openSplit: openSplitSession,
  closeSplit: closeSplitSession,
}: {
  home?: string;
  ready: boolean;
  entry: WorkspaceEntry;
  restore: (
    entry: WorkspaceEntry,
    tabId: string,
  ) => Promise<(() => boolean) | null>;
  getScroll: () => number;
  onError: (error: unknown) => void;
  beforeClose?: (tabId: string) => Promise<boolean>;
  openSplit: (entry: WorkspaceEntry, tabId: string) => Promise<boolean>;
  closeSplit: (tabId: string) => Promise<boolean>;
}) {
  const embed = codexWorkbench();
  const dsh = window.__SHOWAI_LOCAL__?.dshWorkbench;
  const ag = antigravityWorkbench();
  const t3Scope = window.__SHOWAI_LOCAL__?.t3Page
    ? ":t3:page"
    : window.__SHOWAI_LOCAL__?.t3Workbench
      ? ":t3:workbench"
      : "";
  const hostScope = dsh
    ? `:dsh:${dsh.instance}`
    : embed
      ? `:codex:${embed.instance}`
      : ag
        ? ag.global
          ? ":antigravity:global"
          : ":antigravity"
        : t3Scope;
  const storageKey = (library: string) => `showai:tabs:${library}${hostScope}`;
  const [state, setState] = useState(() => createWorkspace(entry));
  const current = useRef(state);
  const [switching, setSwitching] = useState(false);
  const pending = useRef(false);
  const closing = useRef(false);
  const library = useRef<string | undefined>(undefined);
  const restored = useRef(false);
  const launch = useRef<"new" | "restored" | null>(null);
  const latest = useRef({
    entry,
    restore,
    getScroll,
    onError,
    beforeClose,
    openSplitSession,
    closeSplitSession,
  });
  latest.current = {
    entry,
    restore,
    getScroll,
    onError,
    beforeClose,
    openSplitSession,
    closeSplitSession,
  };
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const waiting = useRef<{ start: () => void; drop: () => void } | null>(null);
  const idle = useRef<(() => void)[]>([]);

  const publish = (next: WorkspaceTabsState) => {
    current.current = next;
    setState(next);
    if (!library.current) return;
    try {
      const bytes = JSON.stringify({ version: 1, ...next });
      sessionStorage.setItem(storageKey(library.current), bytes);
      if (!hostScope)
        localStorage.setItem(`showai:tabs:last:${library.current}`, bytes);
    } catch (error) {
      latest.current.onError(error);
    }
  };

  const rememberScroll = () => {
    if (pending.current) return;
    current.current = visitWorkspace(current.current, {
      ...latest.current.entry,
      scrollTop: latest.current.getScroll(),
    });
  };

  const busyNow = () => pending.current || closing.current || !readyRef.current;
  const whenFree = (request: () => Promise<boolean>): Promise<boolean> => {
    if (!busyNow()) return request();
    return new Promise<boolean>((resolve, reject) => {
      waiting.current?.drop();
      waiting.current = {
        start: () => void whenFree(request).then(resolve, reject),
        drop: () => resolve(false),
      };
    });
  };
  const switchingNow = () => pending.current || closing.current;
  const drain = () => {
    if (switchingNow()) return;
    const next = waiting.current;
    if (next) {
      if (!readyRef.current) return;
      waiting.current = null;
      next.start();
      return;
    }
    for (const resolve of idle.current.splice(0)) resolve();
  };
  useEffect(() => {
    if (ready) drain();
  });

  const activate = async (next: WorkspaceTabsState) => {
    if (busyNow()) return false;
    pending.current = true;
    const busy = setTimeout(() => setSwitching(true), 150);
    let shown = false;
    try {
      const target = next.tabs.find((tab) => tab.id === next.activeId)!;
      const show = await latest.current.restore(
        currentEntry(target),
        target.id,
      );
      if (!show) return false;
      if (
        target.split &&
        !(await latest.current.openSplitSession(target.split.entry, target.id))
      )
        return false;
      clearTimeout(busy);
      pending.current = false;
      flushSync(() => {
        shown = show();
        if (shown) publish(next);
        setSwitching(false);
      });
      return shown;
    } finally {
      clearTimeout(busy);
      pending.current = false;
      if (!shown) setSwitching(false);
      queueMicrotask(drain);
    }
  };

  useLayoutEffect(() => {
    if (!ready || !home || pending.current || closing.current) return;
    if (library.current !== home) {
      const firstLibrary = !library.current;
      library.current = home;
      let saved: WorkspaceTabsState | undefined;
      let previousLaunch = false;
      const params = browserSearch();
      try {
        saved = parseWorkspaceTabs(
          sessionStorage.getItem(storageKey(home)) ??
            (ag ? sessionStorage.getItem(`showai:tabs:${home}`) : null),
          isSinglePageWorkbench(),
        );
        if (
          !hostScope &&
          !saved &&
          firstLibrary &&
          params.get("restore") === "tabs"
        ) {
          saved = parseWorkspaceTabs(
            localStorage.getItem(`showai:tabs:last:${home}`),
          );
          previousLaunch = !!saved;
        }
      } catch (error) {
        latest.current.onError(error);
      }
      const explicit =
        firstLibrary && (params.has("project") || params.has("invite"));
      if (saved && !explicit && !restored.current) {
        restored.current = true;
        if (firstLibrary) launch.current = "restored";
        const fresh = () => publish(createWorkspace(latest.current.entry));
        void activate(saved).then(
          (opened) => {
            if (!opened && previousLaunch) fresh();
          },
          (error) => {
            if (!previousLaunch) return latest.current.onError(error);
            console.warn("Previous tabs could not be restored", error);
            fresh();
          },
        );
      } else {
        restored.current = true;
        if (firstLibrary) launch.current = "new";
        publish(createWorkspace(latest.current.entry));
      }
      return;
    }
    const active = current.current.tabs.find(
      (tab) => tab.id === current.current.activeId,
    )!;
    const previous = currentEntry(active);
    const visited = {
      ...entry,
      scrollTop: sameLocation(previous.location, entry.location)
        ? previous.scrollTop
        : 0,
    };
    if (sameEntry(previous, visited)) return;
    publish(visitWorkspace(current.current, visited));
  }, [home, ready, entry, switching]);

  const select = (id: string) =>
    whenFree(async () => {
      if (
        id === current.current.activeId ||
        !current.current.tabs.some((tab) => tab.id === id)
      )
        return false;
      rememberScroll();
      return activate({ ...current.current, activeId: id });
    });
  const add = () =>
    whenFree(async () => {
      rememberScroll();
      return activate(addWorkspaceTab(current.current));
    });
  const open = (entry: WorkspaceEntry, foreground = true) =>
    whenFree(async () => {
      rememberScroll();
      const next = addWorkspaceTab(current.current, entry, foreground);
      if (foreground) return activate(next);
      publish(next);
      return true;
    });
  const openSplit = (
    entry: WorkspaceEntry,
    side: WorkspaceSplitSide,
    tabId = current.current.activeId,
  ) =>
    whenFree(async () => {
      const tab = current.current.tabs.find((item) => item.id === tabId);
      if (
        !tab ||
        currentEntry(tab).location.view !== "page" ||
        entry.location.view !== "page"
      )
        return false;
      rememberScroll();
      if (!(await latest.current.openSplitSession(entry, tabId))) return false;
      publish(splitWorkspaceTab(current.current, entry, side, tabId));
      return true;
    });
  const dismissSplit = (
    pane: "primary" | "secondary" = "secondary",
    tabId = current.current.activeId,
  ) =>
    whenFree(async () => {
      const tab = current.current.tabs.find(
        (item) => item.id === tabId && item.split,
      );
      if (!tab?.split) return false;
      const surviving = tab.split.entry;
      if (!(await latest.current.closeSplitSession(tabId))) return false;
      if (pane === "secondary") {
        publish(closeWorkspaceSplit(current.current, tabId));
        return true;
      }
      const next = visitWorkspace(
        closeWorkspaceSplit(current.current, tabId),
        surviving,
      );
      try {
        const opened = await activate(next);
        if (!opened) await latest.current.openSplitSession(surviving, tabId);
        return opened;
      } catch (error) {
        await latest.current.openSplitSession(surviving, tabId);
        throw error;
      }
    });
  const close = (id?: string) =>
    whenFree(async () => {
      await closeNow(id ?? current.current.activeId);
      return true;
    });
  const closeNow = async (id: string) => {
    closing.current = true;
    setSwitching(true);
    try {
      rememberScroll();
      if (latest.current.beforeClose && !(await latest.current.beforeClose(id)))
        return;
      const next = closeWorkspaceTab(current.current, id);
      closing.current = false;
      if (next.activeId === current.current.activeId) publish(next);
      else await activate(next);
    } finally {
      closing.current = false;
      if (!pending.current) setSwitching(false);
      queueMicrotask(drain);
    }
  };
  const step = (offset: number) =>
    whenFree(async () => {
      rememberScroll();
      const tab = current.current.tabs.find(
        (tab) => tab.id === current.current.activeId,
      )!;
      const cursor = tab.cursor + offset;
      if (cursor < 0 || cursor >= tab.entries.length) return false;
      return activate({
        ...current.current,
        tabs: current.current.tabs.map((item) =>
          item.id === tab.id ? { ...tab, cursor } : item,
        ),
      });
    });
  const active = state.tabs.find((tab) => tab.id === state.activeId)!;
  return {
    ...state,
    switching,
    isSwitching: () => pending.current || closing.current,
    settled: () =>
      switchingNow() || waiting.current
        ? new Promise<void>((resolve) => idle.current.push(resolve))
        : Promise.resolve(),
    prune: (gone: (location: WorkspaceLocation) => boolean) => {
      const next = pruneWorkspace(current.current, gone);
      if (next !== current.current) publish(next);
    },
    relocate: (
      moved: (location: WorkspaceLocation) => boolean,
      projectId: string,
    ) => {
      const next = relocateWorkspace(current.current, moved, projectId);
      if (next !== current.current) publish(next);
    },
    select,
    add,
    open,
    move: (id: string, targetId: string, placement: "before" | "after") => {
      if (pending.current || closing.current || !ready) return;
      publish(moveWorkspaceTab(current.current, id, targetId, placement));
    },
    setPinned: (id: string, pinned: boolean) => {
      if (busyNow()) return;
      const next = setWorkspaceTabPinned(current.current, id, pinned);
      if (next !== current.current) publish(next);
    },
    close,
    openSplit,
    closeSplit: dismissSplit,
    resizeSplit: (ratio: number, tabId = current.current.activeId) => {
      if (busyNow()) return;
      publish(resizeWorkspaceSplit(current.current, ratio, tabId));
    },
    step,
    rememberScroll,
    assistantOpen: active.assistantOpen ?? false,
    setAssistantOpen: (open: boolean, tabId = current.current.activeId) =>
      publish(setWorkspaceAssistantOpen(current.current, tabId, open)),
    launchState: () => launch.current,
    canBack: active.cursor > 0,
    canForward: active.cursor < active.entries.length - 1,
  };
}
