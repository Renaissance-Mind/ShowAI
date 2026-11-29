import { translator } from "../i18n";
import sidebarMessages from "../i18n/messages/sidebar";

const t = translator(sidebarMessages);

export type WorkspaceView =
  | "projects"
  | "project"
  | "page"
  | "templates"
  | "components"
  | "settings"
  | "docs";

export interface WorkspaceLocation {
  view: WorkspaceView;
  projectId: string | null;
  folderId: string | null;
  pageId: string | null;
}

export interface WorkspaceEntry {
  location: WorkspaceLocation;
  title: string;
  icon?: string;
  scrollTop: number;
  query?: string;
  searchLibrary?: boolean;
}

export type WorkspaceSplitSide = "left" | "right" | "top" | "bottom";

export interface WorkspaceSplit {
  entry: WorkspaceEntry;
  side: WorkspaceSplitSide;
  ratio: number;
}

export interface WorkspaceTab {
  id: string;
  entries: WorkspaceEntry[];
  cursor: number;
  pinned?: boolean;
  assistantOpen?: boolean;
  split?: WorkspaceSplit;
}

export interface WorkspaceTabsState {
  tabs: WorkspaceTab[];
  activeId: string;
}

export const recentEntry = (): WorkspaceEntry => ({
  location: { view: "projects", projectId: null, folderId: null, pageId: null },
  title: t("nav.recent"),
  scrollTop: 0,
});

export function createWorkspace(entry = recentEntry()): WorkspaceTabsState {
  const id = crypto.randomUUID();
  return { tabs: [{ id, entries: [entry], cursor: 0 }], activeId: id };
}

export function currentEntry(tab: WorkspaceTab) {
  return tab.entries[tab.cursor];
}

export function setWorkspaceAssistantOpen(
  state: WorkspaceTabsState,
  tabId: string,
  open: boolean,
): WorkspaceTabsState {
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab.id === tabId ? { ...tab, assistantOpen: open } : tab,
    ),
  };
}

export function sameLocation(a: WorkspaceLocation, b: WorkspaceLocation) {
  return (
    a.view === b.view &&
    a.projectId === b.projectId &&
    (a.view !== "project" || a.folderId === b.folderId) &&
    a.pageId === b.pageId
  );
}

export function sameEntry(a: WorkspaceEntry, b: WorkspaceEntry) {
  return (
    sameLocation(a.location, b.location) &&
    a.location.folderId === b.location.folderId &&
    a.title === b.title &&
    a.icon === b.icon &&
    a.scrollTop === b.scrollTop &&
    (a.query ?? "") === (b.query ?? "") &&
    !!a.searchLibrary === !!b.searchLibrary
  );
}

export function visitWorkspace(
  state: WorkspaceTabsState,
  entry: WorkspaceEntry,
) {
  return {
    ...state,
    tabs: state.tabs.map((tab) => {
      if (tab.id !== state.activeId) return tab;
      if (sameLocation(currentEntry(tab).location, entry.location)) {
        const entries = [...tab.entries];
        entries[tab.cursor] = entry;
        return { ...tab, entries };
      }
      const entries = [...tab.entries.slice(0, tab.cursor + 1), entry].slice(
        -50,
      );
      return { ...tab, entries, cursor: entries.length - 1 };
    }),
  };
}

export function addWorkspaceTab(
  state: WorkspaceTabsState,
  entry = recentEntry(),
  foreground = true,
) {
  const next = createWorkspace(entry);
  return {
    tabs: [...state.tabs, ...next.tabs],
    activeId: foreground ? next.activeId : state.activeId,
  };
}

export function splitWorkspaceTab(
  state: WorkspaceTabsState,
  entry: WorkspaceEntry,
  side: WorkspaceSplitSide,
  tabId = state.activeId,
): WorkspaceTabsState {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab || entry.location.view !== "page") return state;
  const ratio = tab.split?.ratio ?? 0.5;
  if (tab.split?.side === side && sameEntry(tab.split.entry, entry))
    return state;
  return {
    ...state,
    tabs: state.tabs.map((item) =>
      item.id === tabId ? { ...item, split: { entry, side, ratio } } : item,
    ),
  };
}

export function resizeWorkspaceSplit(
  state: WorkspaceTabsState,
  ratio: number,
  tabId = state.activeId,
): WorkspaceTabsState {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab?.split || !Number.isFinite(ratio)) return state;
  const nextRatio = Math.max(0.2, Math.min(0.8, ratio));
  if (tab.split.ratio === nextRatio) return state;
  return {
    ...state,
    tabs: state.tabs.map((item) =>
      item.id === tabId
        ? { ...item, split: { ...item.split!, ratio: nextRatio } }
        : item,
    ),
  };
}

export function closeWorkspaceSplit(
  state: WorkspaceTabsState,
  tabId = state.activeId,
): WorkspaceTabsState {
  if (!state.tabs.some((tab) => tab.id === tabId && tab.split)) return state;
  return {
    ...state,
    tabs: state.tabs.map((tab) => {
      if (tab.id !== tabId || !tab.split) return tab;
      const { split: _, ...rest } = tab;
      return rest;
    }),
  };
}

export function closeWorkspaceTab(state: WorkspaceTabsState, id: string) {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (!tabs.length) return createWorkspace();
  return {
    tabs,
    activeId:
      state.activeId === id
        ? tabs[Math.min(index, tabs.length - 1)].id
        : state.activeId,
  };
}

export function setWorkspaceTabPinned(
  state: WorkspaceTabsState,
  id: string,
  pinned: boolean,
): WorkspaceTabsState {
  const tab = state.tabs.find((item) => item.id === id);
  if (!tab || !!tab.pinned === pinned) return state;
  const tabs = state.tabs.filter((item) => item.id !== id);
  const index = pinned ? 0 : tabs.filter((item) => item.pinned).length;
  tabs.splice(index, 0, { ...tab, pinned });
  return { ...state, tabs };
}

export function pruneWorkspace(
  state: WorkspaceTabsState,
  gone: (location: WorkspaceLocation) => boolean,
): WorkspaceTabsState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    const splitGone = !!tab.split && gone(tab.split.entry.location);
    if (!tab.entries.some((entry) => gone(entry.location)) && !splitGone)
      return tab;
    changed = true;
    const entries: WorkspaceEntry[] = [];
    let cursor = 0;
    tab.entries.forEach((entry, index) => {
      if (gone(entry.location)) return;
      const previous = entries.at(-1);
      if (previous && sameLocation(previous.location, entry.location))
        entries[entries.length - 1] = entry;
      else entries.push(entry);
      if (index <= tab.cursor) cursor = entries.length - 1;
    });
    const next = entries.length
      ? { ...tab, entries, cursor }
      : { ...tab, entries: [recentEntry()], cursor: 0 };
    if (!splitGone) return next;
    const { split: _, ...rest } = next;
    return rest;
  });
  return changed ? { ...state, tabs } : state;
}

export function relocateWorkspace(
  state: WorkspaceTabsState,
  moved: (location: WorkspaceLocation) => boolean,
  projectId: string,
): WorkspaceTabsState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    const splitMoved = !!tab.split && moved(tab.split.entry.location);
    if (!tab.entries.some((entry) => moved(entry.location)) && !splitMoved)
      return tab;
    changed = true;
    return {
      ...tab,
      entries: tab.entries.map((entry) =>
        moved(entry.location)
          ? { ...entry, location: { ...entry.location, projectId } }
          : entry,
      ),
      ...(tab.split && splitMoved
        ? {
            split: {
              ...tab.split,
              entry: {
                ...tab.split.entry,
                location: { ...tab.split.entry.location, projectId },
              },
            },
          }
        : {}),
    };
  });
  return changed ? { ...state, tabs } : state;
}

export function moveWorkspaceTab(
  state: WorkspaceTabsState,
  id: string,
  targetId: string,
  placement: "before" | "after",
): WorkspaceTabsState {
  if (id === targetId) return state;
  const source = state.tabs.find((tab) => tab.id === id);
  const target = state.tabs.find((tab) => tab.id === targetId);
  if (!source || !target || !!source.pinned !== !!target.pinned) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  const index = tabs.findIndex((tab) => tab.id === targetId);
  tabs.splice(index + (placement === "after" ? 1 : 0), 0, source);
  if (tabs.every((tab, index) => tab === state.tabs[index])) return state;
  return { ...state, tabs };
}

export function parseWorkspaceTabs(
  bytes: string | null,
  singlePage = false,
): WorkspaceTabsState | undefined {
  if (!bytes) return;
  let value: unknown;
  try {
    value = JSON.parse(bytes);
  } catch (error) {
    if (error instanceof SyntaxError) return;
    throw error;
  }
  if (!value || typeof value !== "object") return;
  const state = value as WorkspaceTabsState & { version?: number };
  const views: string[] = [
    "projects",
    "project",
    "page",
    "templates",
    "components",
    "settings",
    "docs",
  ];
  const optionalId = (id: unknown) =>
    id === null || (typeof id === "string" && /^[\w-]{1,128}$/.test(id));
  const validEntry = (entry: WorkspaceEntry) => {
    const loc = entry?.location;
    return !(
      !loc ||
      !views.includes(loc.view) ||
      !optionalId(loc.projectId) ||
      !optionalId(loc.folderId) ||
      !optionalId(loc.pageId) ||
      (loc.view === "page" && (!loc.projectId || !loc.pageId)) ||
      (loc.view === "docs" && !loc.pageId) ||
      (loc.view === "project" && !loc.projectId) ||
      typeof entry.title !== "string" ||
      (entry.icon !== undefined && typeof entry.icon !== "string") ||
      (entry.query !== undefined &&
        (typeof entry.query !== "string" || entry.query.length > 1000)) ||
      (entry.searchLibrary !== undefined &&
        typeof entry.searchLibrary !== "boolean") ||
      !Number.isFinite(entry.scrollTop) ||
      entry.scrollTop < 0
    );
  };
  const validSplit = (split: WorkspaceTab["split"]) => {
    if (split === undefined) return true;
    return !!(
      split &&
      typeof split === "object" &&
      ["left", "right", "top", "bottom"].includes(split.side) &&
      Number.isFinite(split.ratio) &&
      split.ratio >= 0.2 &&
      split.ratio <= 0.8 &&
      split.entry?.location.view === "page" &&
      validEntry(split.entry)
    );
  };
  if (
    state.version !== 1 ||
    !Array.isArray(state.tabs) ||
    !state.tabs.length ||
    state.tabs.length > 200
  )
    return;
  const ids = new Set<string>();
  for (const tab of state.tabs) {
    if (
      !tab ||
      typeof tab.id !== "string" ||
      !optionalId(tab.id) ||
      ids.has(tab.id) ||
      !Array.isArray(tab.entries) ||
      !tab.entries.length ||
      tab.entries.length > 50 ||
      !Number.isInteger(tab.cursor) ||
      (tab.pinned !== undefined && typeof tab.pinned !== "boolean") ||
      (tab.assistantOpen !== undefined &&
        typeof tab.assistantOpen !== "boolean") ||
      !validSplit(tab.split) ||
      tab.cursor < 0 ||
      tab.cursor >= tab.entries.length
    )
      return;
    ids.add(tab.id);
    for (const entry of tab.entries) if (!validEntry(entry)) return;
  }
  if (!ids.has(state.activeId)) return;
  const tabs = singlePage
    ? state.tabs.filter((tab) => tab.id === state.activeId)
    : [
        ...state.tabs.filter((tab) => tab.pinned),
        ...state.tabs.filter((tab) => !tab.pinned),
      ];
  return { tabs, activeId: state.activeId };
}

const detourViews = new Set<WorkspaceView>([
  "templates",
  "components",
  "settings",
]);

export function detourReturnOffset(tab: WorkspaceTab): number | null {
  for (let index = tab.cursor - 1; index >= 0; index--)
    if (!detourViews.has(tab.entries[index].location.view))
      return index - tab.cursor;
  return null;
}
