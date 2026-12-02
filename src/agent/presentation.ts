import { assertBytes, CAPACITY, CapacityError } from "../portable/capacity.mjs";
import { htmlVisualFragment } from "../core/html-visual";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, extname } from "node:path";
import { z } from "zod";
import { AgentService } from "./service";
import { builtinTemplateBundles } from "../core/builtin-template-bundles";
import { parseTemplateBundle } from "../portable/template-bundle.mjs";
import { blocksDocument } from "./page-authoring";
import {
  catalogPage,
  COMPACT_CATALOG_COLUMNS,
  compactCatalogRow,
  type CatalogView,
} from "./disclosure";
import { FileStore } from "../core/store";
import { buildPageHtml } from "./exporter";
import {
  saveComponent,
  resolveDocumentComponents,
  lockDocumentComponents,
  listBuiltinComponents,
  getTemplate,
  instantiateTemplateRecord,
} from "../core/catalog";
import { toCdnFragment, toCdnPage } from "../portable/cdn-fragment.mjs";
import { cdnReaderUrls, type ReaderMode } from "../core/cdn-reader";
import {
  conversationPreview,
  type ReaderReason,
} from "../core/conversation-preview";
import {
  serializeArtifact,
  validateDocument,
} from "../portable/validation.mjs";
import { selectDocumentBlocks } from "../portable/selection.mjs";
import type { ComponentSource } from "../contract/types";
import { assertProps } from "../contract/schema";
import type { ShowDocument } from "../types";
import { walk } from "../document/walk.mjs";

const object = z.record(z.string(), z.unknown());
export const presentationSchema = {
  document: object
    .optional()
    .describe(
      "ShowAI document; see the installed use-showai Skill's document format reference.",
    ),
  templateId: z.string().optional().describe("Public template ID."),
  templateVersion: z.string().optional(),
  templateIntegrity: z
    .string()
    .regex(/^sha256-[a-f0-9]{64}$/)
    .optional(),
  title: z.string().max(300).optional(),
  componentSources: z
    .array(object)
    .max(20)
    .optional()
    .describe(
      "Packages: manifest/schema/source/files/assets.",
    ),
  blockIds: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      "Inline selection; HTML/source stay complete.",
    ),
};
export type PresentationInput = z.infer<z.ZodObject<typeof presentationSchema>>;

const folderTemplateIds = new Set(
  builtinTemplateBundles.map(
    (source) => parseTemplateBundle(source).metadata.id,
  ),
);
const publicCatalogHome = () => join(tmpdir(), "showai-public-catalog");

export function publicTemplate(id: string): ShowDocument {
  throw new Error(
    `Unknown public template: ${id}. Public templates are the builtin folder templates listed by public_catalog_list.`,
  );
}
export const publicCatalogListView = z.enum(["compact", "detailed"]);
export async function publicCatalog(
  input: {
    kind?: "component" | "template";
    query?: string;
    view?: z.infer<typeof publicCatalogListView>;
    limit?: number;
    cursor?: string;
  } = {},
) {
  const components =
    input.kind === "template"
      ? []
      : (
          await new AgentService({
            root: join(tmpdir(), "showai-public-catalog"),
          }).catalogList({
            kind: "component",
            scope: "builtin",
            query: input.query,
          })
        ).items;
  const folders =
    input.kind === "component"
      ? []
      : (
          await new AgentService({ root: publicCatalogHome() }).catalogList({
            kind: "template",
            scope: "builtin",
            query: input.query,
          })
        ).items.filter((item) => folderTemplateIds.has(item.id));
  const items = [...components, ...folders];
  const compact = input.view === "compact";
  const page = catalogPage(items, {
    limit: input.limit,
    cursor: input.cursor,
    key: {
      kind: input.kind,
      query: input.query,
      ...(compact && { view: input.view }),
    },
  });
  return {
    ...page,
    ...(compact && {
      columns: [...(input.kind ? [] : ["kind"]), ...COMPACT_CATALOG_COLUMNS],
      items: page.items.map((item) => [
        ...(input.kind ? [] : [item.kind]),
        ...compactCatalogRow(item),
      ]),
    }),
    requiresLogin: false,
    synchronizationRequired: false,
  };
}
export async function describePublicResource(
  id: string,
  input: {
    kind?: "component" | "template";
    view?: CatalogView;
    file?: string;
    parameterPath?: string;
    parameterOffset?: number;
    parameterLimit?: number;
    objectOffset?: number;
    objectLimit?: number;
    knownHash?: string;
    version?: string;
    integrity?: string;
  } = {},
) {
  if (
    input.view === "parameters" &&
    (input.kind === "template" ||
      (input.kind !== "component" && folderTemplateIds.has(id)))
  )
    throw new Error("Parameter references belong to components.");
  if (folderTemplateIds.has(id) && input.kind !== "component") {
    const template = await getTemplate(publicCatalogHome(), id, undefined, {
      scope: "builtin",
      version: input.version,
      integrity: input.integrity,
    });
    const result = await new AgentService({
      root: publicCatalogHome(),
    }).catalogDescribe(id, {
      kind: "template",
      scope: "builtin",
      version: template.version,
      integrity: template.integrity,
      view: input.view ?? "guide",
    });
    return {
      ...result,
      next: {
        guide: {
          tool: "public_catalog_describe",
          arguments: {
            id,
            kind: "template",
            view: "guide",
            version: template.version,
            integrity: template.integrity,
          },
        },
        source: {
          tool: "public_catalog_describe",
          arguments: {
            id,
            kind: "template",
            view: "source",
            version: template.version,
            integrity: template.integrity,
          },
        },
      },
    };
  }
  if (input.kind === "template") publicTemplate(id);
  return new AgentService({
    root: join(tmpdir(), "showai-public-catalog"),
  }).catalogDescribe(id, {
    kind: "component",
    scope: "builtin",
    version: input.version,
    integrity: input.integrity,
    view: input.view ?? "guide",
    file: input.file,
    parameterPath: input.parameterPath,
    parameterOffset: input.parameterOffset,
    parameterLimit: input.parameterLimit,
    objectOffset: input.objectOffset,
    objectLimit: input.objectLimit,
    knownHash: input.knownHash,
  });
}

export async function renderPresentation(raw: PresentationInput, t3File = false) {
  const input = z.object(presentationSchema).parse(raw);
  if (input.document && input.templateId)
    throw new Error("Provide document or templateId, not both.");
  if (!input.document && !input.templateId)
    throw new Error("Provide a ShowAI document or a public templateId.");
  if (
    input.templateId &&
    !folderTemplateIds.has(input.templateId) &&
    (input.templateIntegrity ||
      (input.templateVersion && input.templateVersion !== "1.0.0"))
  )
    throw new Error(
      "Legacy public presets do not expose a versioned template fingerprint. Read their source and render an explicit document, or select a folder template.",
    );
  let document = input.document
    ? validateDocument(input.document)
    : folderTemplateIds.has(input.templateId!)
      ? await instantiateTemplateRecord(
          publicCatalogHome(),
          await getTemplate(publicCatalogHome(), input.templateId!, undefined, {
            scope: "builtin",
            version: input.templateVersion,
            integrity: input.templateIntegrity,
          }),
        )
      : publicTemplate(input.templateId!);
  if (!input.templateId && (input.templateVersion || input.templateIntegrity))
    throw new Error("Template version/integrity require templateId.");
  if (input.title) document = { ...document, title: input.title };
  const rendered = await renderDocumentArtifacts(document, {
    componentSources: input.componentSources as unknown as
      ComponentSource[] | undefined,
    blockIds: input.blockIds,
  });
  const preview = await inlinePresentation(rendered.inlineHtml);
  const online = await onlinePresentation(rendered.html);
  const compact = await compactPresentation(rendered.inlineHtml);
  return {
    title: rendered.title,
    document: rendered.document,
    html: rendered.html,
    ...(t3File ? { t3ReaderHtml: rendered.inlineHtml } : {}),
    ...preview,
    ...(online ? { online } : {}),
    ...(compact ? { compact } : {}),
    source: rendered.source,
    persistence: { savedToProject: false, synchronized: false },
    bytes: {
      html: Buffer.byteLength(rendered.html),
      inline: preview.inline ? Buffer.byteLength(preview.inline) : null,
      online: online ? Buffer.byteLength(online) : null,
      compact: compact ? Buffer.byteLength(compact) : null,
    },
  };
}

function assertKnownKinds(document: ShowDocument) {
  const knownKinds = new Set([
    "custom",
    ...listBuiltinComponents({ includeLegacy: true }).map((item) => item.kind),
  ]);
  walk(document.content, (node) => {
    if ((node.type === "widget" || node.type === "inlineWidget") && !knownKinds.has(String(node.attrs?.kind)))
      throw new Error(
        `Unknown widget kind '${node.attrs?.kind}' at node '${node.attrs?.id ?? "unnamed"}'. Custom components use attrs.kind='custom' and attrs.data={componentId,version,props}. The component package ID is not a built-in widget kind.`,
      );
  }, { scope: "content" });
}

interface ComponentOrigin {
  componentSources?: ComponentSource[];
  library?: { root: string; projectId?: string };
}

async function renderDocumentArtifacts(
  input: ShowDocument,
  options: ComponentOrigin & {
    blockIds?: string[];
    component?: boolean;
  },
) {
  let document = input;
  assertKnownKinds(document);
  const library = options.componentSources?.length
    ? undefined
    : options.library;
  const home = library
    ? library.root
    : await mkdtemp(join(tmpdir(), "showai-render-"));
  try {
    let projectId = library?.projectId;
    if (!library) {
      projectId = (
        await new FileStore(home).createProject({ name: "Presentation" })
      ).id;
      for (const source of options.componentSources ?? [])
        await saveComponent(home, source, projectId);
    }
    const components = await resolveDocumentComponents(
      home,
      document,
      projectId,
    );
    document = await lockDocumentComponents(home, document, projectId);
    walk(document.content, (node) => {
      if ((node.type === "widget" || node.type === "inlineWidget") && node.attrs?.kind === "custom") {
        const reference = node.attrs.data;
        const component = components.find(
          (item) =>
            item.id === reference.componentId &&
            item.version === reference.version &&
            item.integrity === reference.integrity,
        );
        if (!component)
          throw new Error(
            `Custom component is unavailable: ${reference.componentId}@${reference.version}`,
          );
        assertProps(component.schema, reference.props, component.documentation);
      }
    }, { scope: "content" });
    const html = options.component
      ? undefined
      : await buildPageHtml(document, undefined, components, [], "reading");
    const selected = options.blockIds
      ? selectDocumentBlocks(document, options.blockIds)
      : undefined;
    const inlineHtml = options.component
      ? await buildPageHtml(document, undefined, components, [], "reading", {
          blockIds: (document.content.content ?? []).map(
            (node) => node.attrs?.id as string,
          ),
          chrome: "none",
        })
      : selected
        ? await buildPageHtml(
            selected,
            undefined,
            await resolveDocumentComponents(home, selected, projectId),
            [],
            "reading",
            { blockIds: options.blockIds! },
          )
        : html!;
    return {
      title: document.title,
      document,
      components,
      html: html ?? inlineHtml,
      inlineHtml,
      source: JSON.stringify(
        {
          ...JSON.parse(serializeArtifact(document, components, [], "reading")),
          ...(options.componentSources?.length
            ? { componentSources: options.componentSources }
            : {}),
        },
        null,
        2,
      ),
    };
  } finally {
    if (!library) await rm(home, { recursive: true, force: true });
  }
}

export const SHOW_COMPONENT_LIMIT = 5;
export const SHOW_DELIVERIES = [
  "auto",
  "mcp-app",
  "t3-html",
  "fragment-file",
  "compact",
  "image",
] as const;
const showBlock = z.object({ kind: z.string().min(1), data: object });
const htmlFragment = z.string().refine(value => value.trim().length > 0, "Provide a nonempty HTML fragment.");
const visualInput = z.object({ html: htmlFragment, title: z.string().max(300).optional(), data: object.optional() }).strict();
export const showComponentSchema = {
  html: z.union([
    htmlFragment,
    z.array(z.union([htmlFragment, visualInput])).min(1).max(SHOW_COMPONENT_LIMIT),
  ]).optional().describe("Original HTML/CSS/JS. Optional data is window.showaiData."),
  live: z.boolean().optional().describe("Live catalog view in MCP Apps."),
  kind: z.string().min(1).optional(),
  data: object.optional().describe("Single visual inputs or catalog props."),
  blocks: z.array(showBlock).min(1).max(SHOW_COMPONENT_LIMIT).optional(),
  projectId: z.string().min(1).optional(),
  componentSources: z.array(object).max(SHOW_COMPONENT_LIMIT).optional().describe("Editable source packages."),
  title: z.string().max(300).optional(),
  delivery: z.enum(SHOW_DELIVERIES).optional().describe("auto follows the host."),
  theme: z.enum(["light", "dark"]).optional(),
};
export type ShowComponentInput = z.infer<
  z.ZodObject<typeof showComponentSchema>
>;

export function renderHtmlVisuals(input: ShowComponentInput & { html: NonNullable<ShowComponentInput["html"]> }) {
  if (input.kind !== undefined || input.blocks !== undefined || input.componentSources !== undefined || input.projectId !== undefined || input.live)
    throw new Error("HTML visuals take html, optional data/title and delivery. Use kind/blocks and live separately for catalog components.");
  if (Array.isArray(input.html) && input.data !== undefined)
    throw new Error("For several HTML visuals, supply data on its corresponding item.");
  const visuals = typeof input.html === "string"
    ? [{ html: input.html, data: input.data, title: input.title }]
    : input.html.map(item => typeof item === "string" ? { html: item } : item);
  const inline = htmlVisualFragment(visuals);
  const bytes = Buffer.byteLength(inline);
  assertBytes("HTML conversation visual", bytes, CAPACITY.chatBytes);
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;color-scheme:light dark}</style></head><body>' + inline + '</body></html>';
  return {
    title: input.title ?? "",
    html, inline,
    source: JSON.stringify({ html: visuals }),
    components: visuals.map((item, index) => ({ kind: "html", index: index + 1, title: item.title })),
    bytes: { inline: bytes, html: Buffer.byteLength(html), online: null, compact: null },
    persistence: { savedToProject: false, synchronized: false },
    warnings: [] as string[],
  };
}

export async function renderComponents(
  raw: ShowComponentInput,
  library?: { root: string; projectId?: string },
) {
  const input = z.object(showComponentSchema).parse(raw);
  if (input.blocks && (input.kind || input.data))
    throw new Error("Provide kind/data for one component or blocks, not both.");
  const blocks =
    input.blocks ??
    (input.kind && input.data
      ? [{ kind: input.kind, data: input.data }]
      : undefined);
  if (!blocks)
    throw new Error(
      `Provide kind and data for one component, or blocks for up to ${SHOW_COMPONENT_LIMIT}.`,
    );
  if (blocks.some((block) => block.kind === "page" || block.kind === "board"))
    throw new Error(
      "Page and Board use saved documents. Deliver the saved Page using the installed host adapter, or use page_present for a reading preview.",
    );
  const rendered = await renderDocumentArtifacts(
    blocksDocument(blocks, input.title ?? ""),
    {
      component: true,
      componentSources: input.componentSources as unknown as
        ComponentSource[] | undefined,
      library,
    },
  );
  const preview = await inlinePresentation(rendered.inlineHtml);
  const builtins = listBuiltinComponents({ includeLegacy: true });
  const warnings = blocks.flatMap((block) => {
    const fit = builtins.find((item) => item.kind === block.kind)?.conversation;
    return fit && fit.status !== "ready"
      ? [
          `${block.kind} is ${fit.status} in a conversation column${fit.note ? `: ${fit.note}` : "."}`,
        ]
      : [];
  });
  return {
    warnings,
    title: input.title,
    document: rendered.document,
    components: (rendered.document.content.content ?? []).map((node) => {
      const kind = node.type === "region" ? "region" : String(node.attrs?.kind);
      if (kind !== "custom") return { kind };
      const { componentId, version, integrity } = node.attrs?.data ?? {};
      return { kind, componentId, version, integrity };
    }),
    html: rendered.html,
    ...preview,
    source: rendered.source,
    persistence: { savedToProject: false, synchronized: false },
  };
}

export async function inlinePresentation(html: string, scope: "page" | "selection" = "page"): Promise<{
  inline?: string;
  inlineError?: string;
  reader?: ReaderMode;
  readerReason?: ReaderReason;
}> {
  try {
    return await conversationPreview(html);
  } catch (error) {
    if (
      !(error instanceof CapacityError) ||
      !["Compressed chat preview", "CDN chat preview"].includes(error.kind)
    )
      throw error;
    return {
      inlineError: scope === "selection"
        ? `${error.message} These selected blocks exceed the conversation budget. Share delivery.selection.html or delivery.selection.source, or preview fewer blockIds.`
        : `${error.message} This is the conversation host budget; bundled previews are measured after compression and CDN previews carry page data, embedded images and custom components. The complete HTML and source are available. Select independently readable blockIds. If a single selected node still exceeds the budget, use the complete HTML delivery. Page saving and file export use separate budgets.`,
    };
  }
}

export function inlineReader(preview: {
  inline?: string;
  reader?: ReaderMode;
  readerReason?: ReaderReason;
}) {
  return preview.inline && preview.reader
    ? {
        reader: preview.reader,
        ...(preview.readerReason ? { readerReason: preview.readerReason } : {}),
      }
    : {};
}

export async function compactPresentation(html: string) {
  const urls = await cdnReaderUrls();
  if (!urls) return undefined;
  try {
    return toCdnFragment(html, { readerUrls: urls });
  } catch (error) {
    if (error instanceof CapacityError) return undefined;
    throw error;
  }
}

export async function onlinePresentation(html: string) {
  const urls = await cdnReaderUrls();
  return urls ? toCdnPage(html, { readerUrls: urls }) : undefined;
}

export type SelectionFiles = {
  blockIds: string[];
  html: string;
  source: string;
};
export type PresentationFiles = Omit<
  Awaited<ReturnType<typeof renderPresentation>>,
  "document"
> & {
  selection?: SelectionFiles;
};

export async function writePresentation(
  value: PresentationFiles,
  destination: string,
  overwrite = false,
) {
  const html = resolve(destination);
  if (extname(html).toLowerCase() !== ".html")
    throw new Error("Choose an .html output path.");
  const stem = html.slice(0, -5),
    inline = value.inline ? stem + ".inline.html" : undefined,
    online = value.online ? stem + ".online.html" : undefined,
    compact = value.compact ? stem + ".compact.html" : undefined,
    source = stem + ".showai.json";
  const outputs: [string, string][] = [
    [html, value.html],
    [source, value.source],
    ...(inline ? [[inline, value.inline!] as [string, string]] : []),
    ...(online ? [[online, value.online!] as [string, string]] : []),
    ...(compact ? [[compact, value.compact!] as [string, string]] : []),
  ];
  const selection = value.selection && {
    blockIds: value.selection.blockIds,
    html: stem + ".selection.html",
    source: stem + ".selection.showai.json",
  };
  if (selection && value.selection)
    outputs.push(
      [selection.html, value.selection.html],
      [selection.source, value.selection.source],
    );
  await mkdir(dirname(html), { recursive: true });
  if (!overwrite) {
    const { access } = await import("node:fs/promises");
    for (const [path] of outputs)
      await access(path).then(
        () => {
          throw new Error(`Output already exists: ${path}. Use --overwrite.`);
        },
        (error) => {
          if (error.code !== "ENOENT") throw error;
        },
      );
  }
  for (const [path, contents] of outputs)
    await writeFile(path, contents, {
      flag: overwrite ? "w" : "wx",
      mode: 0o600,
    });
  return {
    title: value.title,
    delivery: {
      html,
      ...(inline ? { inline } : {}),
      ...(online ? { online } : {}),
      ...(compact ? { compact } : {}),
      source,
      ...(selection ? { selection } : {}),
    },
    bytes: value.bytes,
    persistence: value.persistence,
    ...(inline ? { display: inlineReader(value) } : {}),
    ...(value.inlineError ? { inlineError: value.inlineError } : {}),
  };
}
