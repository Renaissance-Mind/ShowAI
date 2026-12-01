import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { parseArtifact, serializeArtifact } from "../portable/validation.mjs";
import { readerBindingPath } from "../core/archived-reader";
import { CoreError } from "../core/model";
import { documentHash } from "../core/diff";
import { canonicalJson } from "../core/canonical";
import { translator } from "../i18n";
import syncEngineMessages from "../i18n/messages/syncEngine";
import type { ShowDocument } from "../types";
import type { FileConflict } from "./transfer";

export interface ConflictSource {
  account: string;
  deviceId: string;
  revision: string | null;
  baseRevision?: string;
  label?: string;
}
export interface RetainedConflict {
  format: "showai-retained-sync-conflict";
  version: 1;
  id: string;
  at: string;
  originalPath: string;
  originalPageId?: string;
  variants: {
    source: ConflictSource;
    pageId: string;
    title: string;
    path: string;
    deleted: boolean;
    hash: string | null;
  }[];
}
export interface RetainedPageCopy {
  record: RetainedConflict;
  pageId: string;
  inputHash: string;
  savedHash: string;
}
export function remapRetainedConflict(
  record: RetainedConflict,
  from: string,
  to: string,
): RetainedConflict {
  if (from === to) return record;
  const remap = (path: string) =>
    path.replace(`projects/${from}/`, `projects/${to}/`);
  return {
    ...record,
    originalPath: remap(record.originalPath),
    variants: record.variants.map((variant) => ({
      ...variant,
      path: remap(variant.path),
    })),
  };
}
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const t = translator(syncEngineMessages);
const uuid = (seed: string) => {
  const value = hash(seed);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-5${value.slice(13, 16)}-a${value.slice(17, 20)}-${value.slice(20, 32)}`;
};
function label(source: ConflictSource) {
  return `${source.account} · 设备 ${source.deviceId === "unknown" ? "未知" : source.deviceId.slice(0, 8)}${source.label ? ` · ${source.label}` : ""}`; // i18n-exempt: label written into retained conflict pages
}
function note(id: string, title: string, text: string): ShowDocument {
  return {
    id,
    title,
    icon: "",
    cover: "none",
    parentId: null,
    favorite: false,
    archived: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    content: {
      type: "surface",
      attrs: { id: uuid(id + ":surface"), kind: "page", name: "Page" },
      content: [
        {
          type: "paragraph",
          attrs: { id: uuid(id + ":paragraph") },
          content: [{ type: "text", text }],
        },
      ],
    },
    comments: [],
  };
}
function retainedInputs(record: RetainedConflict) {
  return canonicalJson([
    record.originalPath,
    record.originalPageId,
    record.variants.map(({ pageId, path, deleted, hash }) => [
      pageId,
      path,
      deleted,
      hash,
    ]),
  ]);
}
export function retainSyncConflicts(
  input: {
    projectId: string;
    files: Map<string, Buffer>;
    conflicts: FileConflict[];
    localFiles: Map<string, Buffer>;
    remoteFiles: Map<string, Buffer>;
    local: ConflictSource;
    remote: ConflictSource;
  },
  receiptSide: "local" | "remote" = "local",
) {
  const files = new Map(input.files),
    records: RetainedConflict[] = [],
    pageCopies: RetainedPageCopy[] = [];
  const prefix = `projects/${input.projectId}/`;
  const prior = [...input.remoteFiles]
    .filter(
      ([path]) =>
        path.startsWith(prefix + "conflicts/") && path.endsWith("/record.json"),
    )
    .map(([, bytes]) => JSON.parse(bytes.toString()) as RetainedConflict);
  for (const conflict of input.conflicts) {
    const archive =
      conflict.path.startsWith(prefix) &&
      /^conflicts\/([a-f0-9]{64})\/(record\.json|(?:local|remote)\.input)$/.exec(
        conflict.path.slice(prefix.length),
      );
    if (archive) {
      const local = input.localFiles.get(conflict.path);
      const remote = input.remoteFiles.get(conflict.path);
      if (local && remote && !local.equals(remote)) {
        if (archive[2] !== "record.json")
          throw new CoreError("INVALID_DATA", t("cache.retainedCorrupt"));
        const one = JSON.parse(local.toString()) as RetainedConflict;
        const two = JSON.parse(remote.toString()) as RetainedConflict;
        if (
          one.format !== "showai-retained-sync-conflict" ||
          two.format !== one.format ||
          one.version !== 1 ||
          two.version !== one.version ||
          one.id !== archive[1] ||
          two.id !== archive[1] ||
          !Array.isArray(one.variants) ||
          one.variants.length !== 2 ||
          !Array.isArray(two.variants) ||
          two.variants.length !== 2 ||
          retainedInputs(one) !== retainedInputs(two)
        )
          throw new CoreError("INVALID_DATA", t("cache.retainedCorrupt"));
      }
      const retained = remote ?? local;
      if (retained) files.set(conflict.path, retained);
      continue;
    }
    const localBytes =
      conflict.local === null ? null : Buffer.from(conflict.local, "base64");
    const localHash = localBytes && hash(localBytes);
    const existing = prior.find(
      (record) =>
        record.originalPath === conflict.path &&
        record.variants.some((variant) => variant.hash === localHash),
    );
    if (existing) {
      const bytes = (
        receiptSide === "local" ? input.localFiles : input.remoteFiles
      ).get(conflict.path);
      if (existing.originalPageId && bytes) {
        const digest = hash(bytes);
        const variant = existing.variants.find((item) => item.hash === digest);
        if (variant) {
          const { document } = parseArtifact(JSON.parse(bytes.toString()));
          pageCopies.push({
            record: existing,
            pageId: variant.pageId,
            inputHash: documentHash(document),
            savedHash: documentHash({
              ...document,
              id: variant.pageId,
              title: variant.title,
            }),
          });
        }
      }
      const remote = input.remoteFiles.get(conflict.path);
      if (remote) files.set(conflict.path, remote);
      else files.delete(conflict.path);
      continue;
    }
    const id = hash(
      JSON.stringify([conflict.path, conflict.local, conflict.remote]),
    );
    const root = `${prefix}conflicts/${id}/`;
    const originalPageId = conflict.path.match(
      /^projects\/[^/]+\/pages\/([^/]+)\.json$/,
    )?.[1];
    const record: RetainedConflict = {
      format: "showai-retained-sync-conflict",
      version: 1,
      id,
      at: new Date().toISOString(),
      originalPath: conflict.path,
      originalPageId,
      variants: [],
    };
    for (const side of ["remote", "local"] as const) {
      const encoded = conflict[side],
        bytes = encoded === null ? null : Buffer.from(encoded, "base64");
      const source = input[side];
      const preservedPath = `${root}${side}.input`;
      if (bytes) files.set(preservedPath, bytes);
      const pageId =
        originalPageId && side === "remote"
          ? originalPageId
          : uuid(`${id}:${side}`);
      const original =
        originalPageId && bytes
          ? parseArtifact(JSON.parse(bytes.toString())).document
          : null;
      const name = original?.title || conflict.path.split("/").at(-1)!;
      const title = `${name}（来源：${label(source)}${bytes ? "" : "，已删除"}）`; // i18n-exempt: retained conflict page title saved into the project
      const document = original
        ? { ...original, id: pageId, title }
        : note(
            pageId,
            title,
            `${conflict.fields?.length ? `共享数据中的以下字段在两处被改成了不同的值，当前保留另一来源的值；其余修改已合并：${conflict.fields.join("、")}\n` : ""}${bytes ? "此文件的合并失败，原始内容已完整保留。" : "此来源删除了文件；另一来源的修改也已保留。"}\n原文件：${conflict.path}\n来源：${label(source)}\n来源版本：${source.revision ?? "未知"}\n记录：${root}record.json\n${bytes ? `原始内容：${preservedPath}` : ""}`, // i18n-exempt: retained conflict note saved into the project
          );
      const path = `${prefix}pages/${pageId}.json`;
      files.set(path, Buffer.from(serializeArtifact(document) + "\n"));
      if (originalPageId && bytes) {
        const binding = input[
          (side + "Files") as "localFiles" | "remoteFiles"
        ].get(readerBindingPath(conflict.path));
        if (binding) files.set(readerBindingPath(path), binding);
      }
      record.variants.push({
        source,
        pageId,
        title,
        path: preservedPath,
        deleted: bytes === null,
        hash: bytes && hash(bytes),
      });
      if (original && side === receiptSide)
        pageCopies.push({
          record,
          pageId,
          inputHash: documentHash(original),
          savedHash: documentHash(document),
        });
    }
    if (!originalPageId && !conflict.fields) {
      const remote = input.remoteFiles.get(conflict.path);
      if (remote) files.set(conflict.path, remote);
      else files.delete(conflict.path);
    }
    files.set(
      root + "record.json",
      Buffer.from(JSON.stringify(record, null, 2) + "\n"),
    );
    records.push(record);
  }
  return { files, records, pageCopies };
}
