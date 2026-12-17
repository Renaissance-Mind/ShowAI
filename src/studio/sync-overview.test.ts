import { expect, it } from "vitest";
import {
  describeExpiredConnection,
  expiredConnections,
  formatQuotedNames,
  syncMarker,
} from "./useSyncOverview";
import type { ProjectConnection } from "../sync/protocol";

const binding = (patch: Partial<ProjectConnection>): ProjectConnection => ({
  projectId: "p",
  connectionId: "c",
  remoteProjectId: "p",
  role: "editor",
  remoteHead: null,
  localRevision: null,
  status: "synced",
  ...patch,
});

it("marks projects that are read-only, need sign-in or did not sync", () => {
  expect(syncMarker(undefined)).toBeUndefined();
  expect(syncMarker(binding({}))).toBeUndefined();
  expect(syncMarker(binding({ status: "pending" }))).toBeUndefined();
  expect(syncMarker(binding({ role: "viewer" }))).toBe("readOnly");
  expect(syncMarker(binding({ status: "revoked" }))).toBe("readOnly");
  expect(syncMarker(binding({ status: "offline", errorKind: "auth" }))).toBe(
    "signIn",
  );
  expect(
    syncMarker(binding({}), {
      id: "c",
      serverId: "s",
      name: "S",
      url: "https://s",
      user: { id: "u", name: "u" },
      signedOut: true,
    } as never),
  ).toBe("signIn");
  expect(syncMarker(binding({ status: "offline", errorKind: "network" }))).toBe(
    "unsynced",
  );
  expect(syncMarker(binding({ status: "pending", error: "x" }))).toBe(
    "unsynced",
  );
});

it("groups projects whose sign-in expired by connection", () => {
  expect(
    expiredConnections({
      connections: [],
      projects: [
        binding({ projectId: "a", errorKind: "auth", status: "offline" }),
        binding({ projectId: "b", errorKind: "auth", status: "offline" }),
        binding({ projectId: "c", connectionId: "d", errorKind: "network" }),
      ],
    }),
  ).toEqual([
    { connection: undefined, connectionId: "c", projectIds: ["a", "b"] },
  ]);
});

it("does not mark stopped copies read-only or request sign-in for a stopped sync", () => {
  expect(syncMarker(binding({ paused: true, role: "viewer" }))).toBeUndefined();
  expect(
    syncMarker(binding({ paused: true, errorKind: "auth", status: "offline" })),
  ).toBeUndefined();
  expect(
    expiredConnections({
      connections: [],
      projects: [binding({ paused: true, errorKind: "auth" })],
    }),
  ).toEqual([]);
});

it("summarizes expired connections with real project names and never leaks raw UUIDs", () => {
  const orphanUuids = Array.from(
    { length: 50 },
    (_, index) => `f2cbb881-0585-4cea-8aff-${String(index).padStart(12, "0")}`,
  );
  const summary = describeExpiredConnection(
    {
      connection: {
        id: "conn-1",
        serverId: "srv-1",
        name: "RenaissanceMind",
        url: "https://sync.example.com",
        user: { id: "u1", name: "Sariel" },
      },
      connectionId: "conn-1",
      projectIds: [
        ...orphanUuids,
        "p-showai",
        "p-review",
        "p-paper",
        "p-rsi",
        "p-archived",
        "p-hidden",
      ],
    },
    [
      { id: "p-showai", name: "ShowAI", archived: false },
      { id: "p-review", name: "Review", archived: false },
      { id: "p-paper", name: "论文讲解", archived: false },
      { id: "p-rsi", name: "RSI", archived: false },
    ],
    new Map([
      ["p-archived", { name: "2025.12 VAE", archived: true }],
      ["p-hidden", { name: "个人管理台", archived: false }],
    ]),
    new Set(["p-hidden"]),
  );

  expect(summary.accountLabel).toBe("RenaissanceMind · Sariel");
  expect(summary.totalCount).toBe(56);
  expect(summary.previewNames).toEqual(["ShowAI", "Review", "论文讲解"]);
  expect(summary.activeNames).toEqual(["ShowAI", "Review", "论文讲解", "RSI"]);
  expect(summary.inactiveNames).toEqual(["2025.12 VAE", "个人管理台"]);
  expect(summary.unnamedCount).toBe(50);
  expect(summary.expandable).toBe(true);
  for (const name of [...summary.activeNames, ...summary.inactiveNames]) {
    expect(name).not.toContain("f2cbb881-0585-4cea-8aff");
  }

  expect(formatQuotedNames(summary.previewNames, "zh-CN")).toBe(
    "「ShowAI」「Review」「论文讲解」",
  );
  expect(formatQuotedNames(summary.previewNames, "en")).toBe(
    "“ShowAI”, “Review”, “论文讲解”",
  );
});

it("keeps single-project expired summaries compact without needing expansion", () => {
  const summary = describeExpiredConnection(
    {
      connection: undefined,
      connectionId: "conn-1",
      projectIds: ["p-only"],
    },
    [{ id: "p-only", name: "ShowAI", archived: false }],
  );
  expect(summary.totalCount).toBe(1);
  expect(summary.previewNames).toEqual(["ShowAI"]);
  expect(summary.unnamedCount).toBe(0);
  expect(summary.expandable).toBe(false);
});
