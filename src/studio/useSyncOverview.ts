import { useEffect, useMemo, useState } from "react";
import type { ProjectSummary } from "../core/model";
import { desktop, errorMessage } from "../host/bridge";
import { visibleInterval } from "./visible-interval";
import type { SyncConfiguration, ProjectConnection } from "../sync/protocol";

type Connection = Omit<SyncConfiguration["connections"][number], "token">;
export interface SyncOverviewState {
  projects: ProjectConnection[];
  connections: Connection[];
  hiddenProjectIds?: string[];
}
export type SyncMarker = "unsynced" | "signIn" | "readOnly";

export interface ExpiredProjectMeta {
  name: string;
  archived: boolean;
}

export interface ExpiredConnectionItem {
  connection: Connection | undefined;
  connectionId: string;
  projectIds: string[];
}

export interface ExpiredConnectionSummary {
  accountLabel: string;
  totalCount: number;
  previewNames: string[];
  activeNames: string[];
  inactiveNames: string[];
  unnamedCount: number;
  namedCount: number;
  expandable: boolean;
}

export const EXPIRED_PROJECT_PREVIEW_LIMIT = 3;
export const SYNC_STATUS_FAILURE_THRESHOLD = 3;

export function syncMarker(
  binding: ProjectConnection | undefined,
  connection?: Connection,
): SyncMarker | undefined {
  if (!binding || binding.paused) return undefined;
  if (binding.role === "viewer" || binding.status === "revoked")
    return "readOnly";
  if (binding.errorKind === "auth" || connection?.signedOut) return "signIn";
  if (
    binding.status === "offline" ||
    binding.status === "conflict" ||
    binding.status === "save-failed" ||
    (binding.status === "pending" && !!binding.error)
  )
    return "unsynced";
  return undefined;
}

export function expiredConnections(
  state: SyncOverviewState,
): ExpiredConnectionItem[] {
  const expired = new Map<string, string[]>();
  for (const project of state.projects)
    if (!project.paused && project.errorKind === "auth")
      expired.set(project.connectionId, [
        ...(expired.get(project.connectionId) ?? []),
        project.projectId,
      ]);
  return [...expired].map(([connectionId, projectIds]) => ({
    connection: state.connections.find((item) => item.id === connectionId),
    connectionId,
    projectIds,
  }));
}

export function formatQuotedNames(
  names: readonly string[],
  locale: "zh-CN" | "en",
): string {
  return locale === "zh-CN"
    ? names.map((name) => `「${name}」`).join("")
    : names.map((name) => `“${name}”`).join(", ");
}

export function describeExpiredConnection(
  entry: ExpiredConnectionItem,
  visibleProjects: readonly Pick<ProjectSummary, "id" | "name" | "archived">[],
  scannedMeta?: ReadonlyMap<string, ExpiredProjectMeta>,
  hiddenProjectIds?: ReadonlySet<string>,
): ExpiredConnectionSummary {
  const serverName = entry.connection?.name?.trim() ?? "";
  const userName = entry.connection?.user?.name?.trim() ?? "";
  const accountLabel =
    serverName && userName && serverName !== userName
      ? `${serverName} · ${userName}`
      : serverName || userName || entry.connection?.url?.trim() || "";

  const visibleById = new Map(
    visibleProjects
      .filter((item) => item.name.trim().length > 0)
      .map((item) => [item.id, item]),
  );
  const seenIds = new Set<string>();
  const activeNames: string[] = [];
  const inactiveNames: string[] = [];
  let unnamedCount = 0;

  for (const id of entry.projectIds) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const visible = visibleById.get(id);
    if (visible && !visible.archived && !hiddenProjectIds?.has(id)) {
      activeNames.push(visible.name.trim());
      continue;
    }
    const meta = scannedMeta?.get(id);
    const resolvedName = (visible?.name ?? meta?.name ?? "").trim();
    if (!resolvedName) {
      unnamedCount++;
      continue;
    }
    const isInactive =
      !!visible?.archived || !!meta?.archived || !!hiddenProjectIds?.has(id);
    if (isInactive) inactiveNames.push(resolvedName);
    else activeNames.push(resolvedName);
  }

  const allNamed = [...activeNames, ...inactiveNames];
  const previewNames = allNamed.slice(0, EXPIRED_PROJECT_PREVIEW_LIMIT);
  const totalCount = seenIds.size;
  const namedCount = allNamed.length;
  const expandable =
    namedCount > previewNames.length ||
    (inactiveNames.length > 0 && activeNames.length > 0) ||
    (unnamedCount > 0 && namedCount > 0);

  return {
    accountLabel,
    totalCount,
    previewNames,
    activeNames,
    inactiveNames,
    unnamedCount,
    namedCount,
    expandable,
  };
}

export function useSyncOverview(home?: string) {
  const [state, setState] = useState<SyncOverviewState | null>(null);
  const [failures, setFailures] = useState(0);
  const [lastError, setLastError] = useState("");
  const [projectMeta, setProjectMeta] = useState<
    ReadonlyMap<string, ExpiredProjectMeta>
  >(() => new Map());

  useEffect(() => {
    let active = true;
    let previous = "";
    setState(null);
    setProjectMeta(new Map());
    const read = () =>
      desktop.invoke<SyncOverviewState>("sync:status").then(
        (next) => {
          if (!active) return;
          const value: SyncOverviewState = {
            projects: next.projects,
            connections: next.connections,
            hiddenProjectIds: next.hiddenProjectIds,
          };
          const serialized = JSON.stringify(value);
          if (serialized !== previous) {
            previous = serialized;
            setState(value);
          }
          setFailures(0);
          setLastError("");
        },
        (error: unknown) => {
          if (!active) return;
          setFailures((count) => count + 1);
          setLastError(errorMessage(error));
        },
      );
    void read();
    const stop = visibleInterval(() => void read(), 3000);
    return () => {
      active = false;
      stop();
    };
  }, [home]);

  const expired = useMemo(
    () => (state ? expiredConnections(state) : []),
    [state],
  );
  const expiredProjectKey = useMemo(
    () =>
      [...new Set(expired.flatMap((item) => item.projectIds))].sort().join(","),
    [expired],
  );

  useEffect(() => {
    if (!expiredProjectKey) return;
    let active = true;
    const projectIds = expiredProjectKey.split(",");
    void desktop
      .invoke<{ projects: ProjectSummary[] }>("projects:scan", {
        includeArchived: true,
        includeHidden: true,
        projectIds,
      })
      .then(
        (scan) => {
          if (!active) return;
          setProjectMeta(
            new Map(
              scan.projects.map((item) => [
                item.id,
                { name: item.name, archived: !!item.archived },
              ]),
            ),
          );
        },
        () => {
          // Keep summary count fallback if project metadata scan fails.
        },
      );
    return () => {
      active = false;
    };
  }, [home, expiredProjectKey]);

  return useMemo(() => {
    const bindings = new Map(
      (state?.projects ?? []).map((item) => [item.projectId, item]),
    );
    const markers = new Map<string, SyncMarker>();
    for (const binding of bindings.values()) {
      const marker = syncMarker(
        binding,
        state?.connections.find((item) => item.id === binding.connectionId),
      );
      if (marker) markers.set(binding.projectId, marker);
    }
    const hiddenProjectIds = new Set(state?.hiddenProjectIds ?? []);
    return {
      loaded: !!state,
      bindings,
      markers,
      expired,
      projectMeta,
      hiddenProjectIds,
      failures,
      unavailable: failures >= SYNC_STATUS_FAILURE_THRESHOLD,
      lastError,
    };
  }, [state, expired, projectMeta, failures, lastError]);
}
