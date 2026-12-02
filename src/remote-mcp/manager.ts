import { translator } from "../i18n";
import messages from "../i18n/messages/remoteConnections";
const t = translator(messages);
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { isAbsolute, join } from "node:path";
import { execute, findExecutable } from "../agent-host/process";
import { startMcpHttpServer, type McpWorkbench } from "../agent/mcp-http";
import { FileStore, assertId } from "../core/store";
import {
  defaultRemoteMcpConfig,
  isTailscaleHttpsPort,
  type RemoteMcpConfig,
  type RemoteMcpStatus,
  type RemoteMcpProvider,
} from "./types";
import { installCloudflared } from "./install";
import { localLibraryPolicy } from "./local-library";
import { tailnetDeviceTransport } from "./tailnet-device";
import { PairingCodes } from "./pairing";
import { isTailscaleProvider } from "./client-setup";
import { isLanAddress, lanAddresses, tailscalePort } from "./network";

const defaults: RemoteMcpConfig = {
  provider: "lan",
  publicUrl: "",
  port: 0,
  access: "all",
  executable: "",
  projects: [],
};
export function validateRemoteMcpConfig(value: unknown): RemoteMcpConfig {
  const c = value as RemoteMcpConfig;
  if (
    !c ||
    ![
      "lan",
      "tailscale-private",
      "cloudflare-quick",
      "cloudflare",
      "tailscale",
    ].includes(c.provider) ||
    !Number.isInteger(c.port) ||
    (c.port !== 0 && c.port < 1024) ||
    c.port > 65535 ||
    typeof c.publicUrl !== "string" ||
    typeof c.executable !== "string" ||
    (c.bindAddress !== undefined &&
      (typeof c.bindAddress !== "string" ||
        (c.bindAddress !== "" && !isLanAddress(c.bindAddress)))) ||
    (c.privateAuth !== undefined &&
      (c.provider !== "tailscale-private" ||
        !["device", "oauth"].includes(c.privateAuth))) ||
    (c.httpsPort !== undefined &&
      !isTailscaleHttpsPort(c.provider, c.httpsPort)) ||
    (c.executable && !isAbsolute(c.executable)) ||
    (c.access !== undefined && !["all", "selected"].includes(c.access)) ||
    (c.chatgptAppId !== undefined &&
      !/^asdk_app_[A-Za-z0-9]+$/.test(c.chatgptAppId)) ||
    (c.chatgptEndpoint !== undefined &&
      typeof c.chatgptEndpoint !== "string") ||
    !Array.isArray(c.projects)
  )
    throw new Error("Invalid remote connection configuration.");
  const projects = c.projects.map((p) => {
    if (!p || typeof p.id !== "string" || typeof p.write !== "boolean")
      throw new Error("Invalid project permission.");
    return { id: assertId(p.id), write: p.write };
  });
  if (new Set(projects.map((p) => p.id)).size !== projects.length)
    throw new Error("Duplicate project permissions.");
  let publicUrl = c.publicUrl.trim();
  if (c.provider === "cloudflare" && publicUrl) {
    const u = new URL(publicUrl);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !["/", "/mcp"].includes(u.pathname)
    )
      throw new Error(
        "Enter the HTTPS tunnel hostname, without a query or credentials.",
      );
    publicUrl = u.origin;
  }
  return {
    provider: c.provider,
    ...(c.privateAuth ? { privateAuth: c.privateAuth } : {}),
    ...(c.chatgptAppId
      ? { chatgptAppId: c.chatgptAppId, chatgptEndpoint: c.chatgptEndpoint }
      : {}),
    access: c.access ?? "all",
    port: c.port,
    publicUrl,
    executable: c.executable.trim(),
    ...(c.bindAddress ? { bindAddress: c.bindAddress } : {}),
    ...(c.httpsPort ? { httpsPort: c.httpsPort } : {}),
    projects,
  };
}

export class RemoteMcpManager {
  private config = { ...defaults };
  private configured = false;
  private encryptedToken?: string;
  private managedCloudflared?: string;
  private phase: RemoteMcpStatus["phase"] = "stopped";
  private error?: string;
  private diagnostics?: string;
  private checkedAt?: string;
  private reachable?: boolean;
  private lastCallAt?: string;
  private lastCallClientId?: string;
  private approval?: RemoteMcpStatus["approval"];
  private child?: ChildProcess;
  private childClosed?: Promise<void>;
  private connectorClosed = true;
  private http?: Awaited<ReturnType<typeof startMcpHttpServer>>;
  private readonly pairing = new PairingCodes();
  private instanceId = randomBytes(16).toString("hex");
  private initialized?: Promise<void>;
  private resumeOnLaunch = false;
  private suspended = false;
  private recovery?: ReturnType<typeof setTimeout>;
  private task?: Promise<void>;
  private commands: Promise<unknown> = Promise.resolve();
  private abort?: AbortController;
  private executables = {
    cloudflare: null as string | null,
    tailscale: null as string | null,
  };
  constructor(
    private options: {
      directory: string;
      home: () => string;
      encrypt: (value: string) => string;
      decrypt: (value: string) => string;
      provider?: RemoteMcpProvider;
      toolsDirectory?: string;
      workbench?: () => McpWorkbench;
      onApprovalRequest?(name: string): void;
      reserveHttpsPort?: typeof tailscalePort;
      releaseHttpsPort?: () => void;
    },
  ) {
    if (options.provider)
      this.config = defaultRemoteMcpConfig(options.provider);
  }
  private initialize() {
    return (this.initialized ??= (async () => {
      await mkdir(this.options.directory, { recursive: true, mode: 0o700 });
      const saved = await readFile(
        join(this.options.directory, "config.json"),
        "utf8",
      ).then(JSON.parse, (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      });
      if (saved) {
        this.config = validateRemoteMcpConfig(saved.config);
        if (
          this.options.provider &&
          this.config.provider !== this.options.provider
        )
          throw new Error(
            "The saved connection belongs to a different provider.",
          );
        this.configured = true;
        this.resumeOnLaunch = saved.resumeOnLaunch === true;
        this.managedCloudflared =
          typeof saved.managedCloudflared === "string"
            ? saved.managedCloudflared
            : undefined;
        this.encryptedToken =
          typeof saved.encryptedToken === "string"
            ? saved.encryptedToken
            : undefined;
      }
    })());
  }
  installCloudflare() {
    return this.command(async () => {
      await this.initialize();
      if (this.phase === "starting" || this.phase === "running")
        throw new Error("Stop the connection before installing a connector.");
      const executable = await installCloudflared(
        this.options.toolsDirectory ?? join(this.options.directory, "tools"),
      );
      this.config = { ...this.config, executable };
      this.managedCloudflared = executable;
      const path = join(this.options.directory, "config.json");
      await writeFile(
        path + ".tmp",
        JSON.stringify({
          config: this.config,
          resumeOnLaunch: this.resumeOnLaunch,
          encryptedToken: this.encryptedToken,
          managedCloudflared: this.managedCloudflared,
        }),
        { mode: 0o600 },
      );
      await rename(path + ".tmp", path);
      this.configured = true;
      return executable;
    });
  }
  private async discover() {
    const [cloudflare, found] = await Promise.all([
      findExecutable("cloudflared"),
      findExecutable("tailscale"),
    ]);
    let tailscale = found;
    if (!tailscale && process.platform === "darwin") {
      const candidate = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
      if (
        await access(candidate, constants.X_OK).then(
          () => true,
          () => false,
        )
      )
        tailscale = candidate;
    }
    if (!tailscale && process.platform === "win32") {
      const candidate = join(
        process.env.PROGRAMFILES ?? "C:/Program Files",
        "Tailscale",
        "tailscale.exe",
      );
      if (
        await access(candidate, constants.X_OK).then(
          () => true,
          () => false,
        )
      )
        tailscale = candidate;
    }
    const managed =
      this.managedCloudflared &&
      (await access(this.managedCloudflared, constants.X_OK).then(
        () => this.managedCloudflared,
        () => undefined,
      ));
    this.executables = { cloudflare: cloudflare ?? managed ?? null, tailscale };
  }
  async status(refresh = false): Promise<RemoteMcpStatus> {
    await this.initialize();
    if (refresh) await this.discover();
    const projects = await new FileStore(this.options.home()).listProjects();
    return {
      configured: this.configured,
      phase: this.phase,
      config: this.config,
      tokenSaved: !!this.encryptedToken,
      url: this.http ? this.http.url + "/mcp" : undefined,
      localUrl: this.http?.localUrl,
      error: this.error,
      diagnostics: this.diagnostics,
      checkedAt: this.checkedAt,
      reachable: this.reachable,
      lastCallAt: this.lastCallAt,
      lastCallClientId: this.lastCallClientId,
      approval: this.approval,
      pairing: this.pairing.status(),
      resumeOnLaunch: this.resumeOnLaunch,
      clients: this.http?.authorization.connections() ?? [],
      projects: projects
        .filter((p) => !p.archived)
        .map((p) => ({ id: p.id, name: p.name })),
      executables: this.executables,
      addresses: lanAddresses(),
    };
  }
  private command<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.commands.then(operation);
    this.commands = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  start(value: unknown, token?: unknown, replace = false) {
    return this.command(() => this.startImpl(value, token, replace));
  }
  configure(value: unknown, token?: unknown, restart = false) {
    return this.command(async () => {
      await this.initialize();
      if (restart && (this.resumeOnLaunch || this.phase === "running"))
        return this.startImpl(value, token, true);
      if (this.phase === "starting" || this.phase === "running")
        throw new Error(
          "Stop this connection before changing its configuration.",
        );
      const config = validateRemoteMcpConfig(value);
      if (this.options.provider && config.provider !== this.options.provider)
        throw new Error("The connection provider cannot be changed.");
      const store = new FileStore(this.options.home());
      for (const project of config.projects)
        await store.readProject(project.id);
      const encryptedToken =
        typeof token === "string" && token.trim()
          ? this.options.encrypt(token.trim())
          : this.encryptedToken;
      await this.persist(config, this.resumeOnLaunch, encryptedToken);
      if (this.phase === "prepared") await this.stopImpl();
      this.encryptedToken = encryptedToken;
      this.config = config;
      return this.status();
    });
  }
  prepare(value: unknown) {
    return this.command(async () => {
      await this.initialize();
      if (["starting", "running"].includes(this.phase))
        throw new Error("Stop the connection before changing its route.");
      const input = value as RemoteMcpConfig;
      const config = validateRemoteMcpConfig({
        ...input,
        publicUrl: "https://setup.invalid",
      });
      config.publicUrl = input.publicUrl;
      await this.stopImpl();
      this.config = config;
      this.http = await this.openListener(config);
      this.config = {
        ...config,
        port: Number(new URL(this.http.localUrl).port),
      };
      this.phase = "prepared";
      this.error = undefined;
      this.resumeOnLaunch = false;
      await this.persist();
      return this.status();
    });
  }
  private localPolicy(c: RemoteMcpConfig) {
    const home = this.options.home();
    return {
      root: home,
      desktopApproval: c.provider !== "lan",
      accessKeyOnly: c.provider === "lan",
      requireOAuth:
        c.provider === "tailscale-private" && c.privateAuth !== "device",
      deviceApproval:
        c.provider === "tailscale-private" && c.privateAuth === "device",
      onApprovalRequest: this.options.onApprovalRequest,
      ...localLibraryPolicy(home, c),
      consumePairingCode: (code: string, binding?: string) =>
        this.pairing.consume(code, Date.now(), binding),
      onCall: (_name: string, clientId: string) => {
        this.lastCallClientId = clientId;
        this.lastCallAt = new Date().toISOString();
      },
    };
  }
  private serverOptions(c: RemoteMcpConfig, origin?: string) {
    return {
      local: this.localPolicy(c),
      workbench: this.options.workbench?.(),
      instanceId: this.instanceId,
      stateDirectory: join(
        this.options.directory,
        createHash("sha256")
          .update(
            this.options.home() +
              (c.privateAuth === "device" ? "\0tailscale-device\0" : "") +
              (origin ??
                (c.provider === "lan"
                  ? `lan:${c.bindAddress}`
                  : this.instanceId)),
          )
          .digest("hex"),
      ),
    };
  }
  private async openListener(c: RemoteMcpConfig, origin?: string) {
    const options = this.serverOptions(c, origin);
    try {
      return await startMcpHttpServer({
        ...options,
        host: c.provider === "lan" ? c.bindAddress : undefined,
        port: ["cloudflare", "lan"].includes(c.provider) ? c.port : 0,
        publicUrl: origin,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
      return startMcpHttpServer({
        ...options,
        host: c.provider === "lan" ? c.bindAddress : undefined,
        port: 0,
        publicUrl: origin,
      });
    }
  }
  private async startImpl(value: unknown, token?: unknown, replace = false) {
    await this.initialize();
    const running = this.phase === "starting" || this.phase === "running";
    if (running && !replace)
      throw new Error(
        "Stop the current connection before changing its configuration.",
      );
    const config = validateRemoteMcpConfig(value);
    if (this.options.provider && config.provider !== this.options.provider)
      throw new Error("The connection provider cannot be changed.");
    if (config.provider === "cloudflare" && !config.publicUrl)
      throw new Error("Enter the public HTTPS domain before connecting.");
    if (config.access === "selected" && !config.projects.length)
      throw new Error("Select at least one project.");
    if (
      config.provider === "lan" &&
      !lanAddresses().some((entry) => entry.address === config.bindAddress)
    )
      throw new Error(
        "Select an available local network address. Reconnect to Wi-Fi or Ethernet and refresh the address list.",
      );
    const store = new FileStore(this.options.home());
    for (const p of config.projects) await store.readProject(p.id);
    const encryptedToken =
      config.provider === "cloudflare" &&
      typeof token === "string" &&
      token.trim()
        ? this.options.encrypt(token.trim())
        : this.encryptedToken;
    if (config.provider === "cloudflare" && !encryptedToken)
      throw new Error("Enter your Cloudflare tunnel token.");
    if (running && config.executable)
      await access(config.executable, constants.X_OK);
    const fallback =
      this.phase === "running" && this.reachable === true
        ? { config: this.config, encryptedToken: this.encryptedToken }
        : undefined;
    await this.persist(config, true, encryptedToken);
    if (this.phase !== "prepared") await this.stopImpl();
    this.encryptedToken = encryptedToken;
    this.config = config;
    this.resumeOnLaunch = true;
    this.suspended = false;
    this.phase = "starting";
    this.error = undefined;
    this.diagnostics = undefined;
    this.lastCallAt = undefined;
    this.lastCallClientId = undefined;
    this.approval = undefined;
    this.checkedAt = undefined;
    this.reachable = undefined;
    this.abort = new AbortController();
    const signal = this.abort.signal;
    this.task = this.launch(signal)
      .catch(async (error: Error) => {
        await this.cleanup();
        if (signal.aborted) return;
        if (fallback) {
          this.config = fallback.config;
          this.encryptedToken = fallback.encryptedToken;
          this.phase = "starting";
          try {
            await this.persist();
            await this.launch(signal);
            this.error = t("configurationRestored", { message: error.message });
            return;
          } catch (recoveryError) {
            await this.cleanup();
            if (signal.aborted) return;
            this.phase = "error";
            this.error = t("configurationRecoveryFailed", {
              message: error.message,
              recovery:
                recoveryError instanceof Error
                  ? recoveryError.message
                  : String(recoveryError),
            });
            return;
          }
        }
        this.phase = "error";
        this.error = error.message;
      })
      .finally(() => this.scheduleRecovery());
    return this.status();
  }
  private async launch(signal: AbortSignal) {
    const c = this.config;
    if (c.provider === "lan") {
      this.http = await this.openListener(c);
      this.config = { ...c, port: Number(new URL(this.http.localUrl).port) };
      this.restrictGrants();
      await this.persist();
      signal.throwIfAborted();
      await this.check();
      signal.throwIfAborted();
      if (!this.reachable)
        throw new Error(this.error || "Cannot reach the selected LAN address.");
      this.phase = "running";
      return;
    }
    await this.discover();
    signal.throwIfAborted();
    const executable =
      c.executable ||
      (isTailscaleProvider(c.provider)
        ? this.executables.tailscale
        : this.executables.cloudflare);
    if (!executable)
      throw new Error(
        `Install ${isTailscaleProvider(c.provider) ? "Tailscale" : "cloudflared"}, then check again.`,
      );
    await access(executable, constants.X_OK);
    let origin = c.provider === "cloudflare" ? c.publicUrl : undefined;
    let httpsPort = 443;
    if (isTailscaleProvider(c.provider)) {
      const status = await execute(executable, ["status", "--json"], {
        timeout: 15000,
        signal,
      });
      if (status.code !== 0)
        throw new Error(status.stderr || "Open Tailscale and sign in first.");
      const state = JSON.parse(status.stdout);
      if (state.BackendState !== "Running" || !state.Self?.DNSName)
        throw new Error(
          "Open Tailscale, sign in and enable MagicDNS and HTTPS before connecting.",
        );
      const serving = await execute(executable, ["serve", "status", "--json"], {
        timeout: 15000,
        signal,
      });
      if (serving.code !== 0)
        throw new Error(
          serving.stderr ||
            "Cannot inspect existing Tailscale Serve configuration.",
        );
      const existing = JSON.parse(serving.stdout || "{}");
      const device =
        c.provider === "tailscale-private" && c.privateAuth === "device"
          ? await tailnetDeviceTransport(executable, state.Self)
          : undefined;
      for (;;) {
        httpsPort = (this.options.reserveHttpsPort ?? tailscalePort)(
          existing,
          c.provider,
          c.httpsPort,
        );
        origin = `https://${String(state.Self.DNSName).replace(/\.$/, "")}${httpsPort === 443 ? "" : `:${httpsPort}`}`;
        this.config = { ...c, httpsPort };
        if (!device) break;
        signal.throwIfAborted();
        try {
          this.http = await startMcpHttpServer({
            ...this.serverOptions(c, origin),
            tailnet: device,
            publicUrl: origin,
            port: httpsPort,
          });
          break;
        } catch (error) {
          const cause = error as NodeJS.ErrnoException;
          if (
            cause.syscall !== "listen" ||
            (cause.code !== "EADDRINUSE" &&
              !(cause.code === "EACCES" && httpsPort < 1024))
          )
            throw error;
          existing.TCP = { ...existing.TCP, [httpsPort]: {} };
        }
      }
      if (device) {
        this.restrictGrants();
        await this.persist();
        await this.check();
        signal.throwIfAborted();
        if (!this.reachable)
          throw new Error(
            this.error ||
              "The private Tailscale HTTPS listener is unreachable.",
          );
        this.phase = "running";
        return;
      }
    }
    if (this.http)
      await this.http.configure({
        ...this.serverOptions(c, origin),
        publicUrl: origin ?? this.http.localUrl,
      });
    else this.http = await this.openListener(c, origin);
    this.restrictGrants();
    await this.persist();
    const actualPort = Number(new URL(this.http.localUrl).port);
    if (c.provider === "cloudflare" && actualPort !== c.port) {
      this.config = { ...c, port: actualPort };
      this.phase = "prepared";
      this.error =
        "The local route changed. Copy the new address to your Cloudflare route, then connect again.";
      return;
    }
    signal.throwIfAborted();
    const tunnelToken =
      c.provider === "cloudflare"
        ? this.options.decrypt(this.encryptedToken!)
        : "";
    const args = isTailscaleProvider(c.provider)
      ? [
          c.provider === "tailscale-private" ? "serve" : "funnel",
          "--yes",
          `--https=${httpsPort}`,
          String(actualPort),
        ]
      : c.provider === "cloudflare"
        ? ["tunnel", "--no-autoupdate", "run"]
        : ["tunnel", "--no-autoupdate", "--url", this.http.localUrl];
    const child = spawn(executable, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        TUNNEL_TOKEN: tunnelToken || undefined,
      },
    });
    this.child = child;
    this.connectorClosed = false;
    let output = "";
    let resolveUrl: (url: string) => void;
    let rejectUrl: (reason: Error) => void;
    const urlReady = new Promise<string>((resolve, reject) => {
      resolveUrl = resolve;
      rejectUrl = reject;
    });
    void urlReady.catch(() => undefined);
    const onData = (chunk: Buffer) => {
      const text = chunk.toString();
      output = (
        output +
        (tunnelToken ? text.split(tunnelToken).join("[redacted]") : text)
      ).slice(-4000);
      this.diagnostics = output;
      const match = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (match) resolveUrl(match[0]);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("error", (error) => rejectUrl(error));
    this.childClosed = new Promise((resolve) =>
      child.once("close", (code) => {
        this.connectorClosed = true;
        rejectUrl(new Error(output || `Tunnel exited (${code}).`));
        if (!signal.aborted) {
          this.phase = "error";
          this.reachable = false;
          this.error = output || `Tunnel exited (${code}).`;
        }
        resolve();
      }),
    );
    if (c.provider === "cloudflare-quick") {
      origin = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            reject(
              new Error(
                output ||
                  "Cloudflare did not return a temporary URL within 45 seconds.",
              ),
            ),
          45000,
        );
        const abort = () => reject(new Error("Connection stopped."));
        signal.addEventListener("abort", abort, { once: true });
        urlReady.then(resolve, reject).finally(() => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
        });
      });
      signal.throwIfAborted();
      await this.http.configure({
        ...this.serverOptions(c, origin),
        publicUrl: origin,
      });
    }
    signal.throwIfAborted();
    if (child.exitCode !== null || !child.pid)
      throw new Error(output || "Tunnel failed to start.");
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted();
      await this.check();
      if (this.reachable || child.exitCode !== null) break;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, 2000);
        signal.addEventListener("abort", done, { once: true });
      });
    }
    signal.throwIfAborted();
    if (child.exitCode !== null) throw new Error(output || "Tunnel exited.");
    this.phase = "running";
  }
  async check() {
    if (!this.http) throw new Error("Start the connection first.");
    const expected = this.instanceId;
    const current = this.http;
    try {
      const response = await fetch(current.url + "/health", {
        signal: AbortSignal.any([
          AbortSignal.timeout(15000),
          ...(this.abort ? [this.abort.signal] : []),
        ]),
        redirect: "error",
      });
      const health = await response.json();
      if (!response.ok || health.instanceId !== expected)
        throw new Error(
          "The connection address does not reach this ShowAI instance. Check the network address and route.",
        );
      if (current === this.http) {
        this.reachable = true;
        this.error = undefined;
      }
    } catch (error) {
      if (current === this.http) {
        this.reachable = false;
        const reason = error as Error & {
          cause?: { code?: string; message?: string };
        };
        this.error = [reason.message, reason.cause?.code, reason.cause?.message]
          .filter(Boolean)
          .join(": ");
      }
    }
    this.checkedAt = new Date().toISOString();
    return this.status();
  }
  private restrictGrants() {
    if (this.config.access !== "selected")
      for (const client of this.http!.authorization.connections())
        if (client.projectAccess !== "account")
          this.http!.authorization.revoke(client.id);
  }
  private async persist(
    config = this.config,
    resumeOnLaunch = this.resumeOnLaunch,
    encryptedToken = this.encryptedToken,
  ) {
    const path = join(this.options.directory, "config.json");
    await writeFile(
      path + ".tmp",
      JSON.stringify({
        config,
        encryptedToken,
        managedCloudflared: this.managedCloudflared,
        resumeOnLaunch,
      }),
      { mode: 0o600 },
    );
    await rename(path + ".tmp", path);
    this.configured = true;
  }
  createAccessKey(name: string) {
    return this.command(async () => {
      if (
        this.config.provider !== "lan" ||
        this.phase !== "running" ||
        !this.http
      )
        throw new Error(
          "Start a direct LAN connection before creating an access key.",
        );
      return this.http.authorization.createAccessKey(name);
    });
  }
  rememberChatgptApp(id: string, endpoint: string) {
    return this.command(async () => {
      await this.initialize();
      if (
        !/^asdk_app_[A-Za-z0-9]+$/.test(id) ||
        this.http?.url + "/mcp" !== endpoint
      )
        throw new Error(
          "The remote connection changed. Export the plugin again.",
        );
      this.config = {
        ...this.config,
        chatgptAppId: id,
        chatgptEndpoint: endpoint,
      };
      const path = join(this.options.directory, "config.json");
      await writeFile(
        path + ".tmp",
        JSON.stringify({
          config: this.config,
          encryptedToken: this.encryptedToken,
          managedCloudflared: this.managedCloudflared,
          resumeOnLaunch: this.resumeOnLaunch,
        }),
        { mode: 0o600 },
      );
      await rename(path + ".tmp", path);
    });
  }
  requests() {
    return this.http?.authorization.pendingApprovals() ?? [];
  }
  decide(id: string, decision: "allow" | "deny") {
    if (!this.http) throw new Error("The remote connection is not running.");
    const request = this.requests().find((request) => request.id === id);
    this.http.authorization.decideApproval(id, decision);
    this.approval = {
      decision,
      clientName: request?.clientName ?? "",
      at: new Date().toISOString(),
    };
    return this.requests();
  }
  async restore() {
    await this.initialize();
    if (this.resumeOnLaunch) return this.start(this.config);
    return this.status();
  }
  private scheduleRecovery() {
    clearTimeout(this.recovery);
    if (!this.resumeOnLaunch || this.suspended) return;
    this.recovery = setTimeout(() => {
      void this.command(async () => {
        if (this.suspended || !this.resumeOnLaunch) return;
        if (this.phase === "running") await this.check();
        else if (this.phase !== "starting") await this.startImpl(this.config);
      })
        .catch((error: Error) => {
          this.error = error.message;
          this.phase = "error";
        })
        .finally(() => this.scheduleRecovery());
    }, 30_000);
    this.recovery.unref();
  }
  suspend() {
    this.suspended = true;
    clearTimeout(this.recovery);
    return this.command(() => {
      this.suspended = true;
      clearTimeout(this.recovery);
      return this.stopImpl();
    });
  }
  pair() {
    if (!this.http || this.phase !== "running")
      throw new Error("Start the connection first.");
    return this.pairing.issue();
  }

  async revoke(id: string) {
    this.http?.authorization.revoke(id);
    return this.status();
  }
  private async cleanup() {
    const child = this.child;
    this.child = undefined;
    if (child?.pid && !this.connectorClosed) {
      const signal = (value: NodeJS.Signals) => {
        try {
          if (process.platform === "win32") child.kill(value);
          else process.kill(-child.pid!, value);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
        }
      };
      signal("SIGTERM");
      const timer = setTimeout(() => signal("SIGKILL"), 5000);
      try {
        await this.childClosed;
      } finally {
        clearTimeout(timer);
      }
    }
    const http = this.http;
    this.http = undefined;
    await http?.close();
    this.options.releaseHttpsPort?.();
    this.pairing.clear();
  }
  stop() {
    this.suspended = true;
    clearTimeout(this.recovery);
    return this.command(async () => {
      await this.initialize();
      this.resumeOnLaunch = false;
      const path = join(this.options.directory, "config.json");
      await writeFile(
        path + ".tmp",
        JSON.stringify({
          config: this.config,
          encryptedToken: this.encryptedToken,
          managedCloudflared: this.managedCloudflared,
          resumeOnLaunch: false,
        }),
        { mode: 0o600 },
      );
      await rename(path + ".tmp", path);
      return this.stopImpl();
    });
  }
  private async stopImpl() {
    this.abort?.abort();
    await this.task;
    this.task = undefined;
    await this.cleanup();
    this.phase = "stopped";
    this.error = undefined;
    this.reachable = false;
    return this.status();
  }
}
