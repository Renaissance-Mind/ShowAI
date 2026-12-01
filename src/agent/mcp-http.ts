import { datasetWriteTools } from "./mcp-tools/datasets";
import {
  CAPACITY,
  CapacityError,
  readCapacityText,
  formatBytes,
} from "../portable/capacity.mjs";
import { createServer, type Server, type RequestListener } from "node:http";
import {
  createServer as createHttpsServer,
  type Server as HttpsServer,
} from "node:https";
import type {
  TailnetDeviceTransport,
  TailnetPeer,
} from "../remote-mcp/tailnet-device";
import { mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isLanAddress } from "../remote-mcp/network";
import {
  type McpServer,
  type RegisteredTool,
  type ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { getObjectShape } from "@modelcontextprotocol/sdk/server/zod-compat.js";
import { z } from "zod";
import { createMcpServer } from "./mcp";
import { withPublicRemoteFetch } from "../core/dataset-sources";
import { withDatasetAccess } from "../core/dataset-access";
import {
  McpAuthorization,
  AuthorizationError,
  type ProjectGrant,
  type LocalMcpAuthorization,
} from "./mcp-auth";
import { RemoteWorkspaces, type RemoteWorkspaceContext } from "./mcp-workspace";
import { synchronizedPageResult } from "./mcp-synced-page";
import {
  organizationWriteTools,
  sidebarOperations,
  draftTools,
} from "./mcp-tools/organization";
import {
  mcpSuccess,
  mcpFailure,
  type PresentationFiles,
} from "./presentation-tools";
import { inlinePresentation, inlineReader } from "./presentation";
import { serverBaseUrl } from "../sync/server-url";
import { FileStore } from "../core/store";
import { versionedLibrary } from "../core/library-runtime";
import type { CloudBrowserCheck } from "./cloud-browser-check";
import { McpCallLog, type McpLogResponse } from "./mcp-call-log";

const writeTools = new Set([
  ...organizationWriteTools,
  ...datasetWriteTools,
  "project_create",
  "page_create",
  "page_save",
  "page_apply",
  "component_save",
  "template_apply",
  "template_save",
  "catalog_version",
  "page_merge_save",
  "workspace_resolve",
  "workbench_remote_write",
]);
const localOnly = new Set([
  "publication_prepare",
  "workspace_conflict",
  "workspace_resolve",
]);
const publicTools = new Set([
  "showai_capabilities",
  "public_catalog_list",
  "public_catalog_describe",
  "render_document",
  "show_component",
  "presentation_source",
]);
const oauth = (write: boolean) => [
  {
    type: "oauth2",
    scopes: write ? ["projects.read", "projects.write"] : ["projects.read"],
  },
];
type StoredArtifact = {
  grantId?: string;
  projectId?: string;
  html: string;
  inline?: string;
  online?: string;
  compact?: string;
  source: string;
  selection?: { key: string; html: string; source: string };
  expires: number;
  publicSource: boolean;
};
const responseMetadata = new WeakMap<Response, McpLogResponse>();
const json = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) => {
  const text = JSON.stringify(value);
  const response = new Response(text, {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    },
  });
  responseMetadata.set(response, {
    value,
    outputBytes: Buffer.byteLength(text),
    httpStatus: status,
  });
  return response;
};

export interface McpWorkbench {
  isGlobalCall(name: string, args?: Record<string, unknown>): boolean;
  register(server: McpServer, options: {
    origin: string;
    local: LocalMcpAuthorization & { root: string };
    grant?: ProjectGrant;
  }): void;
}

export interface McpHttpOptions {
  stateDirectory: string;
  publicUrl: string;
  syncServers?: string[];
  widgetDomain?: string;
  workbench?: McpWorkbench;
  allowedHosts?: string[];
  instanceId?: string;
  local?: LocalMcpAuthorization & {
    root: string;
    onCall?: (name: string, clientId: string) => void;
  };
  browserRendering?: CloudBrowserCheck;
  durableState?: {
    restore(): Promise<void>;
    run(
      operation: () => Promise<Response>,
      checkpoint: () => void,
    ): Promise<Response>;
  };
}
export async function createMcpHttpApp(options: McpHttpOptions) {
  const url = new URL(options.publicUrl);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
          (options.local?.accessKeyOnly && isLanAddress(url.hostname)))
      ))
  )
    throw new Error(
      "MCP public URL must be an HTTPS origin, or loopback HTTP for local development.",
    );
  const origin = url.origin,
    state = resolve(options.stateDirectory);
  const callLog = new McpCallLog({
    transport: "http",
    directory: options.local
      ? join(options.local.root, "local", "mcp-logs")
      : join(state, "logs", "mcp"),
  });
  const servers = (options.syncServers ?? []).map(serverBaseUrl);
  await mkdir(state, { recursive: true, mode: 0o700 });
  const authorization = await McpAuthorization.open(
    join(state, "auth"),
    origin,
    servers,
    options.local,
  );
  const workspaces = new RemoteWorkspaces(join(state, "replicas"));
  const artifacts = new Map<string, StoredArtifact>();
  const artifactDirectory = join(state, "artifacts");
  await mkdir(artifactDirectory, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(artifactDirectory)) {
    if (!/^[A-Za-z0-9_-]{43}\.json$/.test(entry)) continue;
    const value = JSON.parse(
      await readFile(join(artifactDirectory, entry), "utf8"),
    ) as StoredArtifact;
    if (value.expires > Date.now()) artifacts.set(entry.slice(0, -5), value);
    else await rm(join(artifactDirectory, entry));
  }
  let renderCount = 0;
  const storePresentation = async (
    value: PresentationFiles,
    publicSource = false,
    owner?: { grantId: string; projectId?: string },
  ) => {
    for (const [key, item] of artifacts)
      if (item.expires <= Date.now()) {
        artifacts.delete(key);
        await rm(join(artifactDirectory, key + ".json"), { force: true });
      }
    if (artifacts.size >= 100)
      throw new Error(
        "Presentation capacity reached. Retry after older previews expire.",
      );
    const key = randomBytes(32).toString("base64url"),
      expires = Date.now() + 3600_000;
    // A shared selection URL must not grant access to its full Page.
    const selection = value.selection && {
      key: randomBytes(32).toString("base64url"),
      html: value.selection.html,
      source: value.selection.source,
    };
    artifacts.set(key, {
      ...owner,
      html: value.html,
      inline: value.inline,
      online: value.online,
      compact: value.compact,
      source: value.source,
      selection,
      expires,
      publicSource,
    });
    await writeFile(
      join(artifactDirectory, key + ".json"),
      JSON.stringify(artifacts.get(key)),
      { mode: 0o600 },
    );
    const previewKey = selection?.key ?? key;
    return {
      artifactId: key,
      html: `${origin}/artifacts/${key}/page.html`,
      ...(value.inline
        ? { inline: `${origin}/artifacts/${previewKey}/inline.html` }
        : {}),
      ...(value.online ? { online: `${origin}/artifacts/${key}/online.html` } : {}),
      ...(value.compact
        ? { compact: `${origin}/artifacts/${previewKey}/compact.html` }
        : {}),
      source: `${origin}/artifacts/${key}/page.showai.json`,
      ...(selection && value.selection
        ? {
            selection: {
              blockIds: value.selection.blockIds,
              html: `${origin}/artifacts/${previewKey}/selection.html`,
              source: `${origin}/artifacts/${previewKey}/selection.showai.json`,
            },
          }
        : {}),
      expiresAt: new Date(expires).toISOString(),
    };
  };
  async function execute(
    request: Request,
    body: Record<string, unknown>,
    context?: RemoteWorkspaceContext,
    grant?: ProjectGrant,
  ) {
    return withPublicRemoteFetch(() =>
      executeRequest(request, body, context, grant),
    );
  }
  async function executeRequest(
    request: Request,
    body: Record<string, unknown>,
    context?: RemoteWorkspaceContext,
    grant?: ProjectGrant,
  ) {
    const storeForClient = (value: PresentationFiles, publicSource = false) =>
      storePresentation(
        value,
        publicSource,
        options.local?.deviceApproval && grant
          ? { grantId: grant.id, projectId: context?.projectId }
          : undefined,
      );
    const server = createMcpServer({
      root: context?.root ?? join(state, "public"),
      projectId: context?.projectId ?? "unselected",
      projectAccess: "library",
      requirePageRevision: options.local
        ? !!versionedLibrary(options.local.root)
        : true,
      workspaceProjectIds: context?.projectIds ?? [],
      storeProjectPresentation: (value) => storeForClient(value, false),
      sourceContext: {
        actor: { kind: "external", label: "MCP client" },
        channel: "mcp",
        ...(grant ? { readerId: `grant:${grant.id}` } : {}),
      },
      instructions: "HTTP. For chat visuals send original HTML to show_component. Look up catalog entries only when the user explicitly requests existing components. Private operations require an authorized project.",
      presentation: {
        transport: "http",
        storePresentation: (value) => storeForClient(value, true),
        widgetDomain: options.widgetDomain,
        privateProjects: !!options.local || servers.length > 0,
        hostDisplay: "mcp-app",
      },
      decorateTool(name: string, tool: RegisteredTool) {
        if (localOnly.has(name)) {
          tool.remove();
          return;
        }
        const shape = getObjectShape(tool.inputSchema);
        if (!shape) throw new Error(`Missing tool input schema: ${name}`);
        const original = tool.handler as ToolCallback<z.ZodRawShape>;
        const paramsSchema: Record<string, z.ZodRawShape[string]> = {
          ...shape,
          projectId: z
            .string()
            .min(1)
            .describe(
              "Authorized shared project ID returned by projects_list.",
            ),
        };
        if ("out" in paramsSchema) delete paramsSchema.out;
        if (name === "page_export")
          paramsSchema.format = z.enum(["html", "inline"]);
        if (name === "page_create" || name === "page_save") {
          delete paramsSchema.components;
          delete paramsSchema.remoteComponents;
        }
        tool.update({
          ...(name === "page_export"
            ? {
                description:
                  "Export one page or selected blocks as downloadable HTML or inline HTML. format is html or inline; remote whole-site export is unavailable. Component references must already resolve in this project.",
              }
            : {}),
          ...(name === "page_create"
            ? {
                description:
                  "Create a page/board in this authorized project, optionally in parentId. Save custom component source with component_save first, then use exact page references. Compiled components and external publication imports are unavailable on this connection.",
              }
            : {}),
          ...(name === "page_save"
            ? {
                description: `${tool.description} Custom components must already be saved in this project; compiled component and external publication imports are unavailable.`,
              }
            : {}),
          paramsSchema,
          _meta: {
            ...tool._meta,
            securitySchemes: oauth(writeTools.has(name)),
          },
          callback: async (input, extra) => {
            if (
              options.local &&
              !(
                options.local.access === "all" &&
                grant?.projectAccess === "account"
              ) &&
              sidebarOperations.has(`${name}:${String(input.action ?? "")}`)
            )
              return mcpFailure(
                new Error(
                  "Manage the device sidebar in ShowAI. Remote access is limited to project content.",
                ),
              );
            const { projectId: _projectId, ...rest } = input;
            const args: Record<string, unknown> = rest;
            for (const key of ["destinationProjectId", "relativeProjectId"]) {
              if (typeof args[key] === "string") {
                const local = context?.projectMap[args[key] as string];
                if (!local)
                  return mcpFailure(
                    new Error(
                      "The participating project is not authorized in this operation.",
                    ),
                  );
                args[key] = local;
              }
            }
            if (
              args.remoteComponents &&
              Array.isArray(args.remoteComponents) &&
              args.remoteComponents.length
            )
              return mcpFailure(
                new Error(
                  "Remote MCP accepts bundled component source or runtimes. Import external publication dependencies with the local runtime first.",
                ),
              );
            if (
              args.components &&
              Array.isArray(args.components) &&
              args.components.length
            )
              return mcpFailure(
                new Error(
                  "Use component_save with editable source and page references. Remote calls cannot install opaque compiled packages.",
                ),
              );
            let outputDirectory: string | undefined;
            try {
              if (
                name === "page_export" ||
                (name === "page_read" &&
                  args.view &&
                  args.view !== "structured")
              ) {
                if (args.format === "site")
                  return mcpFailure(
                    new Error(
                      "This remote MCP connection supports page exports only. Whole-site export requires a host connection advertising that capability; do not silently switch connections.",
                    ),
                  );
                outputDirectory = join(state, "exports", randomUUID());
                await mkdir(outputDirectory, {
                  recursive: true,
                  mode: 0o700,
                });
                args.out = join(
                  outputDirectory,
                  args.view === "image" ? "page.png" : "page.html",
                );
              }
              const result = await original(args, extra);
              if (
                result.structuredContent &&
                typeof result.structuredContent.data === "object" &&
                result.structuredContent.data !== null &&
                !Array.isArray(result.structuredContent.data)
              ) {
                const data = {
                  ...(result.structuredContent.data as Record<string, unknown>),
                };
                const reverse = Object.fromEntries(
                  Object.entries(context?.projectMap ?? {}).map(
                    ([remote, local]) => [local, remote],
                  ),
                );
                const sanitize = (value: unknown, key = ""): unknown => {
                  if (typeof value === "string") {
                    if (
                      [
                        "projectId",
                        "sourceProjectId",
                        "destinationProjectId",
                        "projectOrder",
                      ].includes(key)
                    )
                      return reverse[value] ?? value;
                    for (const [local, remote] of Object.entries(reverse))
                      if (value.startsWith(`projects/${local}/`))
                        return `projects/${remote}/${value.slice(`projects/${local}/`.length)}`;
                    return value;
                  }
                  if (
                    [
                      "document",
                      "content",
                      "baseContent",
                      "source",
                      "schema",
                      "manifest",
                      "files",
                      "assets",
                      "documentation",
                      "examples",
                    ].includes(key)
                  )
                    return value;
                  if (Array.isArray(value))
                    return value.map((item) => sanitize(item, key));
                  if (!value || typeof value !== "object") return value;
                  if (
                    "format" in value &&
                    value.format === "showai-project" &&
                    "id" in value &&
                    typeof value.id === "string"
                  )
                    value = { ...value, id: reverse[value.id] ?? value.id };
                  return Object.fromEntries(
                    Object.entries(value as Record<string, unknown>)
                      .filter(
                        ([name, item]) =>
                          ![
                            "root",
                            "home",
                            "sourceDirectory",
                            "binding",
                            "bindings",
                            "sourcePaths",
                            "metadataPath",
                          ].includes(name) &&
                          !(
                            name === "path" &&
                            typeof item === "string" &&
                            isAbsolute(item)
                          ),
                      )
                      .map(([name, item]) => [
                        ["projectGroups", "entryOrder"].includes(key)
                          ? (reverse[name] ?? name)
                          : name,
                        sanitize(item, name),
                      ]),
                  );
                };
                if (name === "board_read" && Array.isArray(data.images))
                  data.images = data.images.map((value) => {
                    const image = { ...(value as Record<string, unknown>) };
                    delete image.path;
                    return image;
                  });
                if (
                  outputDirectory &&
                  typeof data.path === "string" &&
                  (name === "page_export" || args.view === "html")
                ) {
                  const output = await readFile(data.path, "utf8");
                  const sourcePath =
                    data.sourcePaths && Array.isArray(data.sourcePaths)
                      ? data.sourcePaths[0]
                      : undefined;
                  const preview =
                    args.format === "inline"
                      ? { inline: output }
                      : await inlinePresentation(output);
                  const delivery = await storeForClient({
                    title: String(data.title ?? "ShowAI"),
                    html:
                      args.format === "inline"
                        ? `<!doctype html><meta charset="utf-8">${output}`
                        : output,
                    ...preview,
                    source:
                      typeof sourcePath === "string"
                        ? await readFile(sourcePath, "utf8")
                        : "{}",
                    persistence: {
                      savedToProject: false,
                      synchronized: false,
                    },
                    bytes: {
                      html: Buffer.byteLength(output),
                      inline: preview.inline
                        ? Buffer.byteLength(preview.inline)
                        : null,
                      online: null,
                      compact: null,
                    },
                  });
                  data.delivery = delivery;
                  if (args.format !== "inline" && preview.inline)
                    data.display = inlineReader(preview);
                  if (preview.inlineError)
                    data.inlineError = preview.inlineError;
                }
                for (const key of [
                  "path",
                  "root",
                  "home",
                  "sourceDirectory",
                  "sourcePaths",
                  "metadataPath",
                  "url",
                ])
                  delete data[key];
                result.structuredContent = {
                  ...result.structuredContent,
                  data: sanitize(data),
                };
                let rewritten = false;
                result.content = result.content.map((item) =>
                  item.type === "text" && (name !== "board_read" || !rewritten)
                    ? {
                        type: "text" as const,
                        text:
                          ((rewritten = true),
                          JSON.stringify(result.structuredContent)),
                      }
                    : item,
                );
              }
              if (
                name === "draft_read" &&
                Array.isArray(result.structuredContent?.data)
              ) {
                const reverse = Object.fromEntries(
                  Object.entries(context?.projectMap ?? {}).map(
                    ([remote, local]) => [local, remote],
                  ),
                );
                const data = result.structuredContent.data.map(
                  (record: Record<string, unknown>) => ({
                    ...record,
                    projectId:
                      typeof record.projectId === "string"
                        ? (reverse[record.projectId] ?? record.projectId)
                        : record.projectId,
                    path:
                      typeof record.path === "string" &&
                      typeof record.projectId === "string" &&
                      reverse[record.projectId] &&
                      record.path.startsWith(`projects/${record.projectId}/`)
                        ? `projects/${reverse[record.projectId]}/${record.path.slice(`projects/${record.projectId}/`.length)}`
                        : record.path,
                  }),
                );
                result.structuredContent = {
                  ...result.structuredContent,
                  data,
                };
                result.content = [
                  {
                    type: "text",
                    text: JSON.stringify(result.structuredContent),
                  },
                ];
              }
              return result;
            } finally {
              if (outputDirectory)
                await rm(outputDirectory, { recursive: true, force: true });
            }
          },
        });
      },
    });
    server.registerTool(
      "presentation_source",
      {
        description:
          "Retrieve the editable input of a public HTML visual or render_document result. Reassemble text chunks in order, then parse JSON. Private exports are excluded.",
        inputSchema: {
          artifactId: z.string(),
          offset: z.number().int().min(0).optional(),
          limit: z.number().int().min(1000).max(64000).optional(),
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        },
        _meta: { securitySchemes: [{ type: "noauth" }] },
      },
      async ({ artifactId, offset = 0, limit = 64000 }) => {
        const artifact = artifacts.get(artifactId);
        if (
          !artifact ||
          !artifact.publicSource ||
          (options.local?.deviceApproval && artifact.grantId !== grant?.id) ||
          artifact.expires <= Date.now()
        )
          return mcpFailure(
            new Error(
              "This public presentation is unavailable or expired. Render it again.",
            ),
          );
        const parsed = JSON.parse(artifact.source);
        const source = JSON.stringify(
          Array.isArray(parsed.html) ? { html: parsed.html } : {
            document: parsed.document,
            ...(parsed.componentSources?.length
              ? { componentSources: parsed.componentSources }
              : {}),
          },
          null,
          2,
        );
        if (offset > source.length)
          return mcpFailure(new Error("Offset exceeds the source length."));
        const end = Math.min(offset + limit, source.length);
        return mcpSuccess({
          text: source.slice(offset, end),
          offset,
          nextOffset: end < source.length ? end : null,
          totalCharacters: source.length,
          complete: end === source.length,
        });
      },
    );
    server.registerTool(
      "projects_list",
      {
        description:
          "List projects explicitly authorized for this connection, with current permissions. Does not require HTML display. Pass the selected id as projectId to project tools.",
        inputSchema: { includeArchived: z.boolean().optional() },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        },
        _meta: { securitySchemes: oauth(false) },
      },
      async ({ includeArchived }) =>
        grant
          ? mcpSuccess(
              options.local
                ? (await options.local.projects())
                    .filter(
                      (p) =>
                        (grant.projectAccess === "account" ||
                          grant.projectIds.includes(p.id)) &&
                        (includeArchived || !p.archived),
                    )
                    .map((p) => ({
                      ...p,
                      role:
                        grant.scopes.includes("projects.write") &&
                        (!grant.writeProjectIds ||
                          grant.writeProjectIds.includes(p.id))
                          ? p.role
                          : "viewer",
                    }))
                : await workspaces.projects(grant, includeArchived),
            )
          : mcpFailure(new Error("Sign in to ShowAI.")),
    );
    if (!options.local || options.local.access === "all")
      server.registerTool(
        "project_create",
        {
          description: options.local
            ? "Create a local project in the authorized ShowAI library when the user asks. Requires full-library authorization. Reuse operationId and name only to retry the same creation. Returns project.id for subsequent page operations."
            : "Create a cloud project in the authorized account when the user asks. Requires account-wide authorization and projects.create. Returns the server project id to use for subsequent page operations.",
          inputSchema: {
            name: z.string().trim().min(1).max(1000),
            operationId: z
              .string()
              .uuid()
              .optional()
              .describe(
                "Reuse the same UUID only to retry the same project creation.",
              ),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            openWorldHint: false,
          },
          _meta: {
            securitySchemes: [
              {
                type: "oauth2",
                scopes: ["projects.read", "projects.write", "projects.create"],
              },
            ],
          },
        },
        async ({ name, operationId }) => {
          try {
            return grant
              ? mcpSuccess(
                  options.local
                    ? await options.local.createProject!(name, operationId)
                    : await workspaces.createProject(grant, name, operationId),
                )
              : mcpFailure(new Error("Sign in to ShowAI."));
          } catch (error) {
            return mcpFailure(error);
          }
        },
      );
    if (options.local) options.workbench?.register(server, { origin, local: options.local, grant });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: CAPACITY.authoringRequestBytes,
    });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request, {
        parsedBody: body,
      });
      if (response.status === 202) return response;
      const output = await response.json();
      if (
        options.local &&
        (body.params as { name?: string })?.name === "showai_capabilities" &&
        output.result?.structuredContent?.data?.projects
      ) {
        const data = output.result.structuredContent.data;
        data.projects.storage = "local";
        data.projects.sharedSynchronization = false;
        data.management.sidebar.available = options.local.access === "all";
        data.projects.creation = options.local.access === "all";
        data.management.drafts.scope = "library-project";
        output.result.content = [
          {
            type: "text",
            text: JSON.stringify(output.result.structuredContent),
          },
        ];
      }
      if (
        options.local &&
        grant &&
        body.method === "tools/call" &&
        output.result &&
        !output.result.isError
      ) {
        authorization.recordSuccessfulCall(grant.id);
        options.local.onCall?.(
          String((body.params as { name?: string })?.name),
          grant.id,
        );
      }
      if (output.result?.tools)
        for (const tool of output.result.tools) {
          if (
            options.local &&
            [
              "render_document",
              "show_component",
              "presentation_source",
            ].includes(tool.name)
          )
            tool._meta = { ...tool._meta, securitySchemes: oauth(false) };
          if (tool._meta?.securitySchemes)
            tool.securitySchemes = tool._meta.securitySchemes;
          if (options.local?.accessKeyOnly || options.local?.deviceApproval) {
            tool.securitySchemes = options.local.deviceApproval
              ? [{ type: "noauth" }]
              : [{ type: "http", scheme: "bearer" }];
            tool._meta = {
              ...tool._meta,
              securitySchemes: tool.securitySchemes,
            };
          }
        }
      return json(output, response.status);
    } finally {
      await server.close();
    }
  }
  return {
    authorization,
    async fetch(request: Request, peer?: TailnetPeer): Promise<Response> {
      const target = new URL(request.url);
      const allowedHosts = [url.host, ...(options.allowedHosts ?? [])];
      if (!allowedHosts.includes(target.host))
        return json({ error: "Invalid host." }, 421);
      const requestOrigin = request.headers.get("origin");
      const artifactRead =
        target.pathname.startsWith("/artifacts/") &&
        ["GET", "HEAD"].includes(request.method);
      if (
        requestOrigin &&
        requestOrigin !== origin &&
        (!artifactRead || options.local?.deviceApproval)
      )
        return json({ error: "Origin not allowed." }, 403);
      if (target.pathname === "/health")
        return json({
          ok: true,
          ...(options.instanceId ? { instanceId: options.instanceId } : {}),
          protocol: "showai-agent-http-v1",
          publicPresentation: true,
          privateProjects: !!options.local || servers.length > 0,
          ...(options.browserRendering
            ? { browserRendering: options.browserRendering }
            : {}),
        });
      const device = options.local?.deviceApproval === true;
      if (device && !peer)
        return json({ error: "Tailscale device identity unavailable." }, 403);
      if (
        options.local?.accessKeyOnly &&
        target.pathname === "/connect/request" &&
        request.method === "POST"
      ) {
        try {
          if (
            request.headers.get("content-type")?.split(";")[0] !==
            "application/json"
          )
            return json({ error: "Use JSON." }, 415);
          const input = JSON.parse(
            await readCapacityText(request, 4096, "LAN enrollment"),
          );
          if (
            ![input?.invite, input?.keyHash, input?.name].every(
              (v) => typeof v === "string",
            )
          )
            return json({ error: "Invalid enrollment." }, 400);
          const status = await authorization.enrollLan(
            input.invite,
            input.keyHash,
            input.name,
          );
          return json(
            { status, retryAfterSeconds: 2 },
            status === "approved" ? 200 : 202,
          );
        } catch (error) {
          if (error instanceof AuthorizationError)
            return json({ error: error.message }, error.status);
          if (error instanceof SyntaxError || error instanceof CapacityError)
            return json({ error: "Invalid enrollment." }, 400);
          throw error;
        }
      }
      const auth =
        options.local?.accessKeyOnly || device
          ? undefined
          : await authorization.fetch(request);
      if (auth) return auth;
      const asset = target.pathname.match(
        /^\/artifacts\/([A-Za-z0-9_-]{43})\/(page\.html|inline\.html|online\.html|compact\.html|page\.showai\.json|selection\.html|selection\.showai\.json)$/,
      );
      if (asset && ["GET", "HEAD"].includes(request.method)) {
        const full = artifacts.get(asset[1]);
        const value =
          full ??
          [...artifacts.values()].find((entry) => entry.selection?.key === asset[1]);
        if (device) {
          const grant = authorization.deviceGrant(peer!.binding);
          if (
            !grant ||
            value?.grantId !== grant.id ||
            (value.projectId &&
              !(await options.local!.projects()).some(
                (p) => p.id === value.projectId,
              ))
          )
            return json({ error: "Private preview unavailable." }, 403);
        }
        if (!value || value.expires <= Date.now())
          return json(
            { error: "Preview expired. Render the page again." },
            404,
          );
        const files: Record<string, string | undefined> = {
          "inline.html": value.inline,
          "compact.html": value.compact,
          ...(full
            ? {
                "page.html": full.html,
                "online.html": full.online,
                "page.showai.json": full.source,
              }
            : {
                "selection.html": value.selection?.html,
                "selection.showai.json": value.selection?.source,
              }),
        };
        const content = files[asset[2]];
        if (!content)
          return json(
            {
              error:
                "This file is unavailable at this presentation URL.",
            },
            404,
          );
        return new Response(request.method === "HEAD" ? null : content, {
          headers: {
            "content-type": asset[2].endsWith(".json")
              ? "application/json"
              : "text/html; charset=utf-8",
            "content-disposition": `attachment; filename="${asset[2]}"`,
            "cache-control": "private, no-store",
            ...(!options.local?.deviceApproval
              ? { "access-control-allow-origin": "*" }
              : {}),
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff",
            "content-security-policy": "sandbox allow-scripts allow-downloads",
          },
        });
      }
      if (target.pathname !== "/mcp") return json({ error: "Not found." }, 404);
      if (
        options.local?.requireOAuth ||
        (options.local?.accessKeyOnly && request.method === "POST")
      ) {
        try {
          authorization.verify(
            request.headers
              .get("authorization")
              ?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1],
          );
        } catch (error) {
          if (!(error instanceof AuthorizationError)) throw error;
          return json({ error: error.code }, 401, {
            "www-authenticate": authorization.challenge(),
          });
        }
      }
      if (request.method !== "POST")
        return json({ error: "Use Streamable HTTP POST." }, 405, {
          allow: "POST",
        });
      let raw: string;
      try {
        raw = await readCapacityText(
          request,
          CAPACITY.authoringRequestBytes,
          "HTTP MCP authoring input",
        );
      } catch (error) {
        if (!(error instanceof CapacityError)) throw error;
        return json(
          {
            error: error.message,
            code: error.code,
            actualBytes: error.actualBytes,
            limitBytes: error.limitBytes,
          },
          413,
        );
      }
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(raw);
      } catch {
        return json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: "Invalid JSON." },
          },
          400,
        );
      }
      if (!body || Array.isArray(body) || typeof body !== "object")
        return json({ error: "One JSON-RPC request is required." }, 400);
      const params = body.params as
        { name?: string; arguments?: Record<string, unknown> } | undefined;
      const name = body.method === "tools/call" ? params?.name : undefined;
      const toolError = (error: unknown) =>
        json({
          jsonrpc: "2.0",
          id: body.id ?? null,
          result: {
            ...mcpFailure(error),
            ...(!device &&
            error instanceof AuthorizationError &&
            ["invalid_token", "insufficient_scope"].includes(error.code)
              ? {
                  _meta: {
                    "mcp/www_authenticate": [
                      authorization.challenge(
                        name === "project_create"
                          ? "projects.read projects.write projects.create"
                          : writeTools.has(name ?? "")
                            ? "projects.read projects.write"
                            : "projects.read",
                      ),
                    ],
                  },
                }
              : {}),
          },
        });
      return callLog.run(
        body,
        async (loggedCall) => {
          const dispatch = async () => {
            try {
              let deviceGrant: ProjectGrant | undefined;
              if (device) {
                const method = body.method;
                if (method === "initialize")
                  await authorization.requestDevice(peer!, false);
                else if (
                  !["notifications/initialized", "ping", "tools/list"].includes(
                    String(method),
                  )
                ) {
                  deviceGrant = await authorization.requestDevice(peer!, true);
                  if (!deviceGrant)
                    throw new AuthorizationError(
                      "Waiting for the device owner to click Allow in ShowAI. Retry this call shortly.",
                      "approval_pending",
                      403,
                    );
                }
              }
              if (
                name &&
                (!publicTools.has(name) ||
                  (options.local &&
                    [
                      "render_document",
                      "show_component",
                      "presentation_source",
                    ].includes(name)))
              ) {
                const bearer = request.headers
                  .get("authorization")
                  ?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
                const needed =
                  name === "project_create"
                    ? "projects.create"
                    : writeTools.has(name)
                      ? "projects.write"
                      : "projects.read";
                const grant =
                  deviceGrant ?? authorization.verify(bearer, needed);
                if (!grant.scopes.includes(needed))
                  throw new AuthorizationError(
                    "This operation is outside the approved project permissions.",
                    "insufficient_scope",
                    403,
                  );
                if (loggedCall)
                  callLog.authorize(
                    loggedCall,
                    grant.id,
                    authorization.clientName(grant.clientId),
                  );
                if (options.local && publicTools.has(name))
                  return execute(request, body, undefined, grant);
                if (
                  options.local &&
                  name === "project_create" &&
                  (options.local.access !== "all" ||
                    grant.projectAccess !== "account")
                )
                  return toolError(
                    new Error(
                      "Create projects in ShowAI, then select them for remote access.",
                    ),
                  );
                if (name === "projects_list" || name === "project_create")
                  return execute(request, body, undefined, grant);
                if (
                  options.local && options.workbench?.isGlobalCall(name, params?.arguments)
                )
                  return execute(request, body, undefined, grant);
                if (
                  (name === "page_create" || name === "page_save") &&
                  ["components", "remoteComponents"].some(
                    (key) => params?.arguments?.[key] !== undefined,
                  )
                )
                  return toolError(
                    new Error(
                      "This connection accepts saved component references. Use component_save before page creation/saving; components and remoteComponents are not supported parameters.",
                    ),
                  );
                const project = params?.arguments?.projectId;
                if (typeof project !== "string" || !project)
                  return toolError(
                    new Error("Pass projectId from projects_list."),
                  );
                const participants = [project];
                for (const key of ["destinationProjectId", "relativeProjectId"])
                  if (typeof params?.arguments?.[key] === "string")
                    participants.push(params.arguments[key] as string);
                if (
                  options.local &&
                  ["catalog_version", "catalog_merge_preview"].includes(name)
                ) {
                  for (const key of ["ref", "base", "ours", "theirs"]) {
                    const reference = params?.arguments?.[key] as
                      { projectId?: unknown } | undefined;
                    if (typeof reference?.projectId === "string")
                      participants.push(reference.projectId);
                  }
                }
                const operation = `${name}:${String(params?.arguments?.action ?? "")}`;
                if (options.local) {
                  const projects = (await options.local.projects()).filter(
                    (p) =>
                      grant.projectAccess === "account" ||
                      grant.projectIds.includes(p.id),
                  );
                  const writers = new Set([project]);
                  if (
                    operation === "organization_update:move" &&
                    typeof params?.arguments?.destinationProjectId === "string"
                  )
                    writers.add(params.arguments.destinationProjectId);
                  for (const id of participants) {
                    const selected = projects.find((p) => p.id === id);
                    if (
                      !selected ||
                      (writeTools.has(name) &&
                        writers.has(id) &&
                        (selected.role === "viewer" ||
                          (grant.writeProjectIds &&
                            !grant.writeProjectIds.includes(id))))
                    )
                      throw new AuthorizationError(
                        "This project or operation is not allowed by the device owner.",
                        "access_denied",
                        403,
                      );
                  }
                  const context: RemoteWorkspaceContext = {
                    root: options.local.root,
                    projectId: project,
                    projectIds: projects.map((p) => p.id),
                    projectMap: Object.fromEntries(
                      projects.map((p) => [p.id, p.id]),
                    ),
                  };
                  const response = await withDatasetAccess(
                    {
                      root: context.root,
                      read: new Set(context.projectIds),
                      write: new Set(
                        projects
                          .filter(
                            (p) =>
                              p.role !== "viewer" &&
                              (!grant.writeProjectIds ||
                                grant.writeProjectIds.includes(p.id)) &&
                              grant.scopes.includes("projects.write"),
                          )
                          .map((p) => p.id),
                      ),
                    },
                    () => execute(request, body, context, grant),
                  );
                  const result = await response.json();
                  if (result.result?.structuredContent) {
                    result.result.structuredContent.persistence = {
                      storage: "local",
                      synchronized: false,
                    };
                    result.result.content.push({
                      type: "text",
                      text: JSON.stringify({
                        persistence:
                          result.result.structuredContent.persistence,
                      }),
                    });
                  }
                  return json(result, response.status);
                }
                if (sidebarOperations.has(operation))
                  participants.push(
                    ...(await workspaces.projects(grant, true)).map(
                      (p) => p.id,
                    ),
                  );
                const { value, synchronization, synchronizations } =
                  await workspaces.withProjects(
                    grant,
                    participants,
                    writeTools.has(name),
                    (context) => execute(request, body, context, grant),
                    {
                      administrator:
                        operation === "organization_update:update_project" &&
                        typeof params?.arguments?.archived === "boolean"
                          ? project
                          : undefined,
                      synchronizeWrites:
                        !draftTools.has(name) &&
                        ![
                          "organization_update:create_group",
                          "organization_update:update_group",
                        ].includes(operation),
                      writeProjectIds: writeTools.has(name)
                        ? [
                            project,
                            ...(operation === "organization_update:move" &&
                            typeof params?.arguments?.destinationProjectId ===
                              "string"
                              ? [params.arguments.destinationProjectId]
                              : []),
                          ]
                        : [],
                      afterSynchronization: async (response, context, retained) => {
                        const result = await response.json();
                        const data = result.result?.structuredContent?.data;
                        if (result.result && !result.result.isError && data) {
                          const store = new FileStore(context.root);
                          const refresh = async (
                            record: {
                              document?: { id?: string };
                              hash?: string;
                              revision?: string;
                            },
                            remoteId: string,
                          ) => {
                            if (!record?.document?.id || !record.hash) return;
                            const current = await store.readPage(
                              context.projectMap[remoteId],
                              record.document.id,
                            );
                            if (record.hash === current.hash)
                              record.revision = current.revision;
                          };
                          if (name === "page_apply" || name === "page_save")
                            result.result.structuredContent.data =
                              await synchronizedPageResult(context, project, data, retained);
                          else if (data.document) await refresh(data, project);
                          if (data.page)
                            await refresh(
                              data.page,
                              typeof params?.arguments?.destinationProjectId ===
                                "string"
                                ? params.arguments.destinationProjectId
                                : project,
                            );
                        }
                        return json(result, response.status);
                      },
                    },
                  );
                const result = await value.json();
                if (result.result && !result.result.isError) {
                  result.result.structuredContent = {
                    ...(result.result.structuredContent ?? {}),
                    synchronization,
                    ...(synchronizations.length > 1
                      ? { synchronizations }
                      : {}),
                    ...(draftTools.has(name) || sidebarOperations.has(operation)
                      ? {
                          workspace: {
                            scope: "connection",
                            draftsSynchronized: false,
                            sidebarOrganizationSynchronized: false,
                          },
                        }
                      : {}),
                  };
                  const data = result.result.structuredContent.data;
                  if (data && typeof data === "object" && data.persistence) {
                    data.synchronization = synchronization;
                    data.persistence.synchronized =
                      synchronization.state === "synced";
                  }
                  let rewritten = false;
                  result.result.content = (result.result.content ?? []).map(
                    (item: { type: string; text?: string }) =>
                      item.type === "text" &&
                      (name !== "board_read" || !rewritten)
                        ? {
                            type: "text",
                            text:
                              ((rewritten = true),
                              JSON.stringify(result.result.structuredContent)),
                          }
                        : item,
                  );
                  if (synchronization.state !== "synced") {
                    result.result.isError = true;
                    result.result.content.push({
                      type: "text",
                      text: "The local replica retained the result, but synchronization did not complete. Inspect synchronization before reporting success.",
                    });
                  }
                }
                return json(result, value.status);
              }
              if (name === "render_document" || name === "show_component") {
                if (renderCount >= 2)
                  return toolError(
                    new Error(
                      "Two presentations are rendering. Retry shortly.",
                    ),
                  );
                renderCount++;
                try {
                  return await execute(request, body, undefined, deviceGrant);
                } finally {
                  renderCount--;
                }
              }
              return execute(request, body, undefined, deviceGrant);
            } catch (error) {
              if (loggedCall && error instanceof AuthorizationError)
                loggedCall.errorCode = error.code;
              return toolError(error);
            }
          };
          return options.durableState
            ? options.durableState.run(dispatch, () =>
                authorization.checkpoint(),
              )
            : dispatch();
        },
        (response) => {
          const metadata = responseMetadata.get(response);
          responseMetadata.delete(response);
          return metadata ?? { httpStatus: response.status };
        },
        {
          inputBytes: Buffer.byteLength(raw),
          sessionId: request.headers.get("mcp-session-id") ?? undefined,
        },
      );
    },
    close() {
      authorization.close();
      artifacts.clear();
    },
  };
}

export async function startMcpHttpServer(
  options: Omit<McpHttpOptions, "publicUrl"> & {
    publicUrl?: string;
    host?: string;
    port?: number;
    tailnet?: TailnetDeviceTransport;
  },
): Promise<{
  server: Server;
  url: string;
  localUrl: string;
  authorization: McpAuthorization;
  configure(
    input: Pick<McpHttpOptions, "publicUrl" | "stateDirectory" | "local">,
  ): Promise<void>;
  close(): Promise<void>;
}> {
  let app: Awaited<ReturnType<typeof createMcpHttpApp>> | undefined;
  const tailnet = options.tailnet;
  if (
    !!tailnet !== !!options.local?.deviceApproval ||
    (tailnet && !options.publicUrl?.startsWith("https://"))
  )
    throw new Error(
      "Device approval requires a direct private Tailscale HTTPS listener.",
    );
  const handle: RequestListener = async (incoming, outgoing) => {
    try {
      if (!app) {
        outgoing.writeHead(503);
        outgoing.end("Starting ShowAI MCP.");
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of incoming) {
        length += chunk.length;
        if (length > CAPACITY.authoringRequestBytes) {
          outgoing.writeHead(413);
          outgoing.end(
            `HTTP MCP authoring input is ${formatBytes(length)}; limit is ${formatBytes(CAPACITY.authoringRequestBytes)}.`,
          );
          return;
        }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers))
        if (value)
          headers.set(name, Array.isArray(value) ? value.join(",") : value);
      const method = incoming.method ?? "GET";
      const request = new Request(
        `${tailnet ? "https" : "http"}://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`,
        {
          method,
          headers,
          ...(!["GET", "HEAD"].includes(method)
            ? { body: Uint8Array.from(Buffer.concat(chunks)) }
            : {}),
        },
      );
      const peer =
        tailnet && new URL(request.url).pathname !== "/health"
          ? await tailnet.identify(incoming.socket.remoteAddress)
          : undefined;
      const response =
        options.durableState &&
        !["/health", "/mcp"].includes(new URL(request.url).pathname)
          ? await options.durableState.run(
              () => app!.fetch(request, peer),
              () => app!.authorization.checkpoint(),
            )
          : await app.fetch(request, peer);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(
        "ShowAI MCP request failed",
        error instanceof Error ? error.message : error,
      );
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end("MCP request failed.");
    }
  };
  const hosts = tailnet?.addresses ?? [options.host ?? "127.0.0.1"];
  const servers: Server[] = [];
  let stopRenewal: (() => void) | undefined;
  const closeListeners = async () => {
    stopRenewal?.();
    await Promise.all(
      servers.map((server) => {
        server.closeAllConnections();
        return new Promise<void>((resolve) => server.close(() => resolve()));
      }),
    );
  };
  let port = options.port ?? 8789;
  let localUrl: string;
  try {
    for (const host of hosts) {
      const listener = tailnet
        ? createHttpsServer(tailnet.tls, handle)
        : createServer(handle);
      await new Promise<void>((resolve, reject) => {
        listener.once("error", reject);
        listener.listen(port, host, () => {
          listener.off("error", reject);
          resolve();
        });
      });
      servers.push(listener);
      const address = listener.address();
      if (!address || typeof address === "string")
        throw new Error("MCP server has no TCP address.");
      port = address.port;
    }
    const host = ["0.0.0.0", "::"].includes(hosts[0]) ? "127.0.0.1" : hosts[0];
    localUrl = tailnet
      ? options.publicUrl!
      : `http://${host.includes(":") ? `[${host}]` : host}:${port}`;
    await options.durableState?.restore();
    app = await createMcpHttpApp({
      ...options,
      publicUrl: options.publicUrl ?? localUrl,
      allowedHosts: tailnet
        ? []
        : [
            ...(options.allowedHosts ?? []),
            `127.0.0.1:${port}`,
            `localhost:${port}`,
          ],
    });
    if (tailnet) stopRenewal = tailnet.renew(servers as HttpsServer[]);
  } catch (error) {
    await closeListeners();
    throw error;
  }
  return {
    server: servers[0],
    get url() {
      return app!.authorization.url;
    },
    localUrl,
    get authorization() {
      return app!.authorization;
    },
    async configure(input) {
      if (tailnet || input.local?.deviceApproval)
        throw new Error(
          "Restart the private HTTPS listener to reconfigure device approval.",
        );
      const next = await createMcpHttpApp({
        ...options,
        ...input,
        allowedHosts: [new URL(localUrl).host, `localhost:${port}`],
      });
      const previous = app;
      app = next;
      previous?.close();
    },
    async close() {
      app?.close();
      await closeListeners();
    },
  };
}
