import { CoreError, type PageRecord } from "../core/model";
import { FileStore } from "../core/store";
import { pageLink } from "../document/page-link.mjs";
import {
  remapRetainedConflict,
  type RetainedPageCopy,
} from "../sync/conflict-retention";
import type { RemoteWorkspaceContext } from "./mcp-workspace";

type PageWriteResult = Pick<
  PageRecord,
  "hash" | "revision" | "retainedSyncConflicts"
> & {
  pageId?: string;
  document?: PageRecord["document"];
};

/** Resolve the write against the records from its upload, while the replica is still serialized. */
export async function synchronizedPageResult(
  context: RemoteWorkspaceContext,
  remoteId: string,
  data: PageWriteResult,
  retained: RetainedPageCopy[],
) {
  const projectId = context.projectId;
  let pageId = data.pageId ?? data.document?.id;
  if (!pageId) throw new CoreError("INVALID_DATA", "Missing saved page ID.");
  let writtenHash = data.hash;
  const conflicts = new Map(
    (data.retainedSyncConflicts ?? []).map((record) => [record.id, record]),
  );
  for (const copy of retained) {
    if (
      copy.record.originalPath !== `projects/${projectId}/pages/${pageId}.json`
    )
      continue;
    if (copy.inputHash !== writtenHash)
      throw new CoreError(
        "CONFLICT",
        "The synchronized conflict has no copy matching this page write.",
      );
    pageId = copy.pageId;
    writtenHash = copy.savedHash;
    conflicts.set(
      copy.record.id,
      remapRetainedConflict(copy.record, projectId, remoteId),
    );
  }
  const current = await new FileStore(context.root).readPage(projectId, pageId);
  return {
    ...data,
    projectId: remoteId,
    pageId,
    title: current.document.title,
    openUrl: pageLink({ projectId: remoteId, pageId }),
    hash: current.hash,
    revision: current.revision,
    ...(data.document ? { document: current.document } : {}),
    ...(conflicts.size
      ? {
          retainedSyncConflicts: [...conflicts.values()].map((record) => ({
            ...record,
            ...(record.originalPageId
              ? {
                  originalOpenUrl: pageLink({
                    projectId: remoteId,
                    pageId: record.originalPageId,
                  }),
                }
              : {}),
          })),
        }
      : {}),
  };
}
