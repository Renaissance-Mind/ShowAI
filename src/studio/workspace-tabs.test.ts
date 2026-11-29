import { describe, expect, it } from "vitest";
import {
  addWorkspaceTab,
  closeWorkspaceSplit,
  closeWorkspaceTab,
  createWorkspace,
  currentEntry,
  detourReturnOffset,
  moveWorkspaceTab,
  parseWorkspaceTabs,
  pruneWorkspace,
  recentEntry,
  relocateWorkspace,
  resizeWorkspaceSplit,
  sameEntry,
  setWorkspaceAssistantOpen,
  setWorkspaceTabPinned,
  splitWorkspaceTab,
  visitWorkspace,
  type WorkspaceEntry,
} from "./workspace-tabs";
import { commandKey, tabShortcut } from "../workbench/tab-shortcuts";
import { clickDisposition, libraryEntry } from "./open-target";
import { windowQuery } from "../workbench/window-target";
import { splitSideAtPoint } from "./workspace-split-drop";

const page = (id: string, projectId = "project-a"): WorkspaceEntry => ({
  location: { view: "page", projectId, pageId: id, folderId: null },
  title: id,
  scrollTop: 320,
});

describe("workspace tabs", () => {
  it("restores only the active tab and its history in a single-page pane", () => {
    let state = addWorkspaceTab(createWorkspace(page("one")), page("two"));
    state = visitWorkspace(state, page("three"));
    const saved = JSON.stringify({ version: 1, ...state });
    expect(parseWorkspaceTabs(saved, true)).toEqual({
      activeId: state.activeId,
      tabs: [state.tabs[1]],
    });
    expect(parseWorkspaceTabs(saved)).toEqual(state);
  });

  it("treats an entry as unchanged only when nothing the tab shows differs", () => {
    const entry = page("page-a");
    expect(sameEntry(entry, { ...entry })).toBe(true);
    expect(sameEntry(entry, { ...entry, title: "Renamed" })).toBe(false);
    expect(sameEntry(entry, { ...entry, icon: "✦" })).toBe(false);
    expect(sameEntry(entry, { ...entry, scrollTop: 0 })).toBe(false);
    expect(
      sameEntry(entry, {
        ...entry,
        location: { ...entry.location, folderId: "folder" },
      }),
    ).toBe(false);
  });
  it("keeps a location's search so Back returns to the same results", () => {
    const recent = { ...recentEntry(), query: "plan", searchLibrary: true };
    expect(sameEntry(recent, { ...recent })).toBe(true);
    expect(sameEntry(recent, { ...recent, query: "plans" })).toBe(false);
    expect(sameEntry(recent, { ...recent, searchLibrary: false })).toBe(false);
    expect(
      sameEntry({ ...recent, query: "" }, { ...recent, query: undefined }),
    ).toBe(true);
    const state = visitWorkspace(createWorkspace(recent), page("page-a"));
    const bytes = JSON.stringify({ version: 1, ...state });
    expect(parseWorkspaceTabs(bytes)?.tabs[0].entries[0]).toMatchObject({
      query: "plan",
      searchLibrary: true,
    });
    const invalid = JSON.parse(bytes);
    invalid.tabs[0].entries[0].query = 7;
    expect(parseWorkspaceTabs(JSON.stringify(invalid))).toBeUndefined();
  });
  it("drops deleted pages from every tab's history and keeps each tab's place", () => {
    const projectEntry: WorkspaceEntry = {
      location: {
        view: "project",
        projectId: "project-a",
        folderId: null,
        pageId: null,
      },
      title: "Project",
      scrollTop: 0,
    };
    let state = createWorkspace(page("page-a"));
    state = visitWorkspace(state, page("page-b"));
    state = visitWorkspace(state, page("page-a"));
    state = visitWorkspace(state, page("page-c"));
    state = addWorkspaceTab(state, page("page-b"), false);
    state = addWorkspaceTab(state, projectEntry, false);
    const [first, second, third] = state.tabs;
    state = {
      ...state,
      tabs: [{ ...first, cursor: 2 }, second, third],
    };
    const gone = (location: WorkspaceEntry["location"]) =>
      location.view === "page" && location.pageId === "page-b";
    const pruned = pruneWorkspace(state, gone);
    expect(
      pruned.tabs[0].entries.map((entry) => entry.location.pageId),
    ).toEqual(["page-a", "page-c"]);
    expect(pruned.tabs[0].cursor).toBe(0);
    expect(pruned.tabs[1].entries).toEqual([recentEntry()]);
    expect(pruned.tabs[1].cursor).toBe(0);
    expect(pruned.tabs[2]).toBe(third);
    expect(pruned.activeId).toBe(state.activeId);
    expect(pruneWorkspace(pruned, gone)).toBe(pruned);
  });
  it("points history at a page moved to another project, so Back still opens it", () => {
    let state = createWorkspace(page("page-a"));
    state = visitWorkspace(state, page("page-b"));
    state = visitWorkspace(state, page("page-c"));
    state = addWorkspaceTab(state, page("page-b", "project-b"), false);
    const moved = (location: WorkspaceEntry["location"]) =>
      location.projectId === "project-a" &&
      location.view === "page" &&
      location.pageId === "page-b";
    const relocated = relocateWorkspace(state, moved, "project-c");
    expect(
      relocated.tabs[0].entries.map(
        (entry) => `${entry.location.projectId}/${entry.location.pageId}`,
      ),
    ).toEqual(["project-a/page-a", "project-c/page-b", "project-a/page-c"]);
    expect(relocated.tabs[0].cursor).toBe(2);
    expect(relocated.tabs[1]).toBe(state.tabs[1]);
    expect(relocateWorkspace(relocated, moved, "project-c")).toBe(relocated);
  });
  it("moves tabs in either direction while preserving selection, history and Agent state", () => {
    const first = createWorkspace(page("page-a"));
    const visited = visitWorkspace(first, page("page-b"));
    const state = addWorkspaceTab(
      addWorkspaceTab(
        setWorkspaceAssistantOpen(visited, first.activeId, true),
        page("page-c"),
      ),
      page("page-d"),
    );
    const [a, b, c] = state.tabs;
    const right = moveWorkspaceTab(state, a.id, c.id, "after");
    expect(right.tabs).toEqual([b, c, a]);
    expect(right.activeId).toBe(c.id);
    expect(right.tabs[2]).toBe(a);
    expect(a.assistantOpen).toBe(true);
    expect(a.entries.map((entry) => entry.location.pageId)).toEqual([
      "page-a",
      "page-b",
    ]);
    const left = moveWorkspaceTab(right, c.id, b.id, "before");
    expect(left.tabs).toEqual([c, b, a]);
    expect(left.activeId).toBe(c.id);
    expect(parseWorkspaceTabs(JSON.stringify({ version: 1, ...left }))).toEqual(
      left,
    );
    expect(state.tabs).toEqual([a, b, c]);
  });

  it("ignores missing, identical and already adjacent reorder targets", () => {
    const state = addWorkspaceTab(
      createWorkspace(page("page-a")),
      page("page-b"),
    );
    const [a, b] = state.tabs;
    expect(moveWorkspaceTab(state, "missing", b.id, "after")).toBe(state);
    expect(moveWorkspaceTab(state, a.id, "missing", "before")).toBe(state);
    expect(moveWorkspaceTab(state, a.id, a.id, "before")).toBe(state);
    expect(moveWorkspaceTab(state, a.id, b.id, "before")).toBe(state);
    expect(moveWorkspaceTab(state, b.id, a.id, "after")).toBe(state);
  });

  it("pins tabs at the far left without replacing their sessions", () => {
    const visited = visitWorkspace(
      createWorkspace(page("page-a")),
      page("page-b"),
    );
    const state = addWorkspaceTab(
      addWorkspaceTab(
        setWorkspaceAssistantOpen(visited, visited.activeId, true),
        page("page-c"),
      ),
      page("page-d"),
    );
    const [a, b, c] = state.tabs;
    const pinned = setWorkspaceTabPinned(
      setWorkspaceTabPinned(state, a.id, true),
      b.id,
      true,
    );
    expect(pinned.tabs).toEqual([
      { ...b, pinned: true },
      { ...a, pinned: true },
      c,
    ]);
    expect(pinned.tabs[1].entries).toBe(a.entries);
    expect(pinned.activeId).toBe(c.id);
    expect(
      parseWorkspaceTabs(JSON.stringify({ version: 1, ...pinned })),
    ).toEqual(pinned);
    expect(setWorkspaceTabPinned(pinned, b.id, true)).toBe(pinned);
    expect(setWorkspaceTabPinned(pinned, b.id, false).tabs).toEqual([
      { ...a, pinned: true },
      { ...b, pinned: false },
      c,
    ]);
  });

  it("reorders tabs within each group while keeping fixed tabs on the left", () => {
    let state = createWorkspace(page("page-a"));
    for (const id of ["page-b", "page-c", "page-d"])
      state = addWorkspaceTab(state, page(id));
    const [a, b, c, d] = state.tabs;
    const pinned = setWorkspaceTabPinned(
      setWorkspaceTabPinned(state, b.id, true),
      a.id,
      true,
    );
    expect(moveWorkspaceTab(pinned, c.id, a.id, "before")).toBe(pinned);
    expect(moveWorkspaceTab(pinned, a.id, d.id, "after")).toBe(pinned);
    const moved = moveWorkspaceTab(
      moveWorkspaceTab(pinned, b.id, a.id, "before"),
      d.id,
      c.id,
      "before",
    );
    expect(moved.tabs.map((tab) => tab.id)).toEqual([b.id, a.id, d.id, c.id]);
    expect(moved.activeId).toBe(d.id);
  });

  it("closes the active tab using its new neighbors after reordering", () => {
    const state = addWorkspaceTab(
      addWorkspaceTab(createWorkspace(page("page-a")), page("page-b")),
      page("page-c"),
    );
    const [a, b, c] = state.tabs;
    const moved = moveWorkspaceTab(state, c.id, a.id, "before");
    const closed = closeWorkspaceTab(moved, c.id);
    expect(closed.tabs).toEqual([a, b]);
    expect(closed.activeId).toBe(a.id);
  });

  it("keeps the Agent panel open state per tab and restores it with the window session", () => {
    const initial = createWorkspace(page("page-a"));
    const opened = setWorkspaceAssistantOpen(initial, initial.activeId, true);
    const other = addWorkspaceTab(opened, page("page-a"));
    expect(other.tabs[0].assistantOpen).toBe(true);
    expect(other.tabs[1].assistantOpen).toBeUndefined();
    const closed = setWorkspaceAssistantOpen(other, other.activeId, false);
    expect(closed.tabs[0].assistantOpen).toBe(true);
    expect(closed.tabs[1].assistantOpen).toBe(false);
    const completed = setWorkspaceAssistantOpen(closed, initial.activeId, true);
    expect(completed.tabs[1].assistantOpen).toBe(false);
    expect(
      parseWorkspaceTabs(JSON.stringify({ version: 1, ...completed })),
    ).toEqual(completed);
    expect(
      parseWorkspaceTabs(
        JSON.stringify({
          version: 1,
          ...completed,
          tabs: [{ ...completed.tabs[0], assistantOpen: "true" }],
        }),
      ),
    ).toBeUndefined();
  });
  it("opens a target in the background while preserving the current tab and its forward history", () => {
    const visited = visitWorkspace(
      visitWorkspace(createWorkspace(), page("page-a")),
      page("page-b"),
    );
    const original = { ...visited, tabs: [{ ...visited.tabs[0], cursor: 1 }] };
    const target = page("page-c", "project-b");
    const opened = addWorkspaceTab(original, target, false);
    expect(opened.activeId).toBe(original.activeId);
    expect(opened.tabs[0]).toEqual(original.tabs[0]);
    expect(opened.tabs[1].entries).toEqual([target]);
    expect(original.tabs).toHaveLength(1);
    const foreground = addWorkspaceTab(original, target, true);
    expect(foreground.activeId).toBe(foreground.tabs[1].id);
    expect(foreground.tabs[0]).toEqual(original.tabs[0]);
  });

  it("can open the same page in distinct tabs", () => {
    const original = createWorkspace(page("page-a"));
    const opened = addWorkspaceTab(original, page("page-a"), false);
    expect(opened.tabs).toHaveLength(2);
    expect(opened.tabs[1].id).not.toBe(opened.tabs[0].id);
    expect(currentEntry(opened.tabs[1]).location).toEqual(
      currentEntry(opened.tabs[0]).location,
    );
  });
  it("opens a fresh Recent tab without changing the existing page and its history", () => {
    const original = visitWorkspace(createWorkspace(), page("page-a"));
    const opened = addWorkspaceTab(original);
    expect(opened.tabs[0]).toEqual(original.tabs[0]);
    expect(opened.activeId).toBe(opened.tabs[1].id);
    expect(currentEntry(opened.tabs[1])).toEqual(recentEntry());
    const navigated = visitWorkspace(opened, page("page-b", "project-b"));
    expect(currentEntry(navigated.tabs[0]).location.pageId).toBe("page-a");
    expect(currentEntry(navigated.tabs[1]).location.projectId).toBe(
      "project-b",
    );
  });

  it("keeps history per tab and discards forward entries only after a new visit", () => {
    let state = visitWorkspace(createWorkspace(), page("page-a"));
    state = visitWorkspace(state, page("page-b"));
    state = addWorkspaceTab(state);
    const other = state.tabs[1];
    state = {
      ...state,
      activeId: state.tabs[0].id,
      tabs: [{ ...state.tabs[0], cursor: 1 }, other],
    };
    state = visitWorkspace(state, page("page-c"));
    expect(state.tabs[0].entries.map((entry) => entry.title)).toEqual([
      "最近",
      "page-a",
      "page-c",
    ]);
    expect(state.tabs[1]).toEqual(other);
  });

  it("returns from templates, components and settings to the entry before the side trip", () => {
    const view = (
      name: "settings" | "templates" | "components",
    ): WorkspaceEntry => ({
      location: { view: name, projectId: null, folderId: null, pageId: null },
      title: name,
      scrollTop: 0,
    });
    let state = visitWorkspace(createWorkspace(), page("page-a"));
    state = visitWorkspace(state, view("templates"));
    state = visitWorkspace(state, view("components"));
    state = visitWorkspace(state, view("settings"));
    expect(detourReturnOffset(state.tabs[0])).toBe(-3);
    state = {
      ...state,
      tabs: [{ ...state.tabs[0], cursor: 2 }],
    };
    expect(detourReturnOffset(state.tabs[0])).toBe(-1);
    const fresh = createWorkspace(view("settings"));
    expect(detourReturnOffset(fresh.tabs[0])).toBeNull();
  });

  it("updates a renamed or moved page in place, including its reading position", () => {
    let state = visitWorkspace(createWorkspace(), page("page-a"));
    const updated = { ...page("page-a"), title: "Renamed", scrollTop: 640 };
    updated.location.folderId = "folder-new";
    state = visitWorkspace(state, updated);
    expect(state.tabs[0].entries).toHaveLength(2);
    expect(currentEntry(state.tabs[0])).toEqual(updated);
  });

  it("closes background tabs without changing selection, and chooses an adjacent tab when active", () => {
    const state = addWorkspaceTab(
      addWorkspaceTab(createWorkspace(page("page-a"))),
    );
    const backgroundClosed = closeWorkspaceTab(state, state.tabs[0].id);
    expect(backgroundClosed.activeId).toBe(state.activeId);
    const activeClosed = closeWorkspaceTab(state, state.activeId);
    expect(activeClosed.activeId).toBe(state.tabs[1].id);
    const middleClosed = closeWorkspaceTab(
      { ...state, activeId: state.tabs[1].id },
      state.tabs[1].id,
    );
    expect(middleClosed.activeId).toBe(state.tabs[2].id);
  });

  it("keeps the window usable on Recent after the last tab closes", () => {
    const state = createWorkspace(page("page-a"));
    const closed = closeWorkspaceTab(state, state.activeId);
    expect(closed.tabs).toHaveLength(1);
    expect(currentEntry(closed.tabs[0])).toEqual(recentEntry());
    expect(closed.activeId).not.toBe(state.activeId);
  });

  it("restores all tab histories and selected tab from valid session data", () => {
    const state = addWorkspaceTab(
      visitWorkspace(createWorkspace(), page("page-a")),
    );
    expect(
      parseWorkspaceTabs(JSON.stringify({ version: 1, ...state })),
    ).toEqual(state);
  });

  it("keeps an independent split entry, side and bounded ratio with its tab", () => {
    const original = createWorkspace(page("page-a"));
    const opened = splitWorkspaceTab(original, page("page-b"), "right");
    expect(opened.tabs[0].split).toEqual({
      entry: page("page-b"),
      side: "right",
      ratio: 0.5,
    });
    expect(original.tabs[0].split).toBeUndefined();
    const resized = resizeWorkspaceSplit(opened, 0.94);
    expect(resized.tabs[0].split?.ratio).toBe(0.8);
    expect(
      parseWorkspaceTabs(JSON.stringify({ version: 1, ...resized })),
    ).toEqual(resized);
    const moved = splitWorkspaceTab(resized, page("page-c"), "top");
    expect(moved.tabs[0].split).toMatchObject({ side: "top", ratio: 0.8 });
    const closed = closeWorkspaceSplit(moved);
    expect(closed.tabs[0].split).toBeUndefined();
    expect(currentEntry(closed.tabs[0])).toEqual(page("page-a"));
    expect(closeWorkspaceSplit(closed)).toBe(closed);
  });

  it("prunes and relocates split pages together with tab history", () => {
    let state = splitWorkspaceTab(
      createWorkspace(page("page-a")),
      page("page-b"),
      "bottom",
    );
    const moved = (location: WorkspaceEntry["location"]) =>
      location.view === "page" && location.pageId === "page-b";
    state = relocateWorkspace(state, moved, "project-c");
    expect(state.tabs[0].split?.entry.location.projectId).toBe("project-c");
    const pruned = pruneWorkspace(state, moved);
    expect(pruned.tabs[0].split).toBeUndefined();
    expect(currentEntry(pruned.tabs[0]).location.pageId).toBe("page-a");
  });

  it("rejects invalid split sessions without rejecting older sessions", () => {
    expect(
      parseWorkspaceTabs(
        JSON.stringify({ version: 1, ...createWorkspace(page("page-a")) }),
      ),
    ).toBeDefined();
    for (const split of [
      { entry: page("page-b"), side: "center", ratio: 0.5 },
      { entry: page("page-b"), side: "right", ratio: 0 },
      { entry: recentEntry(), side: "right", ratio: 0.5 },
    ]) {
      const state = createWorkspace(page("page-a"));
      Object.assign(state.tabs[0], { split });
      expect(
        parseWorkspaceTabs(JSON.stringify({ version: 1, ...state })),
      ).toBeUndefined();
    }
  });

  it("restores built-in documentation pages, which belong to no project", () => {
    const doc = (pageId: string | null): WorkspaceEntry => ({
      location: { view: "docs", projectId: null, folderId: null, pageId },
      title: "快速上手",
      icon: "🚀",
      scrollTop: 0,
    });
    const state = visitWorkspace(createWorkspace(), doc("welcome"));
    expect(
      parseWorkspaceTabs(JSON.stringify({ version: 1, ...state })),
    ).toEqual(state);
    expect(
      parseWorkspaceTabs(
        JSON.stringify({ version: 1, ...createWorkspace(doc(null)) }),
      ),
    ).toBeUndefined();
  });

  it("rejects corrupted sessions, invalid page owners and missing selected tabs", () => {
    expect(parseWorkspaceTabs("broken")).toBeUndefined();
    for (const mutate of [
      (state: ReturnType<typeof createWorkspace>) => {
        state.activeId = "missing";
      },
      (state: ReturnType<typeof createWorkspace>) => {
        state.tabs[0].cursor = 8;
      },
      (state: ReturnType<typeof createWorkspace>) => {
        state.tabs.push(state.tabs[0]);
      },
      (state: ReturnType<typeof createWorkspace>) => {
        state.tabs[0].entries[0].location.projectId = null;
      },
    ]) {
      const state = createWorkspace(page("page-a"));
      mutate(state);
      expect(
        parseWorkspaceTabs(JSON.stringify({ version: 1, ...state })),
      ).toBeUndefined();
    }
  });
});

describe("split drop targeting", () => {
  const rect = {
    left: 100,
    right: 1100,
    top: 80,
    bottom: 880,
    width: 1000,
    height: 800,
  };
  it("covers the full page area by position and leaves outside unchanged", () => {
    expect(splitSideAtPoint(rect, 140, 480)).toBe("left");
    expect(splitSideAtPoint(rect, 420, 480)).toBe("left");
    expect(splitSideAtPoint(rect, 1060, 480)).toBe("right");
    expect(splitSideAtPoint(rect, 780, 480)).toBe("right");
    expect(splitSideAtPoint(rect, 600, 480)).toBe("right");
    expect(splitSideAtPoint(rect, 600, 100)).toBe("top");
    expect(splitSideAtPoint(rect, 600, 260)).toBe("top");
    expect(splitSideAtPoint(rect, 600, 860)).toBe("bottom");
    expect(splitSideAtPoint(rect, 600, 700)).toBe("bottom");
    expect(splitSideAtPoint(rect, 20, 480)).toBeNull();
    expect(splitSideAtPoint(rect, 600, 40)).toBeNull();
  });
  it("uses normalized edge proximity in corners and narrow panes", () => {
    expect(splitSideAtPoint(rect, 110, 90)).toBe("left");
    expect(splitSideAtPoint(rect, 1090, 80)).toBe("top");
    expect(splitSideAtPoint(rect, 850, 200)).toBe("top");
    expect(splitSideAtPoint(rect, 900, 280)).toBe("right");
    const narrow = {
      left: 0,
      right: 240,
      top: 0,
      bottom: 500,
      width: 240,
      height: 500,
    };
    expect(splitSideAtPoint(narrow, 20, 250)).toBe("left");
    expect(splitSideAtPoint(narrow, 220, 250)).toBe("right");
    expect(splitSideAtPoint(narrow, 120, 130)).toBe("top");
    expect(splitSideAtPoint(narrow, 120, 380)).toBe("bottom");
  });
});

describe("opening library targets", () => {
  const click = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };
  it("uses Mac link modifiers, leaving Control-click available for the context menu", () => {
    expect(clickDisposition(click, true)).toBe("current");
    expect(clickDisposition({ ...click, metaKey: true }, true)).toBe("tab");
    expect(
      clickDisposition({ ...click, metaKey: true, shiftKey: true }, true),
    ).toBe("foreground-tab");
    expect(clickDisposition({ ...click, shiftKey: true }, true)).toBe("window");
    expect(clickDisposition({ ...click, ctrlKey: true }, true)).toBe("current");
    expect(clickDisposition({ ...click, button: 1 }, true)).toBe("tab");
    expect(
      clickDisposition({ ...click, altKey: true, metaKey: true }, true),
    ).toBe("current");
  });
  it("uses Control-click on Windows and Linux", () => {
    expect(clickDisposition({ ...click, ctrlKey: true }, false)).toBe("tab");
    expect(
      clickDisposition({ ...click, ctrlKey: true, shiftKey: true }, false),
    ).toBe("foreground-tab");
    expect(clickDisposition({ ...click, shiftKey: true }, false)).toBe(
      "window",
    );
    expect(clickDisposition({ ...click, metaKey: true }, false)).toBe(
      "current",
    );
  });
  it("retains the selected project, folder or page in a new tab and window query", () => {
    const target = {
      projectId: "project-a",
      id: "folder-a",
      title: "Folder A",
      pinned: false,
      parentId: null,
    };
    expect(libraryEntry({ ...target, kind: "folder" }).location).toEqual({
      view: "project",
      projectId: "project-a",
      folderId: "folder-a",
      pageId: null,
    });
    expect(libraryEntry({ ...target, kind: "project" }).location).toEqual({
      view: "project",
      projectId: "project-a",
      folderId: null,
      pageId: null,
    });
    expect(
      libraryEntry({ ...target, kind: "page", parentId: "parent-a" }).location,
    ).toEqual({
      view: "page",
      projectId: "project-a",
      folderId: "parent-a",
      pageId: "folder-a",
    });
    expect(windowQuery({ projectId: "project-a" })).toEqual({
      project: "project-a",
    });
    expect(windowQuery({ restoreTabs: true })).toEqual({ restore: "tabs" });
    expect(windowQuery({ projectId: "project-a", restoreTabs: true })).toEqual({
      project: "project-a",
    });
    expect(
      windowQuery({ projectId: "project-a", folderId: "folder-a" }),
    ).toEqual({ project: "project-a", folder: "folder-a" });
    expect(windowQuery({ projectId: "project-a", pageId: "page-a" })).toEqual({
      project: "project-a",
      page: "page-a",
    });
    expect(
      windowQuery({
        projectId: "project-a",
        pageId: "page-a",
        blocks: "b1,b2",
      }),
    ).toEqual({ project: "project-a", page: "page-a", blocks: "b1,b2" });
    expect(windowQuery({ projectId: "project-a", blocks: "b1" })).toEqual({
      project: "project-a",
    });
    expect(windowQuery({ invite: "invitation" })).toEqual({
      invite: "invitation",
    });
    expect(windowQuery()).toEqual({});
  });
});

describe("desktop and browser tab shortcuts", () => {
  const input = {
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };
  it("supports create, close and cycling, including input focus", () => {
    expect(tabShortcut({ ...input, key: "t", metaKey: true }, true)).toBe(
      "new",
    );
    expect(tabShortcut({ ...input, key: "w", ctrlKey: true }, false)).toBe(
      "close",
    );
    for (const mac of [true, false]) {
      expect(tabShortcut({ ...input, key: "Tab", ctrlKey: true }, mac)).toBe(
        "next",
      );
      expect(
        tabShortcut(
          { ...input, key: "Tab", ctrlKey: true, shiftKey: true },
          mac,
        ),
      ).toBe("previous");
    }
  });
  it("leaves macOS Ctrl editing keys to text and Cmd to other platforms", () => {
    expect(
      tabShortcut({ ...input, key: "w", ctrlKey: true }, true),
    ).toBeUndefined();
    expect(
      tabShortcut({ ...input, key: "t", ctrlKey: true }, true),
    ).toBeUndefined();
    expect(
      tabShortcut({ ...input, key: "t", metaKey: true }, false),
    ).toBeUndefined();
    expect(commandKey({ metaKey: true, ctrlKey: false }, true)).toBe(true);
    expect(commandKey({ metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(commandKey({ metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(commandKey({ metaKey: true, ctrlKey: true }, true)).toBe(false);
  });
  it("does not consume ordinary typing, window shortcuts or alternate-key input", () => {
    expect(tabShortcut({ ...input, key: "t" }, true)).toBeUndefined();
    expect(
      tabShortcut({ ...input, key: "w", metaKey: true, shiftKey: true }, true),
    ).toBeUndefined();
    expect(
      tabShortcut({ ...input, key: "t", metaKey: true, altKey: true }, true),
    ).toBeUndefined();
  });
});
