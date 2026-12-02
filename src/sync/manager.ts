import { readFile, rm, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { Buffer } from "node:buffer";
import { atomicLibraryFile } from "../core/library-files";
import { readLibraryBytes } from "../core/library-files";
import { withLibraryLock } from "../core/library-lock";
import { ContentLibrary as GitLibrary } from "../core/content-library";
import { FileStore, CoreError, assertId } from "../core/store";
import { isId } from "../core/identifier";
import { LibraryOperations } from "../core/library-operations";
import type { HistoryEntry } from "../core/history-model";
import { sameFileContents } from "../core/history-codec";
import { WorkspaceProtection } from "../core/workspace-conflicts";
import { serverBaseUrl, serverEndpoint, invitationBaseUrl } from "./server-url";
import { cacheDownload, retainCachedObject } from "./object-cache";
import { resumableUpload } from "./resumable-upload";
import { retryUpload } from "./upload-retry";
import { ProjectEventStream } from "./event-stream";
import { AccountManager, type SessionEndpoint } from "./account-manager";
import { serverFetch as fetch, closeServerTransport } from "./server-fetch";
import { accountCapability } from "./accounts";
import {
  applySnapshotDelta,
  snapshotDelta,
  snapshotDeltaCapability,
} from "./delta";
import {
  eventCapability,
  inlineRevisionCapability,
  maximumEventProjects,
  type ProjectEvent,
} from "./events";
import {
  retainSyncConflicts,
  type RetainedConflict,
  type RetainedPageCopy,
} from "./conflict-retention";
import {
  captureProject,
  decodeSnapshot,
  mergeProjectFiles,
  remapProjectFiles,
  validSnapshotRecord,
  sameFiles,
  snapshotBundles,
  type FileConflict,
  type CapturedSnapshot,
} from "./transfer";
import { bundleHash, hasBundle, storeBundle } from "../core/dataset-bundles";
import { refreshProjectBundles } from "../core/packaging";
import {
  SyncError,
  ServerSessionError,
  syncProtocol,
  identifier,
  validateSnapshot,
  portablePathKey,
  type ProjectConnection,
  type ServerConnection,
  type SnapshotRecord,
  type SyncConfiguration,
  type SyncProject,
  type ProjectRole,
} from "./protocol";
import { translator } from "../i18n";
import syncEngineMessages from "../i18n/messages/syncEngine";

const t = translator(syncEngineMessages);

export interface SyncConflict {
  projectId: string;
  remoteHead: string;
  localHead: string | null;
  files: FileConflict[];
  baseRevision: string | null;
  createdAt: string;
  recovery?: boolean;
}
interface PendingImport {
  serverId: string;
  remoteHead: string;
  originalHead: string | null;
  appliedHead?: string | null;
  localBranch: string | null;
  localHistoryRevision?: string | null;
  files: Record<string, string>;
  needsPublish: boolean;
}
interface AppliedImport {
  serverId: string;
  previousRemoteHead: string | null;
  remote: SnapshotRecord;
  recoveredDraft?: string;
}
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const instances = new Map<string, SyncManager>();
export function syncManager(home: string) {
  const root = resolve(home);
  let manager = instances.get(root);
  if (!manager) {
    manager = new SyncManager(root);
    instances.set(root, manager);
  }
  return manager;
}
export async function stopSyncManagers() {
  await Promise.all([...instances.values()].map((manager) => manager.stop()));
  await closeServerTransport();
}
async function readJson<T>(path: string): Promise<T | undefined> {
  return readFile(path, "utf8").then(
    (value) => JSON.parse(value) as T,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    },
  );
}
export class SyncManager {
  readonly accounts = new AccountManager(this);
  private running: Promise<RetainedPageCopy[]> | undefined;
  private timer?: ReturnType<typeof setTimeout>;
  private started = false;
  private queuedAll = false;
  private queued = new Set<string>();
  private forceQueued = false;
  private dirty = new Set<string>();
  private activeUntil = 0;
  private idleRounds = 0;
  private failedRounds = 0;
  private metrics = { cycles: 0, scanned: 0, skipped: 0, nextPollAt: 0 };
  private observed = new Map<
    string,
    { global: string | null; resource: string | null; identity: string }
  >();
  private streams = new Map<string, ProjectEventStream>();
  private pushed = new Map<string, Map<string, SyncProject>>();
  private pushEligible = false;
  private capabilityRefresh?: Promise<void>;
  private downloads = new Map<
    string,
    {
      connectionId: string;
      remoteProjectId: string;
      projectId?: string;
      controller: AbortController;
      completion?: Promise<unknown>;
      requestId?: string;
    }
  >();
  private cancelledDownloads = new Map<string, number>();
  private downloadKey(url: string, projectId: string) {
    return `${serverBaseUrl(url)}#${projectId}`;
  }
  private transferSignal(url: string, projectId: string, timeout = 30_000) {
    const signal = this.downloads.get(this.downloadKey(url, projectId))
      ?.controller.signal;
    return signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout);
  }
  private checkDownload(
    connection: ServerConnection,
    project: ProjectConnection,
  ) {
    this.downloads
      .get(this.downloadKey(connection.url, project.remoteProjectId))
      ?.controller.signal.throwIfAborted();
  }
  private projectLease(projectId: string) {
    return (
      "sync-project-" +
      hash(projectId).replace(/[0-9a-f]/g, (digit) =>
        String.fromCharCode(97 + parseInt(digit, 16)),
      )
    );
  }
  private async checkTransfer(
    connection: ServerConnection,
    project: ProjectConnection,
  ) {
    this.checkDownload(connection, project);
    if (
      (await this.configuration()).projects.find(
        (item) => item.projectId === project.projectId,
      )?.paused
    )
      throw new CoreError("CONFLICT", t("project.syncPaused"));
  }
  private announced = new Map<
    string,
    { previous: string | null; record: SnapshotRecord }
  >();
  private announcedKey(
    connection: ServerConnection,
    projectId: string,
    revision: string,
  ) {
    return `${connection.id}:${projectId}:${revision}`;
  }
  constructor(
    readonly home: string,
    readonly options: {
      events?: boolean;
      uploadConcurrency?: number;
      trace?: (event: {
        stage: string;
        at: number;
        durationMs?: number;
      }) => void;
    } = {},
  ) {
    const concurrency = options.uploadConcurrency ?? 2;
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
      throw new CoreError(
        "INVALID_DATA",
        "Synchronization upload concurrency must be an integer from 1 to 8.",
      );
  }
  private trace(stage: string, start?: number) {
    this.options.trace?.({
      stage,
      at: Date.now(),
      ...(start === undefined ? {} : { durationMs: Date.now() - start }),
    });
  }
  private get root() {
    return join(this.home, "local", "sync");
  }
  private get configPath() {
    return join(this.root, "config.json");
  }
  async configuration(): Promise<SyncConfiguration> {
    const saved = await readJson<SyncConfiguration>(this.configPath);
    if (saved) {
      if (
        saved.version !== 1 ||
        !Array.isArray(saved.connections) ||
        !Array.isArray(saved.projects) ||
        (saved.pausedProjects !== undefined &&
          !Array.isArray(saved.pausedProjects))
      )
        throw new CoreError("INVALID_DATA", t("config.invalid"));
      const { pausedProjects = [], ...config } = saved;
      const active = new Set(
        config.projects.map((project) => project.projectId),
      );
      return {
        ...config,
        projects: [
          ...config.projects,
          ...pausedProjects
            .filter((project) => !active.has(project.projectId))
            .map((project) => ({ ...project, paused: true })),
        ],
      };
    }
    return {
      version: 1,
      deviceId: crypto.randomUUID(),
      connections: [],
      projects: [],
      defaultConnectionId: null,
    };
  }
  private async update(action: (config: SyncConfiguration) => void) {
    const updated = await withLibraryLock(
      this.home,
      async () => {
        const config = await this.configuration();
        action(config);
        const paused = config.projects.filter((project) => project.paused);
        if (paused.length)
          config.localProjectIds = [
            ...new Set([
              ...(config.localProjectIds ?? []),
              ...paused.map((project) => project.projectId),
            ]),
          ];
        const persisted = {
          ...config,
          projects: config.projects.filter((project) => !project.paused),
          ...(paused.length ? { pausedProjects: paused } : {}),
        };
        await atomicLibraryFile(
          this.home,
          this.configPath,
          Buffer.from(JSON.stringify(persisted, null, 2)),
        );
        return config;
      },
      "sync-settings",
    );
    if (this.started) this.configureStreams(updated);
    return updated;
  }
  private configureStreams(config: SyncConfiguration) {
    if (this.options.events === false) {
      this.pushEligible = false;
      return;
    }
    const enabled = new Set<string>();
    this.pushEligible = true;
    for (const connection of config.connections) {
      if (connection.signedOut) continue;
      const projects = config.projects.filter(
        (project) =>
          project.connectionId === connection.id &&
          !project.pendingCreation &&
          !project.paused,
      );
      if (!projects.length) continue;
      if (!connection.capabilities?.includes(eventCapability)) {
        this.pushEligible = false;
        continue;
      }
      if (projects.length > maximumEventProjects) this.pushEligible = false;
      enabled.add(connection.id);
      let stream = this.streams.get(connection.id);
      if (
        stream &&
        (stream.token !== connection.token || stream.url !== connection.url)
      ) {
        void stream.stop();
        this.streams.delete(connection.id);
        this.pushed.delete(connection.id);
        stream = undefined;
      }
      if (!stream) {
        const created = new ProjectEventStream(
          connection.url,
          connection.token,
          (event) => this.receiveEvent(connection, event),
          () => {
            if (this.streams.get(connection.id) !== created) return;
            this.pushed.delete(connection.id);
            if (this.started) this.wake();
          },
        );
        stream = created;
        this.streams.set(connection.id, stream);
      }
      stream.subscribe(projects.map((project) => project.remoteProjectId));
      stream.start();
    }
    for (const [id, stream] of this.streams)
      if (!enabled.has(id)) {
        this.streams.delete(id);
        this.pushed.delete(id);
        void stream.stop();
      }
  }
  private async receiveEvent(
    connection: ServerConnection,
    event: ProjectEvent,
  ) {
    this.trace("push-received");
    if (!this.started) return;
    if (
      (event.type !== "heads" && event.type !== "revision") ||
      event.serverId !== connection.serverId
    )
      throw new CoreError("INVALID_DATA", t("event.identityMismatch"));
    const config = await this.configuration();
    if (
      !config.connections.some(
        (item) => item.id === connection.id && item.token === connection.token,
      )
    )
      return;
    const bindings = config.projects.filter(
      (item) => item.connectionId === connection.id && !item.paused,
    );
    const allowed = new Set(
      config.projects
        .filter((item) => item.connectionId === connection.id)
        .map((item) => item.remoteProjectId),
    );
    const incoming = event.type === "heads" ? event.projects : [event.project];
    if (!Array.isArray(incoming) || incoming.length > maximumEventProjects)
      throw new CoreError("INVALID_DATA", t("event.invalidCount"));
    for (const project of incoming)
      if (
        !allowed.has(identifier(project.id)) ||
        !["admin", "editor", "viewer"].includes(project.role) ||
        typeof project.archived !== "boolean" ||
        (project.head !== null && !/^[a-f0-9]{64}$/.test(project.head))
      )
        throw new CoreError("INVALID_DATA", t("event.invalidProject"));
    let record = event.type === "revision" ? event.record : undefined;
    if (
      event.type === "revision" &&
      !record &&
      event.delta &&
      event.project.head &&
      typeof event.previousHead === "string" &&
      /^[a-f0-9]{64}$/.test(event.previousHead)
    ) {
      const binding = bindings.find(
        (item) => item.remoteProjectId === event.project.id,
      );
      const base =
        binding &&
        (await this.cachedRecord(connection, binding, event.previousHead));
      if (base?.snapshot.format === syncProtocol)
        try {
          const rebuilt: SnapshotRecord = {
            revision: event.project.head,
            source: event.delta.source,
            snapshot: applySnapshotDelta(
              base.snapshot,
              event.delta,
              event.project.id,
            ),
          };
          if (await validSnapshotRecord(rebuilt)) record = rebuilt;
        } catch {
        }
    }
    if (event.type === "revision" && record) {
      if (record.revision !== event.project.head)
        throw new CoreError("INVALID_DATA", t("event.revisionMismatch"));
      for (const binding of bindings.filter(
        (item) => item.remoteProjectId === event.project.id,
      )) {
        await this.cacheRecord(connection, binding, record);
        const ids = new Set(Object.values(record.snapshot.files));
        for (const [digest, value] of Object.entries(event.objects ?? {})) {
          if (!ids.has(digest) || typeof value !== "string")
            throw new CoreError("INVALID_DATA", t("event.foreignObject"));
          const bytes = Buffer.from(value, "base64");
          if (
            bytes.length > 64 * 1024 ||
            bytes.toString("base64") !== value ||
            hash(bytes) !== digest
          )
            throw new CoreError("INVALID_DATA", t("event.invalidDigest"));
          await atomicLibraryFile(
            this.home,
            this.objectPath(digest, this.cacheKey(connection, binding)),
            bytes,
          );
        }
      }
      if (
        Number.isSafeInteger(event.sequence) &&
        Number.isSafeInteger(event.previousSequence) &&
        event.sequence! === event.previousSequence! + 1 &&
        ((event.previousHead === null &&
          record.snapshot.parents.length === 0) ||
          (typeof event.previousHead === "string" &&
            /^[a-f0-9]{64}$/.test(event.previousHead) &&
            record.snapshot.parents.includes(event.previousHead)))
      ) {
        this.announced.set(
          this.announcedKey(connection, event.project.id, record.revision),
          { previous: event.previousHead, record: record },
        );
        while (this.announced.size > 200)
          this.announced.delete(this.announced.keys().next().value!);
      }
    }
    const heads =
      event.type === "heads"
        ? new Map<string, SyncProject>()
        : (this.pushed.get(connection.id) ?? new Map<string, SyncProject>());
    for (const project of incoming) heads.set(project.id, project);
    this.pushed.set(connection.id, heads);
    const changed = bindings.filter((binding) => {
      const head = heads.get(binding.remoteProjectId);
      return (
        this.streams.get(connection.id)?.covers(binding.remoteProjectId) &&
        !binding.pendingCreation &&
        (!head ||
          head.head !== binding.remoteHead ||
          head.role !== binding.role)
      );
    });
    if (changed.length) {
      this.activeUntil = Date.now() + 60_000;
      void this.dispatch(changed.map((item) => item.projectId)).catch((error) =>
        console.error("Pushed project synchronization failed", error),
      );
    }
  }
  private cacheKey(connection: ServerConnection, project: ProjectConnection) {
    return hash(
      JSON.stringify([
        identifier(connection.serverId),
        identifier(project.remoteProjectId),
      ]),
    );
  }
  private snapshotPath(
    connection: ServerConnection,
    project: ProjectConnection,
    revision: string,
  ) {
    if (!/^[a-f0-9]{64}$/.test(revision))
      throw new CoreError("INVALID_DATA", "Invalid project snapshot revision.");
    return join(
      this.root,
      "snapshots",
      this.cacheKey(connection, project),
      `${revision}.json`,
    );
  }
  private currentCachePath(
    connection: ServerConnection,
    project: ProjectConnection,
    slot: string,
  ) {
    return join(
      this.root,
      "current-snapshots",
      this.cacheKey(connection, project),
      `${slot}.json`,
    );
  }
  private async promoteBaseline(
    connection: ServerConnection,
    project: ProjectConnection,
    record: SnapshotRecord,
  ) {
    const path = this.currentCachePath(connection, project, "baseline");
    const previous = await readLibraryBytes(this.home, path);
    if (previous)
      await atomicLibraryFile(
        this.home,
        this.currentCachePath(connection, project, "previous"),
        previous,
      );
    await atomicLibraryFile(
      this.home,
      path,
      Buffer.from(JSON.stringify(record)),
    );
  }
  private async pruneCurrentCache(
    connection: ServerConnection,
    project: ProjectConnection,
  ) {
    const live = new Set<string>();
    for (const slot of ["baseline", "previous", "candidate", "incoming"]) {
      const record = await readJson<SnapshotRecord>(
        this.currentCachePath(connection, project, slot),
      );
      if (record)
        Object.values(record.snapshot.files).forEach((digest) =>
          live.add(digest),
        );
    }
    const directory = join(
      this.root,
      "current-objects",
      this.cacheKey(connection, project),
    );
    const names = await readdir(directory).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    for (const digest of names)
      if (/^[a-f0-9]{64}$/.test(digest) && !live.has(digest))
        await rm(join(directory, digest), { force: true });
  }
  private objectPath(digest: string, namespace?: string) {
    if (!/^[a-f0-9]{64}$/.test(digest))
      throw new CoreError("INVALID_DATA", "Invalid object digest.");
    return namespace
      ? join(this.root, "current-objects", namespace, digest)
      : join(this.root, "objects", digest);
  }
  async sessionError(connection: SessionEndpoint, error: unknown) {
    if (
      !connection.id ||
      !connection.token ||
      !(error instanceof SyncError) ||
      error.status !== 401 ||
      error.code !== "UNAUTHORIZED"
    )
      return error;
    if (!connection.sessionExpired) {
      await this.update((config) => {
        const saved = config.connections.find(
          (item) => item.id === connection.id,
        );
        if (saved?.token === connection.token) saved.sessionExpired = true;
      });
    }
    return new ServerSessionError(
      connection.id,
      t("session.expired"),
      error.details,
    );
  }
  async checkAccountSession(id: string) {
    const connection = await this.connection(id);
    if (connection.signedOut) return false;
    try {
      const me = await this.request<{ serverId: string; user: { id: string } }>(
        connection,
        "/api/me",
      );
      if (
        me.serverId !== connection.serverId ||
        me.user.id !== connection.user.id
      )
        throw new CoreError("CONFLICT", t("account.identityMismatch"));
      if (connection.sessionExpired) {
        await this.update((config) => {
          const saved = config.connections.find((item) => item.id === id);
          if (saved?.token === connection.token) delete saved.sessionExpired;
        });
      }
      return true;
    } catch (error) {
      if (error instanceof ServerSessionError) return false;
      throw error;
    }
  }
  private async request<T>(
    connection: SessionEndpoint,
    path: string,
    method = "GET",
    data?: unknown,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(serverEndpoint(connection.url, path), {
        method,
        headers: {
          ...(connection.token
            ? { authorization: `Bearer ${connection.token}` }
            : {}),
          ...(data === undefined ? {} : { "content-type": "application/json" }),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
        signal: /^\/api\/projects\/[^/]+/.test(path)
          ? this.transferSignal(connection.url, path.split("/")[3])
          : AbortSignal.timeout(30_000),
      });
      const value = await serverJson(response);
      if (response.ok) return value as T;
      const retryAfter = Number(value.error?.details?.retryAfter ?? 1);
      if (
        response.status === 429 &&
        value.error?.code === "BUSY" &&
        attempt < 3
      ) {
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(5, Math.max(1, retryAfter)) *
              1000 *
              (0.8 + Math.random() * 0.4),
          ),
        );
        continue;
      }
      throw await this.sessionError(
        connection,
        new SyncError(
          response.status,
          value.error?.code ?? "SERVER_ERROR",
          value.error?.message ??
            t("server.status", { status: response.status }),
          value.error?.details,
        ),
      );
    }
  }
  async status() {
    const config = await this.configuration();
    return {
      ...config,
      connections: config.connections.map(
        ({ token: _token, ...connection }) => connection,
      ),
      running: !!this.running,
      downloads: [...this.downloads.values()]
        .filter((item) => !item.controller.signal.aborted)
        .map(({ connectionId, remoteProjectId, projectId, requestId }) => ({
          connectionId,
          remoteProjectId,
          projectId,
          requestId,
        })),
      federation: await this.accounts.status(),
      scheduler: {
        ...this.metrics,
        activeUntil: this.activeUntil,
        pushConnections: this.streams.size,
        pushReady: [...this.streams.values()].filter((stream) => stream.ready)
          .length,
      },
    };
  }
  async connect(input: {
    url: string;
    name?: string;
    account?: string;
    password?: string;
    registrationKey?: string;
    token?: string;
    register?: boolean;
    invite?: string;
    continue?: boolean;
    restoreBindings?: boolean;
    personalToken?: boolean;
  }) {
    const url = serverBaseUrl(input.url),
      config = await this.configuration();
    const info = await this.request<{
      protocol: string;
      serverId: string;
      name: string;
      capabilities?: string[];
    }>({ url, token: "" }, "/api/info");
    if (info.protocol !== syncProtocol)
      throw new CoreError("INVALID_DATA", t("server.incompatible"));
    identifier(info.serverId);
    if (
      info.capabilities !== undefined &&
      (!Array.isArray(info.capabilities) ||
        info.capabilities.length > 50 ||
        info.capabilities.some((item) => typeof item !== "string"))
    )
      throw new CoreError("INVALID_DATA", t("server.invalidCapabilities"));
    const result = input.token
      ? {
          ...(await this.request<{
            user: ServerConnection["user"];
            serverId: string;
          }>({ url, token: input.token }, "/api/me")),
          token: input.token,
        }
      : await this.request<{
          user: ServerConnection["user"];
          serverId: string;
          token: string;
        }>(
          { url, token: "" },
          input.continue && info.capabilities?.includes("account-continue-v1")
            ? "/api/auth/continue"
            : input.register
              ? "/api/auth/register"
              : "/api/auth/login",
          "POST",
          {
            name: input.account,
            password: input.password,
            registrationKey: input.registrationKey,
            invite: input.invite,
            personalToken: input.personalToken,
            device: `ShowAI · ${hostname().slice(0, 180)}`,
          },
        ).catch((error: unknown) => {
          if (
            error instanceof SyncError &&
            error.code === "REGISTRATION_KEY_REQUIRED"
          ) {
            const required = new CoreError(
              "CONFIRMATION_REQUIRED",
              error.message,
            );
            required.details = { field: "registrationKey" };
            throw required;
          }
          throw error;
        });
    if (result.serverId !== info.serverId)
      throw new CoreError("CONFLICT", t("server.identityChanged"));
    const existing = config.connections.find(
      (connection) =>
        connection.serverId === info.serverId &&
        connection.user.id === result.user.id,
    );
    const connection: ServerConnection = {
      id: existing?.id ?? crypto.randomUUID(),
      serverId: info.serverId,
      name: input.name?.trim() || info.name,
      url,
      user: result.user,
      token: result.token,
      capabilities: info.capabilities,
    };
    await this.update((next) => {
      next.deviceId = config.deviceId;
      const live = next.connections.find(
        (item) =>
          item.serverId === connection.serverId &&
          item.user.id === connection.user.id,
      );
      if (live) connection.id = live.id;
      next.connections = next.connections.filter(
        (item) =>
          item.id !== connection.id &&
          !(
            item.serverId === connection.serverId &&
            item.user.id === connection.user.id
          ),
      );
      next.connections.push(connection);
    });
    await this.accounts.signedIn(connection.serverId, connection.user.id);
    this.start();
    if (
      input.restoreBindings !== false &&
      info.capabilities?.includes(accountCapability)
    )
      await this.accounts.restore(connection.id);
    return {
      ...connection,
      token: undefined,
      issuedPersonalToken: input.personalToken ? result.token : undefined,
    };
  }
  async serverInfo(url: string) {
    return this.request<{ auth: string[]; name: string; registration: string }>(
      { url: serverBaseUrl(url), token: "" },
      "/api/info",
    );
  }
  async beginLogin(input: {
    url: string;
    provider: string;
    email?: string;
    registrationKey?: string;
    invite?: string;
    connectionId?: string;
  }) {
    const connection = input.connectionId
      ? await this.connection(input.connectionId)
      : { url: serverBaseUrl(input.url), token: "" };
    return {
      ...(await this.request<{
        id: string;
        pollSecret: string;
        url?: string;
        provider: string;
        expiresAt: number;
      }>(connection, "/api/auth/start", "POST", {
        provider: input.provider,
        email: input.email,
        registrationKey: input.registrationKey || undefined,
        invite: input.invite || undefined,
        device: `ShowAI · ${hostname().slice(0, 180)}`,
      })),
      serverUrl: connection.url,
    };
  }
  private readonly loginCompletions = new Map<string, string>();
  deliverLoginCompletion(flowId: string, code: string) {
    identifier(flowId);
    if (!/^[A-Za-z0-9-]{8,9}$/.test(code))
      throw new CoreError("INVALID_DATA", t("login.invalidCompletionLink"));
    if (this.loginCompletions.size >= 16) this.loginCompletions.clear();
    this.loginCompletions.set(flowId, code);
  }
  async finishLogin(input: {
    url: string;
    id: string;
    pollSecret: string;
    code?: string;
    completionCode?: string;
  }) {
    const completionCode =
      input.completionCode || this.loginCompletions.get(input.id);
    let result: { status: string; token?: string };
    try {
      result = await this.request<{ status: string; token?: string }>(
        { url: serverBaseUrl(input.url), token: "" },
        "/api/auth/finish",
        "POST",
        {
          id: input.id,
          pollSecret: input.pollSecret,
          code: input.code,
          completionCode,
        },
      );
    } catch (error) {
      const remaining = (
        error instanceof SyncError
          ? (error.details as { remainingAttempts?: unknown } | undefined)
          : undefined
      )?.remainingAttempts;
      if (
        error instanceof SyncError &&
        ["INVALID_COMPLETION_CODE", "INVALID_EMAIL_CODE"].includes(
          error.code,
        ) &&
        typeof remaining === "number" &&
        remaining > 0
      )
        return { status: "invalidCode" as const, remainingAttempts: remaining };
      throw error;
    } finally {
      if (completionCode) this.loginCompletions.delete(input.id);
    }
    if (result.status === "confirm") return { status: "confirm" };
    if (result.status !== "completed" || !result.token)
      return { status: "pending" };
    return {
      status: "completed",
      connection: await this.connect({ url: input.url, token: result.token }),
    };
  }
  async createPersonalToken(connectionId: string) {
    return this.request(
      await this.connection(connectionId),
      "/api/account/tokens",
      "POST",
      { device: "ShowAI personal token" },
    );
  }
  async setProjectVisibility(projectId: string, visible: boolean) {
    identifier(projectId);
    await this.update((config) => {
      const hidden = new Set(config.hiddenProjectIds ?? []);
      if (visible) hidden.delete(projectId);
      else hidden.add(projectId);
      config.hiddenProjectIds = [...hidden];
    });
    return this.status();
  }
  async setDefault(connectionId: string | null) {
    await this.update((config) => {
      if (
        connectionId &&
        !config.connections.some((connection) => connection.id === connectionId)
      )
        throw new CoreError("NOT_FOUND", t("connection.missing"));
      config.defaultConnectionId = connectionId;
      config.defaultSince = new Date().toISOString();
    });
    return this.status();
  }
  async disconnect(connectionId: string) {
    const removed = (await this.configuration()).connections.find(
      (connection) => connection.id === connectionId,
    );
    if (
      removed &&
      !(await this.configuration()).projects.some(
        (project) => project.connectionId === connectionId,
      )
    ) {
      await this.request(removed, "/api/auth/logout", "POST").catch(
        () => undefined,
      );
      await this.accounts.signOut(removed.serverId, removed.user.id);
    }
    await this.update((config) => {
      if (
        config.projects.some((project) => project.connectionId === connectionId)
      )
        throw new CoreError("CONFLICT", t("connection.unlinkProjectsFirst"));
      config.connections = config.connections.filter(
        (connection) => connection.id !== connectionId,
      );
      if (config.defaultConnectionId === connectionId)
        config.defaultConnectionId = null;
    });
    return this.status();
  }
  async signOut(connectionId: string) {
    if (this.running) await this.running;
    const connection = await this.connection(connectionId);
    if (!connection.signedOut)
      await this.request(connection, "/api/auth/logout", "POST");
    await this.accounts.signOut(connection.serverId, connection.user.id);
    await this.update((config) => {
      const saved = config.connections.find(
        (item) => item.id === connectionId,
      )!;
      saved.token = "";
      saved.signedOut = true;
      if (config.defaultConnectionId === connectionId)
        config.defaultConnectionId = null;
      for (const project of config.projects.filter(
        (item) => item.connectionId === connectionId,
      )) {
        project.status = "offline";
        delete project.error;
        delete project.errorKind;
        delete project.errorDetail;
      }
    });
    return this.status();
  }
  private async connection(id: string) {
    const connection = (await this.configuration()).connections.find(
      (item) => item.id === id,
    );
    if (!connection)
      throw new CoreError("NOT_FOUND", t("account.connectionMissing"));
    return connection;
  }
  async remoteProjects(connectionId: string) {
    await this.refreshCapabilities(connectionId);
    return this.request<SyncProject[]>(
      await this.connection(connectionId),
      "/api/projects",
    );
  }
  async dashboard(connectionId: string, projectId?: string) {
    const connection = await this.connection(connectionId),
      projects = await this.remoteProjects(connectionId);
    if (!projectId)
      return {
        projects,
        managed: projects.filter((project) => project.role === "admin"),
      };
    const selected = projects.find((project) => project.id === projectId);
    if (!selected) throw new CoreError("NOT_FOUND", t("project.notAccessible"));
    const members = await this.request(
      connection,
      `/api/projects/${identifier(projectId)}/members`,
    );
    const invites =
      selected.role === "admin"
        ? await this.request(
            connection,
            `/api/projects/${identifier(projectId)}/invites`,
          )
        : [];
    return { project: selected, members, invites };
  }
  async manage(
    connectionId: string,
    projectId: string,
    action: "invite" | "member" | "revokeInvite" | "project",
    input: Record<string, unknown>,
  ) {
    const endpoints = {
      invite: ["invites", "POST"],
      member: ["members", "PATCH"],
      revokeInvite: ["invites/revoke", "POST"],
      project: ["", "PATCH"],
    } as const;
    const [path, method] = endpoints[action];
    if (!path && action !== "project")
      throw new CoreError(
        "INVALID_DATA",
        "Unknown project management operation.",
      );
    return this.request(
      await this.connection(connectionId),
      `/api/projects/${identifier(projectId)}${path ? `/${path}` : ""}`,
      method,
      input,
    );
  }
  async sessions(connectionId: string) {
    await this.refreshCapabilities(connectionId);
    return this.request(await this.connection(connectionId), "/api/sessions");
  }
  private async refreshCapabilities(connectionId: string) {
    const connection = await this.connection(connectionId);
    const info = await this.request<{
      serverId: string;
      capabilities?: string[];
    }>(connection, "/api/info");
    if (
      info.serverId !== connection.serverId ||
      (info.capabilities !== undefined &&
        (!Array.isArray(info.capabilities) ||
          info.capabilities.length > 50 ||
          info.capabilities.some((item) => typeof item !== "string")))
    )
      throw new CoreError("INVALID_DATA", t("server.invalidIdentity"));
    if (
      JSON.stringify(connection.capabilities) !==
      JSON.stringify(info.capabilities)
    )
      await this.update((config) => {
        const saved = config.connections.find(
          (item) => item.id === connectionId,
        );
        if (saved) saved.capabilities = info.capabilities;
      });
  }
  async revokeToken(connectionId: string, digest: string) {
    return this.request(
      await this.connection(connectionId),
      "/api/sessions/revoke",
      "POST",
      { digest },
    );
  }
  async loginMethods(connectionId: string) {
    return this.request(
      await this.connection(connectionId),
      "/api/account/logins",
    );
  }
  async removeLoginMethod(
    connectionId: string,
    provider: string,
    subject: string,
  ) {
    return this.request(
      await this.connection(connectionId),
      "/api/account/logins",
      "DELETE",
      { provider, subject },
    );
  }
  async revokeAllTokens(connectionId: string) {
    const connection = await this.connection(connectionId);
    const peers = await this.accounts
      .profile(connectionId)
      .then((profile) =>
        profile.peers
          .filter((binding) => binding.state === "active")
          .map((binding) => binding.descriptor.identity),
      )
      .catch(() => []);
    await this.request(connection, "/api/sessions/revoke-all", "POST");
    await this.accounts.signOut(connection.serverId, connection.user.id);
    const connections = (await this.configuration()).connections,
      unreachable: string[] = [];
    for (const peer of peers) {
      await this.accounts.signOut(peer.serverId, peer.user.id);
      const local = connections.find(
        (item) =>
          item.serverId === peer.serverId && item.user.id === peer.user.id,
      );
      const revoked =
        local &&
        (await this.request(local, "/api/sessions/revoke-all", "POST").then(
          () => true,
          () => false,
        ));
      if (!revoked) unreachable.push(peer.url);
    }
    return { ok: true, unreachable };
  }
  async changePassword(
    connectionId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const connection = await this.connection(connectionId);
    const result = await this.request<{
      token: string;
      serverId: string;
      user: ServerConnection["user"];
    }>(connection, "/api/auth/password", "POST", {
      currentPassword,
      newPassword,
    });
    if (
      result.serverId !== connection.serverId ||
      result.user.id !== connection.user.id
    )
      throw new CoreError("INVALID_DATA", t("password.identityMismatch"));
    await this.update((config) => {
      const saved = config.connections.find((item) => item.id === connectionId);
      if (!saved)
        throw new CoreError("NOT_FOUND", t("account.connectionMissing"));
      saved.token = result.token;
    });
    return { ok: true };
  }
  async previewInvite(link: string, connectionId?: string) {
    const url = new URL(link),
      parameters = new URLSearchParams(url.hash.slice(1)),
      invite = parameters.get("invite");
    if (!invite || !/^[a-f0-9]{64}$/.test(invite))
      throw new CoreError("INVALID_DATA", t("invite.invalid"));
    const connection = connectionId
      ? await this.connection(connectionId)
      : (await this.configuration()).connections.find(
          (item) => item.serverId === parameters.get("server"),
        );
    const base = connection?.url ?? invitationBaseUrl(link);
    const result = {
      url: base,
      invite,
      ...(await this.request<{
        project_id: string;
        role: ProjectRole;
        name: string;
        serverId: string;
        serverName: string;
      }>(
        { url: base, token: connection?.token ?? "" },
        "/api/invites/preview",
        "POST",
        { invite },
      )),
    };
    if (
      (connection && result.serverId !== connection.serverId) ||
      (parameters.has("server") && parameters.get("server") !== result.serverId)
    )
      throw new CoreError("INVALID_DATA", t("invite.chooseAccount"));
    return result;
  }
  async join(connectionId: string, link: string, download = true) {
    const invitation = await this.previewInvite(link, connectionId),
      connection = await this.connection(connectionId);
    if (invitation.serverId !== connection.serverId)
      throw new CoreError("INVALID_DATA", t("invite.chooseAccount"));
    const project = await this.request<SyncProject>(
      connection,
      "/api/invites/accept",
      "POST",
      { invite: invitation.invite },
    );
    if (download) await this.subscribe(connectionId, project.id);
    return { ...(await this.status()), joinedProjectId: project.id };
  }
  async attach(
    connectionId: string,
    projectId: string,
    retryEmptyProject = false,
  ) {
    assertId(projectId);
    const metadata = await new FileStore(this.home).readProject(projectId);
    const config = await this.configuration();
    if (config.projects.some((item) => item.projectId === projectId))
      throw new CoreError("CONFLICT", t("project.alreadyConnected"));
    const connection = await this.connection(connectionId);
    const remote = await this.request<SyncProject>(
      connection,
      "/api/projects",
      "POST",
      { id: projectId, name: metadata.name },
    ).catch(async (error) => {
      if (
        !retryEmptyProject ||
        !(error instanceof SyncError) ||
        error.status !== 409
      )
        throw error;
      return this.request<SyncProject>(
        connection,
        `/api/projects/${projectId}`,
      );
    });
    if (remote.head) throw new CoreError("CONFLICT", t("project.remoteExists"));
    await this.update((next) => {
      next.projects.push({
        projectId,
        remoteProjectId: remote.id,
        connectionId,
        role: remote.role,
        remoteHead: null,
        localRevision: null,
        status: "pending",
      });
    });
    this.start();
    await this.run(projectId);
    return this.status();
  }
  async subscribe(
    connectionId: string,
    remoteProjectId: string,
    requestId?: string,
  ) {
    identifier(remoteProjectId);
    if (requestId) {
      identifier(requestId);
      const cancelled = this.cancelledDownloads.get(requestId);
      if (cancelled) {
        this.cancelledDownloads.delete(requestId);
        if (Date.now() - cancelled < 60_000) return this.status();
      }
    }
    const connection = await this.connection(connectionId);
    const key = this.downloadKey(connection.url, remoteProjectId);
    const previous = this.downloads.get(key);
    if (previous) {
      await previous.completion;
      return this.status();
    }
    const attempt: {
      connectionId: string;
      remoteProjectId: string;
      projectId?: string;
      controller: AbortController;
      completion?: Promise<unknown>;
      requestId?: string;
    } = {
      connectionId,
      remoteProjectId,
      requestId,
      controller: new AbortController(),
    };
    this.downloads.set(key, attempt);
    let saved: ProjectConnection | undefined;
    const completion = (async () => {
      try {
        saved = (await this.configuration()).projects.find(
          (item) =>
            item.connectionId === connectionId &&
            item.remoteProjectId === remoteProjectId,
        );
        attempt.projectId = saved?.projectId;
        await this.subscribeProject(
          connectionId,
          remoteProjectId,
          (projectId) => {
            attempt.projectId = projectId;
          },
        );
        attempt.controller.signal.throwIfAborted();
      } catch (error) {
        if (!attempt.controller.signal.aborted) throw error;
        if (attempt.projectId) {
          const local = (
            await new FileStore(this.home).listProjects({
              includeArchived: true,
            })
          ).some((item) => item.id === attempt.projectId);
          const pending = await readJson(this.pendingPath(attempt.projectId));
          await this.update((config) => {
            if (!saved && !local && !pending)
              config.projects = config.projects.filter(
                (item) => item.projectId !== attempt.projectId,
              );
            else {
              const binding = config.projects.find(
                (item) => item.projectId === attempt.projectId,
              );
              if (binding) binding.paused = true;
            }
          });
        }
      } finally {
        if (this.downloads.get(key) === attempt) this.downloads.delete(key);
      }
    })();
    attempt.completion = completion;
    await completion;
    return this.status();
  }
  async cancelDownload(
    connectionId: string,
    remoteProjectId: string,
    requestId?: string,
  ) {
    identifier(remoteProjectId);
    const connection = await this.connection(connectionId);
    const attempt = this.downloads.get(
      this.downloadKey(connection.url, remoteProjectId),
    );
    if (attempt && (!requestId || attempt.requestId === requestId)) {
      attempt.controller.abort();
      await attempt.completion;
    } else if (requestId) {
      identifier(requestId);
      this.cancelledDownloads.set(requestId, Date.now());
      while (this.cancelledDownloads.size > 100)
        this.cancelledDownloads.delete(
          this.cancelledDownloads.keys().next().value!,
        );
    }
    return this.status();
  }
  private async subscribeProject(
    connectionId: string,
    remoteProjectId: string,
    selected: (projectId: string) => void,
  ) {
    const connection = await this.connection(connectionId),
      config = await this.configuration();
    const existing = config.projects.find(
      (project) =>
        project.connectionId === connectionId &&
        project.remoteProjectId === remoteProjectId,
    );
    if (existing) {
      selected(existing.projectId);
      if (existing.paused)
        await this.state(existing.projectId, { paused: false });
      await this.run(existing.projectId);
      return this.status();
    }
    const remote = await this.request<SyncProject>(
      connection,
      `/api/projects/${remoteProjectId}`,
    );
    const current = await new FileStore(this.home).listProjects({
      includeArchived: true,
    });
    const sameServer = config.projects.find(
      (project) =>
        project.remoteProjectId === remoteProjectId &&
        config.connections.find((item) => item.id === project.connectionId)
          ?.serverId === connection.serverId,
    );
    if (sameServer) {
      selected(sameServer.projectId);
      if (sameServer.paused)
        await this.state(sameServer.projectId, { paused: false });
      await this.changeAccount(sameServer.projectId, connectionId);
      return this.status();
    }
    const projectId =
      config.projects.some(
        (project) => project.projectId === remoteProjectId,
      ) ||
      current.some(
        (project) =>
          portablePathKey(project.id) === portablePathKey(remoteProjectId),
      )
        ? crypto.randomUUID()
        : remoteProjectId;
    selected(projectId);
    this.downloads
      .get(this.downloadKey(connection.url, remoteProjectId))
      ?.controller.signal.throwIfAborted();
    await this.update((next) => {
      next.projects.push({
        projectId,
        remoteProjectId,
        connectionId,
        role: remote.role,
        remoteHead: null,
        localRevision: null,
        status: "pending",
      });
    });
    this.start();
    await this.run(projectId);
    return this.status();
  }
  async pausePlan(projectId: string) {
    assertId(projectId);
    const project = (await this.configuration()).projects.find(
      (item) => item.projectId === projectId,
    );
    if (!project) throw new CoreError("NOT_FOUND", t("project.syncMissing"));
    const library = new GitLibrary(this.home);
    const head = await library.head();
    const operations = new LibraryOperations(this.home, projectId);
    const current = head
      ? await operations.projectFiles(projectId, head)
      : new Map<string, Buffer>();
    const connection = await this.connection(project.connectionId);
    const record = project.remoteHead
      ? await this.cachedRecord(connection, project, project.remoteHead)
      : undefined;
    let baseline = new Map<string, Buffer>();
    if (record) {
      const ids = [...new Set(Object.values(record.snapshot.files))];
      const objects = new Map(
        await Promise.all(
          ids.map(
            async (id) =>
              [
                id,
                await readLibraryBytes(
                  this.home,
                  this.objectPath(id, this.cacheKey(connection, project)),
                ),
              ] as const,
          ),
        ),
      );
      if ([...objects.values()].some((value) => value === null))
        return { pending: true };
      baseline = remapProjectFiles(
        await decodeSnapshot(
          record,
          async (id) => objects.get(id)!,
          project.remoteProjectId,
        ),
        project.remoteProjectId,
        projectId,
      );
    } else if (project.remoteHead) return { pending: true };
    return {
      pending:
        !!project.pendingCreation ||
        !sameFiles(current, baseline) ||
        !!(await readJson(this.pendingPath(projectId))),
    };
  }
  async setEnabled(projectId: string, enabled: boolean) {
    assertId(projectId);
    await this.update((config) => {
      const project = config.projects.find(
        (item) => item.projectId === projectId,
      );
      if (!project) throw new CoreError("NOT_FOUND", t("project.syncMissing"));
      project.paused = !enabled;
    });
    if (enabled) {
      this.start();
      await this.run(projectId);
    } else
      await withLibraryLock(
        this.home,
        async () => {},
        this.projectLease(projectId),
      );
    return this.status();
  }
  async detach(projectId: string) {
    if (this.running) await this.running;
    if (await readJson(this.pendingPath(projectId)))
      throw new CoreError("CONFLICT", t("project.pendingDraft"));
    await this.update((config) => {
      config.projects = config.projects.filter(
        (project) => project.projectId !== projectId,
      );
    });
    return this.status();
  }
  async changeAccount(projectId: string, connectionId: string) {
    if (this.running) await this.running;
    const config = await this.configuration(),
      project = config.projects.find((item) => item.projectId === projectId);
    if (!project) throw new CoreError("NOT_FOUND", t("project.syncMissing"));
    const previous = await this.connection(project.connectionId),
      connection = await this.connection(connectionId);
    if (previous.serverId !== connection.serverId)
      throw new CoreError("INVALID_DATA", t("project.switchSameServer"));
    const remote = await this.request<SyncProject>(
      connection,
      `/api/projects/${project.remoteProjectId}`,
    );
    await this.state(projectId, {
      connectionId,
      role: remote.role,
      status: "pending",
      error: undefined,
    });
    await this.run(projectId);
    return this.status();
  }
  private async state(projectId: string, patch: Partial<ProjectConnection>) {
    await this.update((config) => {
      const project = config.projects.find(
        (item) => item.projectId === projectId,
      );
      if (!project) return;
      if ("error" in patch && patch.error === undefined) {
        delete project.errorKind;
        delete project.errorDetail;
      }
      Object.assign(project, patch);
    });
  }
  private async cacheRecord(
    connection: ServerConnection,
    project: ProjectConnection,
    record: SnapshotRecord,
    slot = "incoming",
  ) {
    validateSnapshot(record.snapshot, project.remoteProjectId);
    if (!(await validSnapshotRecord(record)))
      throw new CoreError("INVALID_DATA", t("snapshot.mismatch"));
    await atomicLibraryFile(
      this.home,
      this.currentCachePath(connection, project, slot),
      Buffer.from(JSON.stringify(record)),
    );
  }
  private async record(
    connection: ServerConnection,
    project: ProjectConnection,
    revision: string,
  ) {
    const cached = await this.cachedRecord(connection, project, revision);
    if (cached) return cached;
    const record = await this.request<SnapshotRecord>(
      connection,
      `/api/projects/${project.remoteProjectId}/snapshot?revision=${revision}`,
    );
    if (record.revision !== revision)
      throw new CoreError("INVALID_DATA", t("snapshot.wrongRevision"));
    await this.cacheRecord(connection, project, record);
    return record;
  }
  private async cachedRecord(
    connection: ServerConnection,
    project: ProjectConnection,
    revision: string,
  ) {
    for (const path of [
      ...["baseline", "previous", "candidate", "incoming"].map((slot) =>
        this.currentCachePath(connection, project, slot),
      ),
      this.snapshotPath(connection, project, revision),
    ]) {
      const cached = await readJson<SnapshotRecord>(path);
      if (!cached || cached.revision !== revision) continue;
      validateSnapshot(cached.snapshot, project.remoteProjectId);
      if (await validSnapshotRecord(cached)) return cached;
    }
    return undefined;
  }
  private decoded = new Map<
    string,
    { revision: string; files: Map<string, Buffer> }
  >();
  private async files(
    connection: ServerConnection,
    project: ProjectConnection,
    record: SnapshotRecord,
  ) {
    const memoKey = `${this.cacheKey(connection, project)}:${project.projectId}`;
    const memo = this.decoded.get(memoKey);
    if (memo?.revision === record.revision) return memo.files;
    const files = await decodeSnapshot(
      record,
      (digest) => this.readObject(connection, project, digest),
      project.remoteProjectId,
    );
    const decoded = remapProjectFiles(
      files,
      project.remoteProjectId,
      project.projectId,
    );
    let size = 0;
    for (const bytes of decoded.values()) size += bytes.length;
    if (size <= 64 * 1024 * 1024)
      this.decoded.set(memoKey, { revision: record.revision, files: decoded });
    else this.decoded.delete(memoKey);
    return decoded;
  }
  private async readObject(
    connection: ServerConnection,
    project: ProjectConnection,
    digest: string,
  ): Promise<Buffer> {
    const path = this.objectPath(digest, this.cacheKey(connection, project));
    const cached = await readFile(path).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      },
    );
    const legacy = cached
      ? null
      : await readLibraryBytes(
          this.home,
          join(
            this.root,
            "objects",
            this.cacheKey(connection, project),
            digest,
          ),
        );
    if (legacy) {
      if (hash(legacy) !== digest)
        throw new CoreError("INVALID_DATA", t("cache.baselineCorrupt"));
      await atomicLibraryFile(this.home, path, legacy);
      return legacy;
    }
    if (cached) return cached;
    const response = await fetch(
      `${connection.url}/api/projects/${project.remoteProjectId}/objects/${digest}`,
      {
        headers: { authorization: `Bearer ${connection.token}` },
        signal: this.transferSignal(connection.url, project.remoteProjectId),
      },
    );
    if (!response.ok) {
      const error = await response.json();
      throw new SyncError(
        response.status,
        error.error?.code ?? "MISSING_OBJECT",
        error.error?.message ?? t("download.failed"),
      );
    }
    await cacheDownload(this.home, path, response, digest);
    return readFile(path);
  }
  private async refreshBundles(
    library: GitLibrary,
    projectId: string,
    publish: boolean,
  ) {
    const head = await library.head();
    if (
      !head ||
      !(
        await library.treeEntries(
          { paths: [`projects/${projectId}/project.json`] },
          head,
        )
      ).length
    )
      return;
    await refreshProjectBundles(new FileStore(this.home), projectId, {
      publish,
    });
  }
  private async receiveBundles(
    connection: ServerConnection,
    project: ProjectConnection,
    record: SnapshotRecord,
  ) {
    for (const digest of snapshotBundles(record)) {
      if (await hasBundle(this.home, digest)) continue;
      const bytes = await this.readObject(connection, project, digest);
      if (bundleHash(bytes) !== digest)
        throw new CoreError("INVALID_DATA", t("cache.baselineCorrupt"));
      await storeBundle(this.home, bytes);
    }
  }
  private async upload(
    connection: ServerConnection,
    project: ProjectConnection,
    captured: CapturedSnapshot,
    expected: string | null,
    publish = true,
  ) {
    await this.checkTransfer(connection, project);
    if (publish)
      await withLibraryLock(this.home, async () => {
        const paths = new Set(
          Object.keys(captured.snapshot.files).map((path) =>
            path.replace(
              `projects/${project.remoteProjectId}/`,
              `projects/${project.projectId}/`,
            ),
          ),
        );
        const unresolved = (
          await new WorkspaceProtection(new GitLibrary(this.home)).list()
        ).find(
          (item) =>
            item.state === "unresolved" &&
            (paths.has(item.path) ||
              item.path.startsWith(`projects/${project.projectId}/`)),
        );
        if (unresolved)
          throw new CoreError("CONFLICT", t("save.failedResolve"), {
            conflictId: unresolved.id,
          });
      });
    const receiptPath = join(
      this.root,
      "upload-receipts",
      `${project.projectId}.json`,
    );
    const previousReceipt = await readJson<{
      revision: string;
      revisions?: string[];
    }>(receiptPath);
    await atomicLibraryFile(
      this.home,
      receiptPath,
      Buffer.from(
        JSON.stringify({
          revision: captured.revision,
          revisions: [
            ...new Set([
              captured.revision,
              ...(previousReceipt?.revisions ??
                (previousReceipt ? [previousReceipt.revision] : [])),
            ]),
          ].slice(0, 2),
        }),
      ),
    );
    for (const [digest, bytes] of captured.objects)
      await retainCachedObject(
        this.home,
        this.objectPath(digest, this.cacheKey(connection, project)),
        bytes,
        digest,
        true,
      );
    const ids = [...captured.objects.keys()];
    const baseline = expected
      ? await this.record(connection, project, expected)
      : undefined;
    const known = new Set(Object.values(baseline?.snapshot.files ?? {}));
    const changed = ids.filter((digest) => !known.has(digest));
    const deltaBase =
      baseline?.snapshot.format === syncProtocol &&
      captured.snapshot.format === syncProtocol &&
      connection.capabilities?.includes(snapshotDeltaCapability)
        ? baseline.snapshot
        : undefined;
    const body = (full: boolean, objects?: Record<string, string>) => ({
      ...(!full && deltaBase
        ? {
            revision: captured.revision,
            delta: snapshotDelta(deltaBase, captured.snapshot),
          }
        : { snapshot: captured.snapshot }),
      expected,
      publish,
      ...(objects ? { objects } : {}),
    });
    const post = async (objects?: Record<string, string>) => {
      const publishWith = async (full: boolean) => {
        await this.checkTransfer(connection, project);
        return this.request<{
          revision: string;
          head: string;
          published: boolean;
        }>(
          connection,
          `/api/projects/${project.remoteProjectId}/snapshot`,
          "POST",
          body(full, objects),
        );
      };
      try {
        return await publishWith(false);
      } catch (error) {
        if (
          deltaBase &&
          error instanceof SyncError &&
          [
            "DELTA_MISMATCH",
            "DELTA_BASE_UNAVAILABLE",
            "INVALID_DELTA",
          ].includes(error.code)
        )
          return publishWith(true);
        throw error;
      }
    };
    if (connection.capabilities?.includes(inlineRevisionCapability)) {
      const total = changed.reduce(
        (sum, digest) => sum + captured.objects.get(digest)!.length,
        0,
      );
      if (
        changed.length <= 64 &&
        total <= 192 * 1024 &&
        changed.every(
          (digest) => captured.objects.get(digest)!.length <= 64 * 1024,
        )
      ) {
        const objects = Object.fromEntries(
          changed.map((digest) => [
            digest,
            captured.objects.get(digest)!.toString("base64"),
          ]),
        );
        if (
          Buffer.byteLength(JSON.stringify(body(false, objects))) <=
          512 * 1024
        ) {
          await this.cacheRecord(connection, project, captured, "candidate");
          return post(objects);
        }
      }
    }
    const send = async (digests: string[]) => {
      for (let offset = 0; offset < digests.length; offset += 500) {
        const { missing } = await this.request<{ missing: string[] }>(
          connection,
          `/api/projects/${project.remoteProjectId}/objects/check`,
          "POST",
          { digests: digests.slice(offset, offset + 500) },
        );
        let next = 0;
        const send = async () => {
          while (next < missing.length) {
            const digest = missing[next++];
            if (!captured.objects.has(digest))
              throw new CoreError("INVALID_DATA", t("upload.foreignObject"));
            const bytes = captured.objects.get(digest)!;
            if (
              connection.capabilities?.includes("resumable-objects-v1") &&
              bytes.length >= 5 * 1024 * 1024
            ) {
              await resumableUpload(
                `${connection.url}/api/projects/${project.remoteProjectId}/objects`,
                connection.token,
                digest,
                bytes,
              );
              await atomicLibraryFile(
                this.home,
                this.objectPath(digest, this.cacheKey(connection, project)),
                bytes,
              );
              continue;
            }
            await retryUpload(async () => {
              const response = await fetch(
                `${connection.url}/api/projects/${project.remoteProjectId}/objects/${digest}`,
                {
                  method: "PUT",
                  body: (() => {
                    let offset = 0;
                    return new ReadableStream<Uint8Array>({
                      pull(controller) {
                        if (offset === bytes.length) {
                          controller.close();
                          return;
                        }
                        const count = Math.min(
                          64 * 1024,
                          bytes.length - offset,
                        );
                        controller.enqueue(
                          new Uint8Array(
                            bytes.buffer,
                            bytes.byteOffset + offset,
                            count,
                          ),
                        );
                        offset += count;
                      },
                    });
                  })(),
                  duplex: "half",
                  headers: {
                    authorization: `Bearer ${connection.token}`,
                    "content-length": String(bytes.length),
                  },
                  signal: AbortSignal.timeout(60_000),
                } as RequestInit,
              );
              if ([502, 503, 504].includes(response.status)) {
                await response.body?.cancel();
                throw new SyncError(
                  response.status,
                  "UPLOAD_UNAVAILABLE",
                  t("upload.unavailable"),
                );
              }
              if (!response.ok) {
                const value = await response.json();
                throw new SyncError(
                  response.status,
                  value.error?.code ?? "UPLOAD_FAILED",
                  value.error?.message ?? t("upload.resourceFailed"),
                );
              }
            });
            await atomicLibraryFile(
              this.home,
              this.objectPath(digest, this.cacheKey(connection, project)),
              bytes,
            );
          }
        };
        const completed = await Promise.allSettled(
          Array.from(
            {
              length: Math.min(
                this.options.uploadConcurrency ?? 2,
                missing.length,
              ),
            },
            send,
          ),
        );
        const failure = completed.find((item) => item.status === "rejected");
        if (failure?.status === "rejected") throw failure.reason;
      }
    };
    await send(changed);
    await this.cacheRecord(connection, project, captured, "candidate");
    const publishCaptured = () => post();
    try {
      return await publishCaptured();
    } catch (error) {
      if (!(error instanceof SyncError && error.code === "MISSING_OBJECT"))
        throw error;
      await send(ids);
      return publishCaptured();
    }
  }
  private conflictPath(projectId: string) {
    return join(this.root, "conflicts", `${assertId(projectId)}.json`);
  }
  private pendingPath(projectId: string) {
    return join(this.root, "pending-imports", `${assertId(projectId)}.json`);
  }
  private async pendingFiles(pending: PendingImport) {
    const files = new Map<string, Buffer>();
    for (const [path, digest] of Object.entries(pending.files)) {
      const bytes = await readFile(this.objectPath(digest));
      if (hash(bytes) !== digest)
        throw new CoreError("INVALID_DATA", t("draft.corrupt"));
      files.set(path, bytes);
    }
    return files;
  }
  private async legacyImportApplied(
    project: ProjectConnection,
    pending: PendingImport,
  ) {
    if (pending.appliedHead) return true;
    const directory = join(this.home, "local", "receipts");
    const names = await readdir(directory).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    for (const name of names) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const entry = await readJson<HistoryEntry>(join(directory, name));
      const origin = entry?.syncOrigin;
      if (
        entry &&
        entry.channel === "system" &&
        origin?.serverId === pending.serverId &&
        (origin.projectId === project.projectId ||
          origin.projectId === project.remoteProjectId) &&
        origin.revision === pending.remoteHead &&
        (entry.parents[0] ?? null) === pending.originalHead
      )
        return true;
    }
    return false;
  }
  async conflict(projectId: string) {
    return (await readJson<SyncConflict>(this.conflictPath(projectId))) ?? null;
  }
  async retainedConflicts(projectId: string): Promise<RetainedConflict[]> {
    assertId(projectId);
    const library = new GitLibrary(this.home),
      head = await library.head();
    if (!head) return [];
    const paths = (
      await library.treeEntries(
        { prefixes: [`projects/${projectId}/conflicts/`] },
        head,
      )
    )
      .map((entry) => entry.path)
      .filter((path) => path.endsWith("/record.json"));
    return [...(await library.readFiles(paths, head))].map(
      ([, bytes]) => JSON.parse(bytes.toString()) as RetainedConflict,
    );
  }
  async resolveConflict(
    projectId: string,
    choices: Record<string, "local" | "remote">,
  ) {
    const conflict = await this.conflict(projectId);
    if (!conflict) throw new CoreError("NOT_FOUND", t("conflict.none"));
    if (
      conflict.files.some(
        (file) =>
          choices[file.path] !== "local" && choices[file.path] !== "remote",
      )
    )
      throw new CoreError("INVALID_DATA", t("conflict.chooseAll"));
    await atomicLibraryFile(
      this.home,
      join(this.root, "conflicts", `${projectId}.choices.json`),
      Buffer.from(
        JSON.stringify({
          remoteHead: conflict.remoteHead,
          localHead: conflict.localHead,
          choices,
        }),
      ),
    );
    await this.state(projectId, { status: "pending" });
    await this.run(projectId);
    return this.status();
  }
  private async synchronize(
    project: ProjectConnection,
    connection: ServerConnection,
    suppliedRemote?: SyncProject,
  ) {
    return withLibraryLock(
      this.home,
      async () => {
        const config = await this.configuration();
        const latest = config.projects.find(
          (item) => item.projectId === project.projectId,
        );
        if (!latest || latest.paused) return;
        const currentConnection = config.connections.find(
          (item) => item.id === latest.connectionId,
        );
        if (!currentConnection)
          throw new CoreError("NOT_FOUND", t("project.accountMissing"));
        const unchanged =
          JSON.stringify(latest) === JSON.stringify(project) &&
          JSON.stringify(currentConnection) === JSON.stringify(connection);
        return this.synchronizeUnlocked(
          latest,
          currentConnection,
          unchanged ? suppliedRemote : undefined,
          config.deviceId,
        );
      },
      this.projectLease(project.projectId),
    );
  }
  private async synchronizeUnlocked(
    project: ProjectConnection,
    connection: ServerConnection,
    suppliedRemote?: SyncProject,
    suppliedDeviceId?: string,
  ) {
    const phaseStarted = Date.now();
    this.trace("synchronize-start");
    const deviceId = suppliedDeviceId ?? (await this.configuration()).deviceId;
    if (project.pendingCreation) {
      const metadata = await new FileStore(this.home).readProject(
        project.projectId,
      );
      const created = await this.request<SyncProject>(
        connection,
        "/api/projects",
        "POST",
        { id: project.remoteProjectId, name: metadata.name },
      );
      if (created.head && !project.remoteHead)
        throw new CoreError("CONFLICT", t("project.defaultServerExists"));
      await this.state(project.projectId, {
        pendingCreation: false,
        role: created.role,
      });
    }
    const pushed = this.pushed.get(connection.id);
    const hint =
      suppliedRemote && pushed?.get(project.remoteProjectId) === suppliedRemote;
    const announced =
      hint && suppliedRemote.head
        ? this.announced.get(
            this.announcedKey(
              connection,
              project.remoteProjectId,
              suppliedRemote.head,
            ),
          )
        : undefined;
    const verifyHint =
      hint &&
      (project.status === "pending" ||
        (suppliedRemote.head !== project.remoteHead &&
          announced?.previous !== project.remoteHead));
    const remote =
      suppliedRemote && !verifyHint
        ? suppliedRemote
        : await this.request<SyncProject>(
            connection,
            `/api/projects/${project.remoteProjectId}`,
          );
    if (verifyHint && pushed?.get(project.remoteProjectId) === suppliedRemote)
      pushed.set(project.remoteProjectId, remote);
    if (project.role !== remote.role)
      await this.state(project.projectId, { role: remote.role });
    project.role = remote.role;
    const library = new GitLibrary(this.home);
    await library.recover();
    if (project.role !== "viewer")
      await this.refreshBundles(library, project.projectId, true);
    const projectPath = `projects/${project.projectId}/project.json`;
    const importPath = `projects/${project.projectId}/.sync/current-import.json`;
    const { localHead, localEntry, localExists, actual, checkpoint } =
      await library.readSnapshot(async (localHead) => {
        const entries = await library.treeEntries(
          { paths: [projectPath, importPath] },
          localHead ?? undefined,
        );
        const localExists = entries.some((entry) => entry.path === projectPath);
        const checkpoint: AppliedImport | undefined = entries.some(
          (entry) => entry.path === importPath,
        )
          ? JSON.parse(
              (await library.readFile(importPath, localHead!)).toString(),
            )
          : undefined;
        const actual =
          localExists && localHead
            ? await new LibraryOperations(
                this.home,
                project.projectId,
              ).projectFiles(project.projectId, localHead)
            : new Map<string, Buffer>();
        const localEntry = localHead ? await library.entryAt(localHead) : null;
        return { localHead, localEntry, localExists, actual, checkpoint };
      });
    const retained: RetainedPageCopy[] = [];
    const retain = (...args: Parameters<typeof retainSyncConflicts>) => {
      const result = retainSyncConflicts(...args);
      retained.push(...result.pageCopies);
      return result.files;
    };
    let localFiles = actual;
    this.trace("local-files-read", phaseStarted);
    const unfinishedSave = (await new WorkspaceProtection(library).list()).find(
      (item) =>
        item.state === "unresolved" &&
        (localFiles.has(item.path) ||
          item.path.startsWith(`projects/${project.projectId}/`)),
    );
    if (unfinishedSave)
      throw new CoreError("CONFLICT", t("save.failedExternal"), {
        conflictId: unfinishedSave.id,
      });
    if (!connection.capabilities?.includes("current-state-v1")) {
      await this.refreshCapabilities(connection.id);
      const refreshed = await this.connection(connection.id);
      if (!refreshed.capabilities?.includes("current-state-v1"))
        throw new CoreError("INVALID_DATA", t("server.upgradeRequired"));
      connection.capabilities = refreshed.capabilities;
    }
    const pending = await readJson<PendingImport>(
      this.pendingPath(project.projectId),
    );
    if (pending && pending.serverId !== connection.serverId)
      throw new CoreError("CONFLICT", t("draft.otherServer"));
    const applied =
      checkpoint?.serverId === connection.serverId &&
      checkpoint.remote.snapshot.projectId === project.remoteProjectId
        ? checkpoint
        : undefined;
    const importBase =
      applied?.previousRemoteHead === project.remoteHead
        ? applied.remote
        : undefined;
    const draftHash = pending && hash(JSON.stringify(pending));
    const recoverDraft = pending && draftHash !== applied?.recoveredDraft;
    let baseRecord = importBase;
    let baseline: Map<string, Buffer> | undefined;
    if (pending && recoverDraft) {
      const availableRecord = (revision: string) =>
        remote.head === revision
          ? this.record(connection, project, revision)
          : this.cachedRecord(connection, project, revision);
      const previous = project.remoteHead
        ? await availableRecord(project.remoteHead)
        : undefined;
      const saved = await this.pendingFiles(pending);
      if (localHead === pending.originalHead) {
        localFiles = saved;
      } else if (
        !sameFiles(actual, saved) &&
        !(await this.legacyImportApplied(project, pending))
      ) {
        const anchor = previous
          ? await this.files(connection, project, previous)
          : new Map<string, Buffer>();
        const blend = mergeProjectFiles(anchor, saved, actual);
        localFiles = blend.conflicts.length
          ? retain({
              projectId: project.projectId,
              files: blend.files,
              conflicts: blend.conflicts,
              localFiles: saved,
              remoteFiles: actual,
              remote: {
                account: connection.user.name,
                deviceId,
                revision: localHead,
              },
              local: {
                account: "保留的同步草稿", // i18n-exempt: source label written into retained conflict pages
                deviceId: "unknown",
                revision: pending.remoteHead,
              },
            }, "remote")
          : blend.files;
      }
      baseRecord = pending.remoteHead
        ? await availableRecord(pending.remoteHead)
        : undefined;
      if (!baseRecord && !pending.needsPublish) baseline = saved;
      else if (!baseRecord) {
        baseRecord = previous;
        if (!previous) baseline = new Map();
      }
    }
    if (!baseRecord && !baseline && project.remoteHead)
      baseRecord = await this.record(connection, project, project.remoteHead);
    baseline ??= baseRecord
      ? await this.files(connection, project, baseRecord)
      : new Map<string, Buffer>();
    const uploadReceipt = await readJson<{
      revision: string;
      revisions?: string[];
    }>(join(this.root, "upload-receipts", `${project.projectId}.json`));
    let remoteFiles = baseline;
    let remoteRecord: SnapshotRecord | undefined;
    if (remote.head) {
      remoteRecord =
        baseRecord?.revision === remote.head
          ? baseRecord
          : await this.record(connection, project, remote.head);
      remoteFiles =
        remote.head === baseRecord?.revision
          ? baseline
          : await this.files(connection, project, remoteRecord);
      if (
        (
          uploadReceipt?.revisions ??
          (uploadReceipt ? [uploadReceipt.revision] : [])
        ).includes(remote.head)
      )
        baseline = remoteFiles;
      if (remote.head !== baseRecord?.revision) {
        const merge = !localExists
          ? { files: remoteFiles, conflicts: [] as FileConflict[] }
          : mergeProjectFiles(baseline, localFiles, remoteFiles);
        localFiles = merge.conflicts.length
          ? retain({
              projectId: project.projectId,
              files: merge.files,
              conflicts: merge.conflicts,
              localFiles,
              remoteFiles,
              local: {
                account: connection.user.name,
                deviceId,
                revision: localHead,
              },
              remote: {
                account: remoteRecord.source?.user.name ?? "未知账号", // i18n-exempt: source label written into retained conflict pages
                deviceId: remoteRecord.snapshot.change.deviceId ?? "unknown",
                revision: remoteRecord.revision,
              },
            })
          : merge.files;
      }
    } else if (project.remoteHead || pending?.remoteHead || importBase) {
      throw new CoreError("CONFLICT", t("server.contentMissing"));
    }
    const changes = new Map<string, Buffer | null>(
      [...localFiles].filter(
        ([path, bytes]) => !sameFileContents(path, actual.get(path), bytes),
      ),
    );
    for (const path of actual.keys())
      if (!localFiles.has(path)) changes.set(path, null);
    if (remoteRecord)
      await this.receiveBundles(connection, project, remoteRecord);
    if (remoteRecord && (changes.size || recoverDraft)) {
      const imported: AppliedImport = {
        serverId: connection.serverId,
        previousRemoteHead: project.remoteHead,
        remote: remoteRecord,
        ...(draftHash ? { recoveredDraft: draftHash } : {}),
      };
      changes.set(importPath, Buffer.from(JSON.stringify(imported)));
    }
    let mergedEntry = localEntry;
    if (changes.size) {
      await this.checkTransfer(connection, project);
      const imported = await library.transaction(
        {
          actor: { kind: "system" },
          channel: "system",
          message: "同步当前项目内容", // i18n-exempt: commit message persisted in project history
          ...(remoteRecord
            ? {
                syncOrigin: {
                  serverId: connection.serverId,
                  projectId: project.projectId,
                  revision: remoteRecord.revision,
                  parents: [],
                  at: new Date().toISOString(),
                  deviceId: remoteRecord.snapshot.change.deviceId,
                  sourceUser: remoteRecord.source?.user,
                },
              }
            : {}),
        },
        async () => {
          if ((await library.head()) !== localHead)
            throw new CoreError("CONFLICT", t("download.changedLocally"));
          await library.stageFiles(changes);
        },
      );
      mergedEntry = imported.entry ?? localEntry;
    }
    const mergedHead = mergedEntry?.revision ?? null;
    if (remote.role === "viewer" && !sameFiles(localFiles, remoteFiles)) {
      await this.state(project.projectId, {
        status: "revoked",
        error: t("role.viewerKept"),
      });
      return;
    }
    if (remote.role !== "viewer" && !sameFiles(localFiles, remoteFiles)) {
      if (!mergedEntry)
        throw new CoreError("NOT_FOUND", t("project.contentMissing"));
      const captured = await captureProject(
        this.home,
        project.projectId,
        mergedEntry,
        remote.head ? [remote.head] : [],
        project.remoteProjectId,
        deviceId,
        localFiles,
      );
      const result = await this.upload(
        connection,
        project,
        captured,
        remote.head,
      );
      await this.promoteBaseline(connection, project, captured);
      project.remoteHead = result.head;
    } else {
      if (remoteRecord)
        await this.promoteBaseline(connection, project, remoteRecord);
      project.remoteHead = remote.head;
    }
    project.localRevision = mergedHead;
    await this.state(project.projectId, {
      remoteHead: project.remoteHead,
      localRevision: mergedHead,
    });
    await rm(this.pendingPath(project.projectId), { force: true });
    await rm(this.conflictPath(project.projectId), { force: true });
    await this.pruneCurrentCache(connection, project);
    await this.state(project.projectId, {
      status: "synced",
      error: undefined,
      syncedAt: new Date().toISOString(),
    });
    await this.refreshBundles(library, project.projectId, false);
    this.trace("synchronize-complete", phaseStarted);
    return retained;
  }
  async createLocalProject<T extends { id: string }>(
    create: (id: string) => Promise<T>,
  ) {
    const id = crypto.randomUUID();
    await this.update((config) => {
      config.localProjectIds = [...(config.localProjectIds ?? []), id];
    });
    try {
      return await create(id);
    } catch (error) {
      await this.update((config) => {
        config.localProjectIds = config.localProjectIds?.filter(
          (item) => item !== id,
        );
      });
      throw error;
    }
  }
  async enrollNewProjects(projectId?: string) {
    const config = await this.configuration();
    if (!config.defaultConnectionId || !config.defaultSince) return;
    const store = new FileStore(this.home);
    const known = new Set([
      ...config.projects.map((connection) => connection.projectId),
      ...(config.localProjectIds ?? []),
    ]);
    const unknown = (await store.projectDirectories()).filter(
      (id) => !known.has(id) && (!projectId || id === projectId),
    );
    if (!unknown.length) return;
    const local = await store.listProjects({
      includeArchived: true,
      projectIds: unknown,
    });
    for (const project of local)
      if (
        (!projectId || project.id === projectId) &&
        project.createdAt >= config.defaultSince &&
        !config.localProjectIds?.includes(project.id) &&
        !config.projects.some(
          (connection) => connection.projectId === project.id,
        )
      ) {
        const connection = config.connections.find(
          (item) => item.id === config.defaultConnectionId,
        )!;
        await this.update((next) => {
          if (
            !next.projects.some((item) => item.projectId === project.id) &&
            !next.localProjectIds?.includes(project.id)
          )
            next.projects.push({
              projectId: project.id,
              remoteProjectId: project.id,
              connectionId: connection.id,
              role: "admin",
              remoteHead: null,
              localRevision: null,
              status: "pending",
              pendingCreation: true,
            });
        });
      }
  }
  private async cycle(
    projectIds: Set<string> | undefined,
    force: boolean,
    retained: RetainedPageCopy[],
  ) {
    this.metrics.cycles++;
    await this.enrollNewProjects(
      projectIds?.size === 1 ? [...projectIds][0] : undefined,
    );
    const config = await this.configuration();
    if (this.started) this.configureStreams(config);
    const selected = config.projects.filter(
      (item) => !item.paused && (!projectIds || projectIds.has(item.projectId)),
    );
    const library = new GitLibrary(this.home);
    const global = selected.length ? await library.head() : null;
    let tokens: Promise<Map<string, string | null>> | undefined;
    const resourceToken = async (projectId: string) => {
      const path = `projects/${projectId}`;
      if (!isId(projectId)) return library.resourceRevision(path, global!);
      tokens ??= library.resourceRevisions(
        selected
          .map((item) => item.projectId)
          .filter((id) => isId(id) && this.observed.get(id)?.global !== global)
          .map((id) => `projects/${id}`),
        global!,
      );
      const read = await tokens;
      return read.has(path)
        ? read.get(path)!
        : library.resourceRevision(path, global!);
    };
    let changed = false,
      failed = false;
    for (const connection of config.connections) {
      if (connection.signedOut) continue;
      const projects = selected.filter(
        (item) => item.connectionId === connection.id,
      );
      if (!projects.length) continue;
      const heads = new Map<string, SyncProject>();
      let batchError: unknown;
      const batched = connection.capabilities?.includes("batch-heads-v1");
      const pushed =
        !force && this.streams.get(connection.id)?.ready
          ? this.pushed.get(connection.id)
          : undefined;
      if (batched) {
        const ids = [
          ...new Set(
            projects
              .filter((item) => !item.pendingCreation)
              .map((item) => item.remoteProjectId),
          ),
        ];
        if (pushed) for (const [id, project] of pushed) heads.set(id, project);
        const pullIds = pushed
          ? ids.filter((id) => !this.streams.get(connection.id)?.covers(id))
          : ids;
        try {
          for (let offset = 0; offset < pullIds.length; offset += 400) {
            const response = await this.request<{
              serverId: string;
              projects: SyncProject[];
            }>(connection, "/api/projects/heads", "POST", {
              ids: pullIds.slice(offset, offset + 400),
            });
            if (response.serverId !== connection.serverId)
              throw new CoreError(
                "INVALID_DATA",
                t("server.identityChangedKept"),
              );
            for (const remote of response.projects)
              heads.set(remote.id, remote);
          }
        } catch (error) {
          batchError = error;
        }
      }
      for (const project of projects) {
        try {
          if (batchError) throw batchError;
          const remote =
            batched || project.pendingCreation
              ? heads.get(project.remoteProjectId)
              : await this.request<SyncProject>(
                  connection,
                  `/api/projects/${project.remoteProjectId}`,
                );
          if (batched && !project.pendingCreation && !remote)
            throw new SyncError(403, "FORBIDDEN", t("project.accessRevoked"));
          const identity = JSON.stringify([
            connection.serverId,
            connection.user.id,
            project.remoteProjectId,
          ]);
          const memo = this.observed.get(project.projectId);
          const resource =
            memo?.global === global
              ? memo.resource
              : global
                ? await resourceToken(project.projectId)
                : null;
          if (
            !force &&
            !this.dirty.has(project.projectId) &&
            remote &&
            project.status === "synced" &&
            !project.pendingCreation &&
            remote.head === project.remoteHead &&
            remote.role === project.role &&
            memo?.identity === identity &&
            memo.resource === resource
          ) {
            memo.global = global;
            this.metrics.skipped++;
            continue;
          }
          this.dirty.delete(project.projectId);
          const before = project.remoteHead;
          this.metrics.scanned++;
          const records = await this.synchronize(project, connection, remote);
          if (records) retained.push(...records);
          const saved = (await this.configuration()).projects.find(
            (item) => item.projectId === project.projectId,
          );
          if (saved?.status !== "synced" || saved.paused) {
            this.observed.delete(project.projectId);
            changed ||= before !== saved?.remoteHead;
            continue;
          }
          const revision = saved?.localRevision ?? null;
          this.observed.set(project.projectId, {
            global: revision,
            resource: revision
              ? await library.resourceRevision(
                  `projects/${project.projectId}`,
                  revision,
                )
              : null,
            identity,
          });
          changed ||= before !== saved?.remoteHead;
        } catch (error) {
          if (
            (await this.configuration()).projects.find(
              (item) => item.projectId === project.projectId,
            )?.paused
          ) {
            this.observed.delete(project.projectId);
            continue;
          }
          failed = true;
          this.observed.delete(project.projectId);
          const status =
            error instanceof CoreError && error.conflictId
              ? "save-failed"
              : error instanceof SyncError && error.status === 403
                ? "revoked"
                : error instanceof SyncError && error.code === "CONFLICT"
                  ? "pending"
                  : "offline";
          await this.state(project.projectId, {
            status,
            ...syncFailure(error),
          });
        }
      }
    }
    if (changed) this.activeUntil = Date.now() + 60_000;
    this.idleRounds = changed ? 0 : this.idleRounds + 1;
    this.failedRounds = failed ? this.failedRounds + 1 : 0;
  }
  private dispatch(
    projectIds?: Iterable<string>,
    force = false,
  ): Promise<RetainedPageCopy[]> {
    if (projectIds) for (const id of projectIds) this.queued.add(id);
    else this.queuedAll = true;
    this.forceQueued ||= force;
    if (this.running) return this.running;
    this.running = (async () => {
      const retained: RetainedPageCopy[] = [];
      while (this.queuedAll || this.queued.size) {
        const selected = this.queuedAll ? undefined : new Set(this.queued);
        const complete = this.forceQueued;
        this.queuedAll = false;
        this.queued.clear();
        this.forceQueued = false;
        await this.cycle(selected, complete, retained);
      }
      return retained;
    })().finally(() => {
      this.running = undefined;
      this.schedule();
    });
    return this.running;
  }
  async run(
    projectId?: string,
  ): Promise<Awaited<ReturnType<SyncManager["status"]>>> {
    return (await this.runWithRetainedPages(projectId)).status;
  }
  async runWithRetainedPages(projectId?: string) {
    if (
      projectId &&
      (await this.configuration()).projects.find(
        (item) => item.projectId === projectId,
      )?.paused
    )
      throw new CoreError("CONFLICT", t("project.syncPaused"));
    const retained = await this.dispatch(
      projectId ? [projectId] : undefined, true,
    );
    return { status: await this.status(), retained };
  }
  wake(projectIds?: string[], invalidateAll = false) {
    this.trace("wake");
    this.activeUntil = Date.now() + 60_000;
    this.idleRounds = 0;
    this.failedRounds = 0;
    for (const id of projectIds ?? []) this.dirty.add(id);
    if (invalidateAll)
      for (const id of this.observed.keys()) this.dirty.add(id);
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.metrics.nextPollAt = 0;
    if (this.running) {
      void this.dispatch().catch((error) =>
        console.error("Project sync wake failed", error),
      );
    } else if (this.started) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.dispatch().catch((error) =>
          console.error("Project sync wake failed", error),
        );
      }, 40);
      this.timer.unref();
    }
  }
  private schedule() {
    if (!this.started || this.timer) return;
    const pushed =
      this.pushEligible &&
      this.streams.size > 0 &&
      [...this.streams.values()].every((stream) => stream.ready);
    const base = this.failedRounds
      ? Math.min(300_000, 5000 * 2 ** Math.min(this.failedRounds, 6))
      : pushed
        ? 60_000
        : Date.now() < this.activeUntil
          ? 1000
          : Math.min(60_000, 10_000 * 2 ** Math.min(this.idleRounds, 3));
    const delay = Math.round(base * (0.9 + Math.random() * 0.2));
    this.metrics.nextPollAt = Date.now() + delay;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.dispatch().catch((error) =>
        console.error("Project sync failed", error),
      );
    }, delay);
    this.timer.unref();
  }
  start() {
    this.accounts.start();
    if (this.started) return;
    this.started = true;
    this.activeUntil = Date.now() + 60_000;
    this.capabilityRefresh = this.configuration().then(async (config) => {
      if (this.options.events !== false)
        for (const connection of config.connections) {
          if (connection.signedOut) continue;
          if (
            !config.projects.some(
              (project) => project.connectionId === connection.id,
            )
          )
            continue;
          try {
            await this.refreshCapabilities(connection.id);
          } catch (error) {
            console.error(
              "Server synchronization capability refresh failed",
              error,
            );
          }
        }
      if (this.started) this.configureStreams(await this.configuration());
    });
    this.schedule();
  }
  async stop() {
    await this.accounts.stop();
    this.started = false;
    const downloads = [...this.downloads.values()];
    for (const attempt of downloads) attempt.controller.abort();
    await Promise.all(downloads.map((attempt) => attempt.completion));
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.metrics.nextPollAt = 0;
    await this.capabilityRefresh;
    const streams = [...this.streams.values()];
    this.streams.clear();
    this.pushed.clear();
    this.announced.clear();
    await Promise.all(streams.map((stream) => stream.stop()));
    await this.running;
  }
  async assertEditable(projectId: string) {
    const project = (await this.configuration()).projects.find(
      (item) => item.projectId === projectId,
    );
    if (
      !project?.paused &&
      (project?.role === "viewer" || project?.status === "revoked")
    )
      throw new CoreError("CONFLICT", t("role.readOnly"));
  }
}

export function syncFailure(
  error: unknown,
): Pick<ProjectConnection, "error" | "errorKind" | "errorDetail"> {
  const original = error instanceof Error ? error.message : String(error);
  const cause =
    error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : undefined;
  if (error instanceof SyncError) {
    if (error.status === 401)
      return {
        error: t("session.expired"),
        errorKind: "auth",
        errorDetail: original,
      };
    return {
      error:
        error.status >= 500
          ? t("server.failed", { status: error.status })
          : original,
      errorKind: "server",
      errorDetail: `${error.code} · ${error.status} · ${original}`,
    };
  }
  if (
    error instanceof TypeError ||
    (error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError"))
  )
    return {
      error: t("network.unavailable"),
      errorKind: "network",
      errorDetail: cause ? `${original} (${cause})` : original,
    };
  return { error: original, errorKind: "local", errorDetail: original };
}

async function serverJson(response: Response) {
  const body = await response.text();
  try {
    return JSON.parse(body);
  } catch {
    const html =
      /^\s*</.test(body) ||
      /text\/html/i.test(response.headers.get("content-type") ?? "");
    throw new CoreError(
      "INVALID_DATA",
      html
        ? t("server.notShowAI")
        : t("server.invalidResponse", { status: response.status }),
    );
  }
}
