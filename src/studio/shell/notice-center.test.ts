import { describe, expect, it } from "vitest";
import {
  collectStudioNoticeMeta,
  computeNoticeVisibility,
  highestNoticeTone,
} from "./useNoticeCenter";

function baseInputs() {
  return {
    problems: [] as { id: number }[],
    library: {
      unreadableProjects: [] as {
        directory: string;
        path: string;
        code: string;
        message: string;
      }[],
      dismissedUnreadable: [] as string[],
      syncOverview: {
        loaded: true,
        bindings: new Map(),
        markers: new Map(),
        expired: [] as {
          connection: undefined;
          connectionId: string;
          projectIds: string[];
        }[],
        projectMeta: new Map(),
        hiddenProjectIds: new Set<string>(),
        failures: 0,
        unavailable: false,
        lastError: "",
      },
    },
    route: {
      view: "projects" as const,
      selectedProject: null as string | null,
      settingsSection: "general" as const,
    },
    directory: {
      syncReadOnly: false as boolean | undefined,
    },
    page: {
      backgroundIssues: [] as {
        kind?: "retire";
        projectId: string;
        pageId: string;
        title: string;
        error: string;
      }[],
      draftNotice: "",
      error: "",
      status: "saved" as const,
      record: null,
      draft: null,
      availableDrafts: [] as { id: string; savedAt: number }[],
    },
  };
}

describe("Studio notice center state model", () => {
  it("picks the highest severity tone across active notices", () => {
    expect(highestNoticeTone([])).toBe("info");
    expect(highestNoticeTone([{ tone: "info" }, { tone: "warning" }])).toBe(
      "warning",
    );
    expect(
      highestNoticeTone([
        { tone: "info" },
        { tone: "warning" },
        { tone: "error" },
      ]),
    ).toBe("error");
  });

  it("suppresses expired-login notices while already on Sync settings", () => {
    const input = baseInputs();
    input.library.syncOverview.expired = [
      { connection: undefined, connectionId: "conn-1", projectIds: ["p1"] },
    ];
    expect(collectStudioNoticeMeta(input)).toEqual([
      { key: "expired:conn-1", tone: "warning", priority: 3 },
    ]);

    const onSyncPage = {
      ...input,
      route: {
        ...input.route,
        view: "settings" as const,
        settingsSection: "sync" as const,
      },
    };
    expect(collectStudioNoticeMeta(onSyncPage)).toEqual([]);
  });

  it("supports hiding persistent notices, collapsing the tray and re-expanding all notices", () => {
    const descriptors = [
      { key: "expired:conn-1", tone: "warning" as const, priority: 3 },
      { key: "readonly:p1:viewer", tone: "info" as const, priority: 2 },
    ];

    // Default: both unhidden notices are visible.
    const initial = computeNoticeVisibility(descriptors, {
      hiddenKeys: new Set(),
      panelOpen: false,
      trayCollapsed: false,
      closedWhileOpen: new Set(),
    });
    expect(initial.shown).toBe(true);
    expect(initial.total).toBe(2);
    expect([...initial.visibleKeys]).toEqual([
      "expired:conn-1",
      "readonly:p1:viewer",
    ]);

    // Hiding expired:conn-1 leaves only readonly visible; hiding both hides the tray completely while keeping total=2 for the topbar trigger.
    const allHidden = computeNoticeVisibility(descriptors, {
      hiddenKeys: new Set(["expired:conn-1", "readonly:p1:viewer"]),
      panelOpen: false,
      trayCollapsed: false,
      closedWhileOpen: new Set(),
    });
    expect(allHidden.shown).toBe(false);
    expect(allHidden.total).toBe(2);
    expect(allHidden.tone).toBe("warning");

    // Clicking the topbar pill (panelOpen=true) expands all active notices again.
    const reopened = computeNoticeVisibility(descriptors, {
      hiddenKeys: new Set(["expired:conn-1", "readonly:p1:viewer"]),
      panelOpen: true,
      trayCollapsed: false,
      closedWhileOpen: new Set(),
    });
    expect(reopened.shown).toBe(true);
    expect([...reopened.visibleKeys]).toEqual([
      "expired:conn-1",
      "readonly:p1:viewer",
    ]);

    // Dismissing one card while panelOpen=true immediately hides that card from the open panel.
    const dismissedOneWhileOpen = computeNoticeVisibility(descriptors, {
      hiddenKeys: new Set(["expired:conn-1", "readonly:p1:viewer"]),
      panelOpen: true,
      trayCollapsed: false,
      closedWhileOpen: new Set(["expired:conn-1"]),
    });
    expect([...dismissedOneWhileOpen.visibleKeys]).toEqual([
      "readonly:p1:viewer",
    ]);
    expect(dismissedOneWhileOpen.hiddenCount).toBe(1);

    // Collapsing the tray folds away auto-surfaced notices while preserving the topbar count.
    const collapsed = computeNoticeVisibility(descriptors, {
      hiddenKeys: new Set(),
      panelOpen: false,
      trayCollapsed: true,
      closedWhileOpen: new Set(),
    });
    expect(collapsed.shown).toBe(false);
    expect(collapsed.total).toBe(2);
  });
});
