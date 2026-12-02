import { agentCommentView } from "../core/comments";
import { walk } from "../document/walk.mjs";
import {
  resolveDocumentDatasets,
  type BindingRead,
} from "../core/dataset-resolution";
import { structuredContent, type OutlineItem } from "./page-structured";
async function renderedBy() {
  const [support, reader] = await Promise.all([
    supportInfo(),
    readerIdentity(),
  ]);
  return {
    version: support.version,
    sourceCommit: support.sourceCommit,
    ...reader,
  };
}

export { structuredContent } from "./page-structured";

import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { FileStore } from "../core/store";
import { CoreError, type PageRecord } from "../core/model";
import {
  recordGeneratedCache,
  writeGeneratedCache,
} from "../core/generated-cache";
import { resolveDocumentComponents } from "../core/catalog";
import { selectDocumentBlocks } from "../portable/selection.mjs";
import { assertExportDestination, buildPageHtml } from "./exporter";
import { renderReading, type ReadingCapture } from "./reading-renderer";
import { describeResources, type ResourceRead } from "../core/local-resources";
import type { ShowDocument } from "../types";

import { collectCustomComponentRefs } from "../contract/contract";
import { loadBoardSnapshot } from "./board-reading";
import { injectReadingOptions } from "./reading-preview";
import { appLocale } from "../core/app-language";
import { readerIdentity } from "../core/reader-template";
import { supportInfo } from "./support";
import { withHtmlLanguage, type Locale } from "../i18n";

export const READ_VIEWS = ["structured", "image", "html"] as const;
export const DEFAULT_READ_BYTES = 256 * 1024;
const LARGE_OUTLINE_BLOCKS = 100;

function outlineWindow(
  outline: OutlineItem[],
  rootId: unknown,
  offset: number,
  limit: number | undefined,
): {
  outline: OutlineItem[];
  blockCount: number;
  paged: boolean;
  nextOffset?: number;
} {
  const rooted = outline[0]?.depth === 0 && outline[0].id === rootId;
  const level = rooted ? 1 : 0;
  const blockCount = outline.filter((item) => item.depth === level).length;
  if (limit === undefined && offset === 0)
    return { outline, blockCount, paged: false };
  const end = limit === undefined ? Infinity : offset + limit;
  let index = -1;
  const selected = outline.filter((item) => {
    if (item.depth < level) return true;
    if (item.depth === level) index++;
    return index >= offset && index < end;
  });
  return {
    outline: selected,
    blockCount,
    paged: true,
    ...(end < blockCount ? { nextOffset: end } : {}),
  };
}

function customBlocks(
  document: ShowDocument,
  components: { id: string; version: string; integrity: string }[],
): string[] {
  const wanted = new Set(
    components.map((item) => `${item.id}@${item.version}:${item.integrity}`),
  );
  const ids = new Set<string>();
  walk(document.content, (node, { owner }) => {
    if ((node.type === "widget" || node.type === "inlineWidget") && node.attrs?.kind === "custom") {
      const data = node.attrs.data as {
        componentId?: string;
        version?: string;
        integrity?: string;
      };
      if (wanted.has(`${data.componentId}@${data.version}:${data.integrity}`))
        ids.add(String((owner ?? node).attrs?.id));
    }
  }, { scope: "content" });
  return [...ids];
}
const roles = [
  "button",
  "checkbox",
  "combobox",
  "textbox",
  "slider",
  "link",
  "tab",
  "menuitem",
] as const;
export const readingActionSchema = z
  .object({
    type: z.enum([
      "click",
      "hover",
      "fill",
      "select",
      "check",
      "uncheck",
      "drag",
    ]),
    blockId: z.string().min(1).max(200).optional(),
    selector: z.string().min(1).max(500).optional(),
    role: z.enum(roles).optional(),
    name: z.string().min(1).max(500).optional(),
    value: z.string().max(4000).optional(),
    dx: z.number().min(-2560).max(2560).optional(),
    dy: z.number().min(-2160).max(2160).optional(),
  })
  .strict()
  .superRefine((action, ctx) => {
    if (!!action.selector === !!action.role)
      ctx.addIssue({
        code: "custom",
        message: "An action needs exactly one selector or role/name target.",
      });
    if (action.role && !action.name)
      ctx.addIssue({
        code: "custom",
        message: "Role targets require an accessible name.",
      });
    if (["fill", "select"].includes(action.type) && action.value === undefined)
      ctx.addIssue({
        code: "custom",
        message: "Fill/select actions require value.",
      });
    if (
      action.type === "drag" &&
      action.dx === undefined &&
      action.dy === undefined
    )
      ctx.addIssue({
        code: "custom",
        message: "Drag requires dx or dy in viewport pixels.",
      });
  });
export const pageReadSchema = z
  .object({
    snapshotId: z.string().uuid().optional(),
    view: z.enum(READ_VIEWS).default("structured"),
    format: z.enum(["json", "markdown"]).default("json"),
    detail: z.enum(["full", "outline"]).optional(),
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    blockIds: z.array(z.string().min(1).max(200)).min(1).max(100).optional(),
    theme: z.enum(["light", "dark"]).default("light"),
    viewport: z
      .object({
        width: z.number().int().min(320).max(2560),
        height: z.number().int().min(240).max(2160),
      })
      .strict()
      .default({ width: 1000, height: 900 }),
    presentation: z.enum(["reading", "spatial"]).default("reading"),
    capture: z.enum(["full", "viewport"]).default("full"),
    scrollToBlockId: z.string().min(1).max(200).optional(),
    inspect: z
      .object({
        layout: z.literal(true),
        blockIds: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(100)
          .optional(),
      })
      .strict()
      .optional(),
    actions: z.array(readingActionSchema).max(20).default([]),
    draft: z.boolean().default(false),
    rendered: z.boolean().optional(),
    expectedHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    out: z.string().min(1).optional(),
    overwrite: z.boolean().default(false),
    references: z.enum(["to", "from", "both"]).optional(),
  })
  .strict();
export type PageReadOptions = z.input<typeof pageReadSchema>;
export type ReadingOptions = z.output<typeof pageReadSchema>;
export type ReadingAction = z.output<typeof readingActionSchema>;
function outlineBinding(binding: BindingRead) {
  const { blockId, kind, projectId, datasetId, name, hash, revision, status, error } = binding;
  return { blockId, kind, projectId, datasetId, name, hash, revision, status, error };
}

export interface ReadIdentity<Binding = BindingRead> {
  snapshotId?: string;
  sourceHash?: string;
  currentHash?: string;
  currentSourceChanged?: boolean;
  capturedAt?: string;
  expiresAt?: string;
  origin?: "saved" | "provided-draft";
  revision?: string;
  projectId: string;
  pageId: string;
  title: string;
  hash: string;
  partial: boolean;
  blockIds?: string[];
  view: (typeof READ_VIEWS)[number];
  componentRefs: { id: string; version: string; integrity?: string }[];
  bindings?: Binding[];
  references?: import("../core/library-index").PageReferences;
  comments?: ReturnType<typeof agentCommentView>;
  datasetBases?: Record<string, string>;
  resources?: ResourceRead[];
}

export function datasetBasesFor(
  projectId: string,
  bindings: BindingRead[],
): Record<string, string> | undefined {
  const bases: Record<string, string> = {};
  for (const binding of bindings)
    if (binding.hash && binding.status === "ok")
      bases[
        binding.projectId === projectId
          ? binding.datasetId
          : `${binding.projectId}/${binding.datasetId}`
      ] = binding.hash;
  return Object.keys(bases).length ? bases : undefined;
}
export interface StructuredRead extends ReadIdentity {
  view: "structured";
  format: "json";
  document: ShowDocument;
  path: string;
  markdown: string;
  outline: OutlineItem[];
  computed: ReadingCapture["components"];
}

export type PageReadResult =
  | StructuredRead
  | (ReadIdentity<BindingRead | ReturnType<typeof outlineBinding>> & {
      format?: "markdown" | "outline";
      markdown?: string;
      outline?: OutlineItem[];
      computed?: ReadingCapture["components"];
      path?: string;
      url?: string;
      state?: Omit<ReadingOptions, "out" | "overwrite">;
      capturedAt?: string;
      dom?: ReadingCapture["dom"];
      image?: { width: number; height: number; mimeType: "image/png" };
      capture?: ReadingCapture["capture"];
      layout?: ReadingCapture["layout"];
      metadataPath?: string;
      blockCount?: number;
      offset?: number;
      nextOffset?: number;
      omitted?: { fields: string[]; reason: string; next: string };
    });

function previewHtml(
  html: string,
  state: ReadingOptions,
  identity: ReadIdentity,
  locale: Locale,
): string {
  return withHtmlLanguage(
    injectReadingOptions(html, {
      draft: state.draft,
      theme: state.theme,
      identity,
      state,
    }),
    locale,
  );
}
async function outputPath(
  store: FileStore,
  projectId: string,
  path: string,
  overwrite: boolean,
) {
  const absolute = resolve(path);
  await assertExportDestination(store.root, projectId, absolute);
  const exists = await readFile(absolute).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );
  if (exists && !overwrite)
    throw new CoreError(
      "INVALID_DATA",
      `Reading output already exists: ${absolute}. Choose another path or pass --overwrite.`,
    );
  await mkdir(dirname(absolute), { recursive: true });
  return absolute;
}

export async function readPageView(
  store: FileStore,
  projectId: string,
  pageId: string,
  input: PageReadOptions = {},
  saved?: PageRecord,
): Promise<PageReadResult> {
  const options = pageReadSchema.parse(input);
  if (
    (options.inspect ||
      options.scrollToBlockId ||
      options.capture === "viewport") &&
    options.view === "structured"
  )
    throw new CoreError(
      "INVALID_DATA",
      "capture:viewport, inspect and scrollToBlockId require view:image or view:html.",
    );
  if (
    options.snapshotId &&
    (options.view !== "structured" ||
      options.rendered === true ||
      options.actions.length)
  )
    throw new CoreError(
      "INVALID_DATA",
      "snapshotId on page_read supports source-only structured reading. Use board_read for snapshot images.",
    );
  if (
    options.view !== "structured" &&
    (options.detail !== undefined ||
      options.format !== "json" ||
      options.rendered !== undefined ||
      options.offset !== undefined ||
      options.limit !== undefined)
  )
    throw new CoreError(
      "INVALID_DATA",
      "format/detail/rendered/offset/limit apply to structured reading only.",
    );
  if (
    options.detail === "full" &&
    (options.offset !== undefined || options.limit !== undefined)
  )
    throw new CoreError(
      "INVALID_DATA",
      'offset/limit page the outline; use them without detail:"full".',
    );
  const current = saved ?? (await store.readPage(projectId, pageId));
  const captured = options.snapshotId
    ? await loadBoardSnapshot(store, projectId, pageId, options.snapshotId)
    : undefined;
  const record = captured
    ? {
        ...current,
        document: captured.document,
        hash: captured.snapshot.hash,
        revision: captured.snapshot.revision,
        path: captured.path,
      }
    : current;
  if (options.expectedHash && options.expectedHash !== record.hash)
    throw new CoreError(
      "CONFLICT",
      "The page changed since the preceding read. Read the current structured view before continuing.",
      { currentHash: record.hash },
    );
  const defaultRead =
    options.view === "structured" &&
    options.detail === undefined &&
    !options.blockIds &&
    !options.out &&
    !options.snapshotId &&
    !options.actions.length &&
    options.rendered !== true;
  const sourceBytes = defaultRead
    ? Buffer.byteLength(JSON.stringify(record.document))
    : 0;
  const outlineOnly =
    options.detail === "outline" ||
    options.offset !== undefined ||
    options.limit !== undefined ||
    sourceBytes > DEFAULT_READ_BYTES;
  const document = options.blockIds
    ? selectDocumentBlocks(record.document, options.blockIds)
    : record.document;
  const shared = await resolveDocumentDatasets(store, projectId, document, {
    includeProps: !outlineOnly,
    remember: true,
    outlineOnly,
  });
  const resolved = shared.document;
  const bindingBytes =
    defaultRead && !outlineOnly && shared.bindings.length
      ? Buffer.byteLength(JSON.stringify(shared.bindings))
      : 0;
  const readBytes = sourceBytes + bindingBytes;
  const large = readBytes > DEFAULT_READ_BYTES;
  const outline = outlineOnly || large;
  const resources = await describeResources(outline ? document : resolved);
  const sourceOnly =
    options.view === "structured" &&
    (outline ||
      options.rendered === false ||
      !!options.snapshotId);
  if (sourceOnly && options.actions.length)
    throw new CoreError(
      "INVALID_DATA",
      "Source-only reading cannot execute actions.",
    );
  const components = sourceOnly
    ? []
    : await resolveDocumentComponents(store.root, resolved, projectId);
  const content = structuredContent(resolved, { markdown: !outline });
  const window = outline
    ? outlineWindow(
        content.outline,
        resolved.content.attrs?.id,
        options.offset ?? 0,
        options.limit ?? (large ? LARGE_OUTLINE_BLOCKS : undefined),
      )
    : undefined;
  const visibleIds = window?.paged ? new Set(window.outline.map((item) => item.id)) : undefined;
  const bindings = visibleIds
    ? shared.bindings.filter((binding) => visibleIds.has(binding.blockId))
    : shared.bindings;
  const commentView = agentCommentView(record.document, options.blockIds);
  const datasetBases = datasetBasesFor(projectId, bindings);
  const identity: ReadIdentity = {
    ...(captured
      ? {
          snapshotId: options.snapshotId,
          sourceHash: captured.snapshot.sourceHash,
          currentHash: current.hash,
          currentSourceChanged: current.hash !== captured.snapshot.hash,
          capturedAt: captured.snapshot.createdAt,
          expiresAt: captured.snapshot.expiresAt,
          origin: captured.snapshot.origin,
        }
      : {}),
    projectId,
    pageId,
    title: record.document.title,
    hash: record.hash,
    ...(record.revision ? { revision: record.revision } : {}),
    view: options.view,
    ...(bindings.length
      ? {
          bindings,
          ...(datasetBases ? { datasetBases } : {}),
        }
      : {}),
    ...(resources.length ? { resources } : {}),
    ...(commentView ? { comments: commentView } : {}),
    partial: !!options.blockIds,
    ...(options.blockIds ? { blockIds: options.blockIds } : {}),
    componentRefs: sourceOnly
      ? collectCustomComponentRefs(document).map((ref) => ({
          id: ref.componentId,
          version: ref.version,
          ...(ref.integrity ? { integrity: ref.integrity } : {}),
        }))
      : components.map((component) => ({
          id: component.id,
          version: component.version,
          integrity: component.integrity,
        })),
  };
  const { out: _out, overwrite: _overwrite, ...state } = options;
  if (window) {
    const outlineIdentity = {
      ...identity,
      ...(bindings.length ? { bindings: bindings.map(outlineBinding) } : {}),
    };
    const outlineMarkdown = `# ${identity.title}\n\n${window.outline.map((node) => `${"  ".repeat(node.depth)}- ${node.title || node.type} [${node.id}]`).join("\n")}`;
    const paging = {
      ...(window.paged
        ? {
            blockCount: window.blockCount,
            offset: options.offset ?? 0,
            ...(window.nextOffset !== undefined
              ? { nextOffset: window.nextOffset }
              : {}),
          }
        : {}),
      ...(large
        ? {
            omitted: {
              fields: ["document", "markdown", "computed"],
              reason: `The page source and binding data total ${Math.ceil(readBytes / 1024)} KiB, over the ${DEFAULT_READ_BYTES / 1024} KiB default read, so this read lists its outline${window.nextOffset !== undefined ? ` (top-level blocks ${options.offset ?? 0}–${window.nextOffset - 1} of ${window.blockCount})` : ""}.`,
              next: 'Read the blocks you need with blockIds (up to 100 ids from the outline), continue the outline with offset:nextOffset, or pass detail:"full" for the whole source in one reply; out writes it to a file on local connections.',
            },
          }
        : {}),
    };
    const result =
      options.format === "markdown"
        ? {
            ...outlineIdentity,
            format: "markdown" as const,
            markdown: outlineMarkdown,
            outline: window.outline,
            ...paging,
          }
        : {
            ...outlineIdentity,
            format: "outline" as const,
            outline: window.outline,
            ...paging,
          };
    if (options.out) {
      const target = await outputPath(
        store,
        projectId,
        options.out,
        options.overwrite,
      );
      await writeFile(
        target,
        options.format === "markdown"
          ? outlineMarkdown
          : JSON.stringify(result, null, 2),
      );
    }
    return result;
  }
  const readingBlocks =
    options.view === "structured" &&
    !options.blockIds &&
    !options.actions.length
      ? customBlocks(
          resolved,
          options.rendered === true
            ? components
            : components.filter((component) => component.reader === "readData"),
        )
      : undefined;
  const render =
    options.view !== "structured" ||
    options.actions.length > 0 ||
    (options.rendered !== false &&
      (options.blockIds
        ? options.rendered === true ||
          components.some((component) => component.reader === "readData")
        : !!readingBlocks?.length));
  const renderBlockIds = readingBlocks?.length
    ? readingBlocks
    : options.blockIds;
  let capture: ReadingCapture | undefined;
  let path: string | undefined;
  const generated = join(
    store.projectPath(projectId),
    "exports",
    "reads",
    `${pageId}-${record.hash.slice(0, 12)}-${randomUUID()}`,
  );
  if (render) {
    const locale = await appLocale(store.root);
    const html = previewHtml(
      await buildPageHtml(
        readingBlocks?.length
          ? selectDocumentBlocks(resolved, readingBlocks)
          : resolved,
        undefined,
        components,
        [],
        options.presentation,
        renderBlockIds ? { blockIds: renderBlockIds } : undefined,
        undefined,
      ),
      options,
      { ...identity, resources: undefined },
      locale,
    );
    if (options.view === "html") {
      if (options.out) {
        path = await outputPath(
          store,
          projectId,
          options.out,
          options.overwrite,
        );
        await writeFile(path, html, "utf8");
      } else {
        const key = createHash("sha256")
          .update(html)
          .digest("hex")
          .slice(0, 36);
        path = await writeGeneratedCache(
          store.root,
          join(
            store.projectPath(projectId),
            "exports",
            "reads",
            `${pageId}-${record.hash.slice(0, 12)}-${key}.html`,
          ),
          html,
        );
      }
      capture = await renderReading(path, options, locale, { image: true });
    } else {
      const temporaryRoot = join(store.root, "tmp");
      await mkdir(temporaryRoot, { recursive: true });
      const temporary = await mkdtemp(join(temporaryRoot, "reading-"));
      try {
        const rendering = join(temporary, "page.html");
        await writeFile(rendering, html, "utf8");
        capture = await renderReading(rendering, options, locale, {
          image: options.view !== "structured",
        });
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
  }
  const computed = capture?.components ?? [];
  const markdown =
    content.markdown +
    (computed.some((component) => component.status === "computed")
      ? `\n\n## 组件计算结果（派生字段）\n\n\`\`\`json\n${JSON.stringify(
          computed.filter((component) => component.status === "computed"),
          null,
          2,
        )}\n\`\`\``
      : "");
  if (options.view === "structured") {
    if (options.out) {
      const target = await outputPath(
        store,
        projectId,
        options.out,
        options.overwrite,
      );
      await writeFile(
        target,
        options.format === "markdown"
          ? markdown
          : JSON.stringify(
              { ...identity, document, outline: content.outline, computed },
              null,
              2,
            ),
      );
    }
    return options.format === "markdown"
      ? {
          ...identity,
          format: "markdown",
          markdown,
          outline: content.outline,
          computed,
        }
      : {
          ...identity,
          view: "structured",
          format: "json",
          document,
          path: record.path,
          markdown,
          outline: content.outline,
          computed,
        };
  }
  if (!capture || (options.view === "html" && !path))
    throw new Error("A rendered reading did not produce a capture.");
  if (options.view === "image") {
    path = await outputPath(
      store,
      projectId,
      options.out ?? `${generated}.png`,
      options.overwrite,
    );
    await writeFile(path, capture.png);
    if (!options.out) await recordGeneratedCache(store.root, path, capture.png);
  }
  if (!path) throw new Error("A rendered reading did not produce an output.");
  const result = {
    ...identity,
    path,
    url: pathToFileURL(path).href,
    state,
    capturedAt: capture.capturedAt,
    reader: await renderedBy(),
    dom: capture.dom,
    capture: capture.capture,
    ...(capture.layout ? { layout: capture.layout } : {}),
    computed,
    ...(options.view === "image"
      ? {
          image: {
            width: capture.width,
            height: capture.height,
            mimeType: "image/png" as const,
          },
        }
      : {}),
  };
  const metadataPath = await outputPath(
    store,
    projectId,
    options.out
      ? `${path}.read.json`
      : `${generated}.${options.view === "image" ? "png" : "html"}.read.json`,
    options.overwrite,
  );
  const metadata = JSON.stringify(result, null, 2);
  await writeFile(metadataPath, metadata);
  if (!options.out)
    await recordGeneratedCache(store.root, metadataPath, metadata);
  return { ...result, metadataPath };
}
