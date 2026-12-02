import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CAPACITY, CapacityError } from "../../portable/capacity.mjs";
import { CoreError } from "../../core/model";
import { versionedLibrary } from "../../core/library-runtime";
import {
  conversationHandoff,
  hostDisplay,
  mcpFailure,
  mcpSuccess,
  readerToolMeta,
  t3HtmlPreview,
  withConversation,
} from "../presentation-tools";
import { presentPage } from "../page-presentation";
import type { PageReadResult } from "../page-reading";
import { inlineReader } from "../presentation";
import { writeCachedPresentation } from "../presentation-cache";
import { compactData, compactMcpResult } from "../mcp-response";
import type { BoardReadResult } from "../board-reading";
import { assertLocalPath, fileReceipt, inlineOrFile } from "../local-files";
import {
  DIFF_DEFAULT_LIMIT,
  DIFF_MAX_LIMIT,
  pageDiffView,
} from "../page-diff-view";
import { planImport, runImport } from "../import-service";
import { compactPlan, compactReport } from "../import-commands";
import { pick } from "../operations/operation";
import {
  boardRead,
  pageApply,
  pageCreate,
  pageExport,
  pageList,
  pageOperationsSchema,
  pageRead,
  pageSave,
  pageWriteRevision,
} from "../operations/pages";
import { changeSchema, type ToolConnection, type ToolDeclaration } from "./tool";

const boardTuning = {
  tilePixels: true,
  overlapPixels: true,
  maxImages: true,
  pageLimit: true,
  elementLimit: true,
  margin: true,
  imageScope: true,
  theme: true,
} as const;
const operationsSchema = pageOperationsSchema;
const applyShape = {
  ...changeSchema,
  ...pick(pageApply.input, ["pageId", "baseHash", "baseRevision"]),
  operations: operationsSchema.optional(),
  operationsFile: z.string().min(1).optional(),
  datasetBases: pageApply.input.datasetBases,
  response: z.enum(["full", "source", "receipt"]).default("receipt"),
};
const { pageId: _pageId, ...readShape } = pageRead.input;
const { out: _out, overwrite: _overwrite, ...remoteReadShape } = readShape;
const { operationsFile: _operationsFile, ...remoteApplyShape } = applyShape;
function writeRevision({ service, options }: ToolConnection) {
  const versioned =
    options.requirePageRevision ?? !!versionedLibrary(service.store.root);
  return versioned ? pageWriteRevision : pageSave.input.baseRevision;
}

export const pageTools: ToolDeclaration[] = [
  {
    name: "pages_list",
    access: "read",
    operation: pageList,
    description: "List pages with titles, IDs and hashes.",
    input: () => pageList.input,
    run: ({ service, projectId, call }, input) =>
      call(() => pageList.run({ service, projectId }, input)),
  },
  {
    name: "page_read",
    access: "read",
    operation: pageRead,
    description: ({ localFiles }) =>
      `Read Page JSON/image/html. Structured outlines return binding identities and versions. Use blockIds or detail:"full" for bound rows. Capture and inspection follow the installed use-showai Skill.${
        localFiles
          ? " out writes a file."
          : ""
      }`,
    input: ({ localFiles }) => ({
      pageId: pageRead.input.pageId,
      ...(localFiles ? readShape : remoteReadShape),
      capture: z.enum(["full", "viewport"]).optional(),
      scrollToBlockId: z.string().optional(),
      inspect: z.object({ layout: z.literal(true), blockIds: z.array(z.string()).optional() }).strict().optional(),
      response: z.enum(["full", "source", "receipt"]).default("full"),
    }),
    run: ({ service, projectId, call }, { pageId, response, ...readOptions }) =>
      call(async () => {
        const out = (readOptions as { out?: string }).out;
        if (out !== undefined) assertLocalPath(out, "out");
        return pageRead.run(
          { service, projectId },
          { pageId, ...readOptions } as Parameters<typeof pageRead.run>[1],
        );
      }).then(async (result) => {
        if (!("data" in result.structuredContent)) return result;
        const data = result.structuredContent.data as PageReadResult;
        const out = (readOptions as { out?: string }).out;
        if (out !== undefined) {
          const written = data.view === "structured" ? out : (data.path ?? out);
          const receipt: Record<string, unknown> = {
            ...(compactMcpResult(result, "receipt").structuredContent!
              .data as Record<string, unknown>),
            out: await fileReceipt(written),
            ...("metadataPath" in data && data.metadataPath
              ? { metadataPath: data.metadataPath }
              : {}),
          };
          delete receipt.path;
          return {
            ...result,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ ok: true, data: receipt }),
              },
            ],
            structuredContent: { ok: true, data: receipt },
          };
        }
        if (data.view !== "image" || !data.path)
          return compactMcpResult(result, response);
        const png = await readFile(data.path);
        if (png.length > CAPACITY.mcpImageBytes) {
          const error = new CapacityError(
            "MCP PNG image",
            png.length,
            CAPACITY.mcpImageBytes,
          );
          error.message += " Read a smaller blockIds scope or viewport.";
          return mcpFailure(error);
        }
        return {
          ...compactMcpResult(result, response),
          content: [
            ...compactMcpResult(result, response).content,
            {
              type: "image" as const,
              mimeType: "image/png",
              data: png.toString("base64"),
            },
          ],
        };
      }),
  },
  {
    name: "board_read",
    access: "read",
    operation: boardRead,
    description:
      "Read a Board: a full image for small boards, otherwise an overview with overlapping tiles and element/Page indexes. Pass the returned snapshotId with mode tile/region/element/source for details. boardId selects a Board inside a Page.",
    input: () => {
      const shape: Partial<typeof boardRead.input> = { ...boardRead.input };
      for (const key of Object.keys(boardTuning)) delete shape[key as keyof typeof boardTuning];
      return shape as z.ZodRawShape;
    },
    run: ({ service, projectId, call }, input) =>
      call(() =>
        boardRead.run(
          { service, projectId },
          input as Parameters<typeof boardRead.run>[1],
        ),
      ).then(
        async (result) => {
          if (!("data" in result.structuredContent)) return result;
          const data = result.structuredContent.data as BoardReadResult;
          const content: CallToolResult["content"] = [...result.content];
          for (const image of data.images) {
            const png = await readFile(image.path);
            if (png.length > CAPACITY.mcpImageBytes)
              return mcpFailure(
                new CapacityError(
                  "Board PNG image",
                  png.length,
                  CAPACITY.mcpImageBytes,
                ),
              );
            content.push({
              type: "text",
              text: JSON.stringify({
                imageKey: image.imageKey,
                attachmentIndex: image.attachmentIndex,
                pixelSize: image.pixelSize,
              }),
            });
            content.push({
              type: "image",
              mimeType: "image/png",
              data: png.toString("base64"),
            });
          }
          return { ...result, content };
        },
      ),
  },
  {
    name: "page_create",
    access: "write",
    operation: pageCreate,
    hints: { openWorldHint: true },
    description: ({ localFiles }) =>
      `Create a Page or Board. Prefer blocks:[{kind,data}] in reading order, e.g. {kind:"text",data:{format:"markdown",content:"..."}}, and add more with page_apply component.insert.${
        localFiles
          ? " import:{source, importer?, dryRun?} imports a file, folder or zip path into parentId instead (see the installed use-showai import reference)."
          : ""
      }`,
    input: ({ localFiles }) => ({
      ...changeSchema,
      ...(localFiles
        ? {
            import: z
              .object({
                source: z.string().min(1),
                importer: z.string().min(1).optional(),
                dryRun: z.boolean().optional(),
              })
              .optional(),
          }
        : {}),
      ...pageCreate.input,
    }),
    run: (
      { service, projectId, call, withOpenLink },
      {
        title,
        kind,
        parentId,
        blocks,
        document,
        components,
        remoteComponents,
        import: importInput,
        ...metadata
      },
    ) =>
      call(async () => {
        if (importInput) {
          if (title ?? kind ?? blocks ?? document ?? components ?? remoteComponents)
            throw new CoreError(
              "INVALID_DATA",
              "import creates its own pages; pass only parentId with it.",
            );
          assertLocalPath(importInput.source, "import.source");
          const target = { projectId, parentId: parentId ?? null };
          const options = { importer: importInput.importer };
          return importInput.dryRun
            ? compactPlan(
                await planImport(service, { path: importInput.source }, target, options),
              )
            : compactReport(
                await runImport(service, { path: importInput.source }, target, options),
              );
        }
        return withOpenLink(
          await pageCreate.run(
            { service, projectId },
            { title, kind, parentId, blocks, document, components, remoteComponents },
          ),
        );
      }, metadata),
  },
  {
    name: "page_save",
    access: "write",
    operation: pageSave,
    hints: { openWorldHint: true },
    description:
      'Save the full Page with baseHash and baseRevision from the same read (file libraries need only baseHash). Use the returned pageId/hash/revision. response:"source" adds the document.',
    input: (connection) => ({
      ...changeSchema,
      ...pageSave.input,
      baseRevision: writeRevision(connection),
      response: z.enum(["full", "source", "receipt"]).default("receipt"),
    }),
    run: (
      { service, projectId, call, withOpenLink },
      {
        pageId,
        document,
        baseHash,
        baseRevision,
        response,
        components,
        remoteComponents,
        ...metadata
      },
    ) =>
      call(
        async () =>
          compactData(
            await withOpenLink(
              await pageSave.run(
                { service, projectId },
                {
                  pageId,
                  document,
                  baseHash,
                  baseRevision,
                  components,
                  remoteComponents,
                },
              ),
            ),
            response,
          ),
        metadata,
      ),
  },
  {
    name: "page_apply",
    access: "write",
    operation: pageApply,
    description: ({ localFiles }) =>
      `Edit by stable block ID with baseHash and baseRevision from the same read (file libraries need only baseHash). Insert with {type:"component.insert",kind,data,parentId?,afterId?}, edit with {type:"component.props.set",blockId,props} or switch versions with {type:"component.ref.set",blockId,version,integrity,componentId?} (keeps ID and props). Comment with {type:"comment",text,blockId?,quote?} or {type:"comment",threadId,text?,resolved?}. See the use-showai authoring reference. Use the returned pageId/hash/revision. changedBlocks.added lists new IDs. response:"source" adds the document.${
        localFiles ? " operationsFile reads a JSON array." : ""
      }`,
    input: (connection) => ({
      ...(connection.localFiles ? applyShape : { ...remoteApplyShape, operations: operationsSchema }),
      baseRevision: writeRevision(connection),
    }),
    run: (
      { service, projectId, call, localFiles, withOpenLink },
      {
        pageId,
        baseHash,
        baseRevision,
        operations,
        operationsFile,
        datasetBases,
        response,
        ...metadata
      },
    ) =>
      call(async () => {
        const list = await inlineOrFile({
          inline: operations as Record<string, unknown>[] | undefined,
          inlineName: "operations",
          file: operationsFile,
          fileName: "operationsFile",
          limitBytes: CAPACITY.authoringRequestBytes,
          required: true,
          localFiles,
        });
        const parsed = operationsSchema.safeParse(list);
        if (!parsed.success)
          throw new CoreError(
            "INVALID_DATA",
            `${operationsFile ? `operationsFile ${String(operationsFile)}` : "operations"} must be an array of at most 1000 operation objects: ${parsed.error.issues
              .slice(0, 5)
              .map(
                (issue) =>
                  `${issue.path.length ? `[${issue.path.join("].[")}]` : "value"} ${issue.message}`,
              )
              .join("; ")}`,
          );
        return compactData(
          await withOpenLink(
            await pageApply.run(
              { service, projectId },
              { pageId, baseHash, baseRevision, operations: parsed.data, datasetBases },
            ),
          ),
          response,
        );
      }, metadata),
  },
  {
    name: "page_diff",
    access: "read",
    description: ({ localFiles }) =>
      `Compare a Page with an earlier read hash or revision: one entry per record-level change (lists of records by id), long values summarized, paged with offset/nextOffset; blockIds narrows it.${
        localFiles ? " out writes every entry unabridged to a JSON file." : ""
      }`,
    input: ({ localFiles }) => ({
      pageId: z.string(),
      sinceHash: z.string().min(1),
      blockIds: z.array(z.string().min(1)).min(1).max(200).optional(),
      offset: z.number().int().nonnegative().optional(),
      limit: z.number().int().min(1).max(DIFF_MAX_LIMIT).optional(),
      ...(localFiles
        ? {
            out: z.string().min(1).optional(),
            overwrite: z.boolean().optional(),
          }
        : {}),
    }),
    run: (
      { service, projectId, call },
      { pageId, sinceHash, blockIds, offset, limit, out, overwrite },
    ) =>
      call(async () => {
        if (out !== undefined) assertLocalPath(out, "out");
        const { diff, entries, current } = await service.diffPageEntries(
          projectId,
          pageId,
          sinceHash,
        );
        if (out === undefined)
          return pageDiffView(diff, entries, {
            blockIds,
            offset,
            limit: limit ?? DIFF_DEFAULT_LIMIT,
            current,
          });
        const full = pageDiffView(diff, entries, {
          blockIds,
          limit: Number.MAX_SAFE_INTEGER,
          full: true,
          current,
        });
        await writeFile(String(out), JSON.stringify(full, null, 2), {
          flag: overwrite ? "w" : "wx",
        }).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "EEXIST")
            throw new CoreError(
              "INVALID_PATH",
              `out ${String(out)} already exists. Choose another path or pass overwrite:true.`,
            );
          throw error;
        });
        const { changes: _changes, ...receipt } = full;
        return {
          ...receipt,
          nextOffset: null,
          out: await fileReceipt(String(out)),
        };
      }),
  },
  {
    name: "page_export",
    access: "write",
    operation: pageExport,
    description:
      "Export a Page as HTML, an inline conversation fragment or a static site at out; blockIds exports part of it. Files of this device (or data computed from them) return CONFIRMATION_REQUIRED with details.packaging (items, sizes, choices); repeat with packaging {itemId: choice} after the person decides.",
    input: () =>
      pick(pageExport.input, [
        "pageId",
        "blockIds",
        "format",
        "presentation",
        "components",
        "reader",
        "out",
        "overwrite",
        "packaging",
        "externalData",
      ]),
    run: (
      { service, projectId, call },
      {
        pageId,
        blockIds,
        format,
        components,
        reader,
        out,
        overwrite,
        presentation,
        packaging,
        externalData,
      },
    ) =>
      call(() =>
        pageExport.run({ service, projectId }, {
          pageId,
          blockIds,
          format,
          components,
          reader,
          out,
          overwrite,
          presentation,
          packaging,
          externalData,
        }),
      ),
  },
];

export const pagePresentTool: ToolDeclaration = {
  name: "page_present",
  access: "read",
  meta: readerToolMeta,
  description:
    "Present a saved Page. delivery.html and delivery.source always contain the full Page. With blockIds the inline preview shows the selected blocks; use delivery.selection.html or delivery.selection.source to share only them. display.reader identifies the preview reader. externalSnapshots lists embedded external data; get the person's agreement before sharing those files.",
  input: () => ({
    pageId: z.string().min(1),
    blockIds: z.array(z.string().min(1)).min(1).optional(),
    delivery: z.literal("t3-html").optional(),
  }),
  async run({ service, projectId, options, withOpenLink }, { pageId, blockIds, delivery: requested }) {
    try {
      const display = options.presentation?.hostDisplay ?? hostDisplay();
      const t3 = requested === "t3-html" || display === "t3-html";
      const local = options.presentation?.transport !== "http";
      const value = await presentPage({
        root: service.store.root,
        projectId,
        pageId,
        blockIds,
        t3File: t3 && local,
      });
      const files = options.storeProjectPresentation
        ? await options.storeProjectPresentation(value)
        : (
            await writeCachedPresentation(
              service.store.root,
              value,
              options.presentationDirectory,
            )
          ).delivery;
      const previewScope = blockIds ? "selected-blocks" : "full-page";
      const delivery = {
        ...files,
        scopes: {
          html: "full-page",
          source: "full-page",
          ...(files.online && { online: "full-page" }),
          ...(files.inline && { inline: previewScope }),
          ...(files.compact && { compact: previewScope }),
          ...(files.selection && { selection: "selected-blocks" }),
        },
      };
      const location = (await withOpenLink({}, value.pageId)) as {
        projectName?: string;
        openUrl?: string;
      };
      const previewDirectory = local
        ? options.presentationDirectory ?? join(service.store.root, "local", "agent-previews")
        : undefined;
      const conversation = t3
        ? await t3HtmlPreview(value.inline, previewDirectory, value.t3ReaderHtml, blockIds ? "delivery.selection.html for these blocks" : undefined)
        : conversationHandoff(value.compact, blockIds, display, "page_present", !!value.online);
      return {
        ...mcpSuccess({
          title: value.title,
          pageId: value.pageId,
          projectId,
          ...location,
          hash: value.hash,
          revision: value.revision,
          delivery,
          bytes: value.bytes,
          persistence: value.persistence,
          synchronization: { state: "not_checked" },
          display: {
            resourceAttached: true,
            inlineAvailable: !!value.inline,
            ...inlineReader(value),
            onlineAvailable: !!value.online,
            compactAvailable: !!value.compact,
            fullPageAvailable: true,
            previewScope,
            ...(blockIds ? { note: "Share delivery.selection.html or delivery.selection.source for these blocks. delivery.html, delivery.source and any delivery.online contain the full Page." } : {}),
            ...(blockIds ? { blockIds } : {}),
          },
          ...(value.inlineError ? { inlineError: value.inlineError } : {}),
          ...withConversation(conversation),
          ...(value.externalSnapshots
            ? { externalSnapshots: value.externalSnapshots }
            : {}),
        }),
        _meta: {
          showai: {
            inline: value.inline,
            inlineError: value.inlineError,
            delivery,
          },
        },
      };
    } catch (error) {
      return mcpFailure(error);
    }
  },
};
