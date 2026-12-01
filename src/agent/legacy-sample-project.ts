import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ShowDocument } from "../types";
import type { HistoryEntry } from "../core/history-model";
import { readLibraryBytes, safeLibraryPath } from "../core/library-files";
import { versionedLibrary } from "../core/library-runtime";
import { FileStore } from "../core/store";
import { CoreError } from "../core/model";
import { translator } from "../i18n";
import messages from "../i18n/messages/onboarding";

export const seedMessage = "Create sample project";
type Sample = { key: string; document: ShowDocument };

function isSeed(entry: HistoryEntry) {
  return (
    entry.actor.kind === "system" &&
    entry.channel === "system" &&
    entry.message === seedMessage
  );
}

async function* previousChanges(
  root: string,
  current?: HistoryEntry,
): AsyncGenerator<HistoryEntry> {
  if (current) yield current;
  const directory = await safeLibraryPath(
    root,
    join(root, "local", "receipts"),
  );
  const names = await readdir(directory).catch(
    (reason: NodeJS.ErrnoException) => {
      if (reason.code === "ENOENT") return [];
      throw reason;
    },
  );
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const bytes = await readLibraryBytes(root, join(directory, name));
    if (bytes) yield JSON.parse(bytes.toString());
  }
}

// The pre-receipt workbench wrote the bundled pages in this order in one transaction.
function fromReceipt(entry: HistoryEntry, samples: Sample[]) {
  if (!isSeed(entry)) return;
  const project = entry.resources.find((item) => item.kind === "project");
  if (!project) return;
  const keys = samples.map((sample) => sample.key);
  const bundled = ["foldable", "attention", "kyoto"];
  const order =
    bundled.length === keys.length && bundled.every((key) => keys.includes(key))
      ? bundled
      : keys.reverse();
  const pages = entry.resources.filter(
    (item) => item.kind === "page" && item.projectId === project.id,
  );
  if (pages.length > order.length)
    throw new Error(
      "The original seed contains more pages than the supplied samples.",
    );
  return {
    projectId: project.id,
    pages: new Map(pages.map((page, i) => [order[i], page.id])),
    fillMissing: true,
  };
}

function blockIds(document: ShowDocument) {
  return (document.content.content ?? []).flatMap((node) =>
    typeof node.attrs?.id === "string" ? [node.attrs.id] : [],
  );
}

// Current resource revisions retain the writer, even when maintenance removed the full receipt.
// Only surviving original pages can be identified here. A missing page may have been purged.
async function fromResources(
  root: string,
  projectId: string,
  writtenAt: string,
  samples: Sample[],
) {
  const store = new FileStore(root);
  const pages = new Map<string, string>();
  const [project] = await store.listProjects({
    projectIds: [projectId],
    includeArchived: true,
  });
  if (!project) return { projectId, pages, fillMissing: false };
  const sources = samples.map(({ key, document }) => ({
    key,
    document,
    ids: new Set(blockIds(document)),
  }));
  const ambiguous = new Set<string>();
  const saved = await store.listPages(
    projectId,
    { includeArchived: true },
    project,
  );
  for (const page of saved.filter((page) => page.createdAt <= writtenAt)) {
    const { document } = await store.readPage(projectId, page.id, {
      checkpoint: false,
    });
    const ids = blockIds(document);
    let matches = sources.filter((source) =>
      ids.some((id) => source.ids.has(id)),
    );
    if (!matches.length)
      matches = sources.filter(
        (source) =>
          source.document.title === document.title &&
          source.document.icon === document.icon,
      );
    if (matches.length !== 1) continue;
    const key = matches[0].key;
    if (pages.has(key)) ambiguous.add(key);
    pages.set(key, page.id);
  }
  for (const key of ambiguous) pages.delete(key);
  return { projectId, pages, fillMissing: false };
}

export async function readLegacySampleProject(
  root: string,
  samples: Sample[],
  startedAt?: string,
) {
  const library = versionedLibrary(root);
  const head = await library?.head();
  const current = library && head ? await library.entryAt(head) : undefined;
  const entries = new Map<string, Pick<HistoryEntry, "at" | "parents">>();
  for await (const entry of previousChanges(root, current)) {
    const identified = fromReceipt(entry, samples);
    if (identified) return identified;
    entries.set(entry.revision, { at: entry.at, parents: entry.parents });
  }
  if (!library || !head || !current || (startedAt && current.at < startedAt))
    return;
  const paths = (await library.treeFiles(head))
    .map((file) => file.path)
    .filter((path) =>
      /^projects\/[^/]+\/(project\.json$|pages\/[^/]+\.json$|packages\/components\/)/.test(
        path,
      ),
    );
  for (const [path, revision] of await library.resourceRevisions(paths, head)) {
    if (!revision || entries.has(revision)) continue;
    const entry = await library.entryAt(revision);
    if (isSeed(entry))
      return fromResources(root, path.split("/")[1], entry.at, samples);
    entries.set(revision, { at: entry.at, parents: entry.parents });
  }
  // A missing revision after the old marker leaves prior creation or deletion unknowable.
  let link: Pick<HistoryEntry, "at" | "parents"> = current;
  while (link.parents.length && (!startedAt || link.at >= startedAt)) {
    const parent = link.parents[0];
    const cached = entries.get(parent);
    if (cached) {
      link = cached;
      continue;
    }
    const entry = await library.entryAt(parent).catch((reason) => {
      if (reason instanceof CoreError && reason.code === "NOT_FOUND")
        throw new CoreError(
          "CONFLICT",
          translator(messages)("samples.missingHistory"),
        );
      throw reason;
    });
    if (isSeed(entry)) {
      const projectId = entry.resources.find(
        (item) => item.projectId,
      )?.projectId;
      if (projectId) return fromResources(root, projectId, entry.at, samples);
    }
    link = entry;
  }
}
