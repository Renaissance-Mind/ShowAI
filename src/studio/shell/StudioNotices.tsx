import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronUp, X } from "../../ui/icons";
import { desktop } from "../../host/bridge";
import { getLocale } from "../../i18n";
import { useLocale, useTranslator } from "../../i18n/react";
import commonMessages from "../../i18n/messages/common";
import errorMessages from "../../i18n/messages/errors";
import pageSessionMessages from "../../i18n/messages/pageSession";
import studioMessages from "../../i18n/messages/studio";
import syncMessages from "../../i18n/messages/sync";
import {
  NoticeCard,
  NoticeStack,
  ProblemNotice,
  bindProblemActions,
  describeError,
  revealLabel,
} from "../../problems";
import {
  SaveFailureBanner,
  registerSaveBannerOpener,
} from "../SaveProblem";
import { largestBlock } from "../save-problem";
import { ExternalChangeNotice, locateBlocks } from "../ExternalChangeNotice";
import { authorName } from "../external-change";
import {
  describeExpiredConnection,
  formatQuotedNames,
  type ExpiredConnectionItem,
} from "../useSyncOverview";
import {
  collectStudioNoticeMeta,
  computeNoticeVisibility,
  useSyncNoticeCenter,
} from "./useNoticeCenter";
import type { StudioFeedback } from "./useStudioFeedback";
import type { LibraryState } from "./useLibraryState";
import type { RouteState } from "./useRouteState";
import type { DialogControl } from "./useDialogState";
import type { DirectoryState } from "./useDirectory";
import type { StudioRouter } from "./useStudioRouter";
import type { PageActions } from "./usePageActions";
import type { PageState } from "./types";

export const STUDIO_NOTICE_CENTER_ID = "studio-notice-center";

export function useExternalChangeCount({
  available,
  dialogOpen,
  home,
}: {
  available: boolean;
  dialogOpen: boolean;
  home: string | undefined;
}) {
  const [externalChangeCount, setExternalChangeCount] = useState(0);
  useEffect(() => {
    if (!available || dialogOpen) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      void desktop.invoke<unknown[]>("workspace:conflicts").then(
        (items) => {
          if (active) setExternalChangeCount(items.length);
        },
        (error) => console.error("Could not read external file changes", error),
      );
    load();
    const unsubscribe = desktop.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(load, 600);
    });
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("focus", load);
    };
  }, [available, dialogOpen, home]);
  return externalChangeCount;
}

function ExpandableItemList({
  items,
}: {
  items: readonly { key: string; label: string; onSelect: () => void }[];
}) {
  const t = useTranslator(studioMessages);
  const [expanded, setExpanded] = useState(false);
  if (items.length <= 1) return null;
  const collapsible = items.length > 2;
  const shown = collapsible && !expanded ? items.slice(0, 2) : items;
  return (
    <div className="notice-expand">
      <div className="notice-item-list">
        {shown.map((item) => (
          <button
            key={item.key}
            type="button"
            className="notice-item-button"
            onClick={item.onSelect}
          >
            <span>{item.label}</span>
            <ArrowUpRight size={13} aria-hidden />
          </button>
        ))}
      </div>
      {collapsible && (
        <button
          type="button"
          className="notice-expand-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? (
            <ChevronUp size={13} aria-hidden />
          ) : (
            <ChevronDown size={13} aria-hidden />
          )}
          <span>
            {expanded
              ? t("showLessItems")
              : t("showMoreItems", { count: items.length })}
          </span>
        </button>
      )}
    </div>
  );
}

function ExpiredSyncNotice({
  entry,
  projects,
  syncOverview,
  onSignIn,
  onHide,
}: {
  entry: ExpiredConnectionItem;
  projects: LibraryState["projects"];
  syncOverview: LibraryState["syncOverview"];
  onSignIn: () => void;
  onHide: () => void;
  "data-priority"?: number;
}) {
  const ts = useTranslator(syncMessages);
  const te = useTranslator(errorMessages);
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const summary = useMemo(
    () =>
      describeExpiredConnection(
        entry,
        projects,
        syncOverview.projectMeta,
        syncOverview.hiddenProjectIds,
      ),
    [
      entry,
      projects,
      syncOverview.hiddenProjectIds,
      syncOverview.projectMeta,
    ],
  );
  const quotedPreview = formatQuotedNames(summary.previewNames, locale);
  const summaryText =
    summary.previewNames.length === 0
      ? ts("loginExpired.summaryCount", { count: summary.totalCount })
      : summary.totalCount > summary.previewNames.length
        ? ts("loginExpired.summaryMany", {
            names: quotedPreview,
            count: summary.totalCount,
          })
        : ts("loginExpired.summaryNamed", { names: quotedPreview });

  return (
    <NoticeCard
      tone="warning"
      role="alert"
      category={te("category.sync")}
      title={ts("loginExpired.title")}
      meta={summary.accountLabel || undefined}
      summary={summaryText}
      safety={ts("loginExpired.safety")}
      onDismiss={onHide}
      dismissLabel={te("hideNotice")}
      actions={[
        {
          label: ts("loginExpired.action"),
          primary: true,
          onSelect: onSignIn,
        },
        {
          label: ts("loginExpired.later"),
          onSelect: onHide,
        },
      ]}
    >
      {summary.expandable && (
        <div className="notice-expand">
          <button
            type="button"
            className="notice-expand-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (
              <ChevronUp size={13} aria-hidden />
            ) : (
              <ChevronDown size={13} aria-hidden />
            )}
            <span>
              {expanded
                ? ts("loginExpired.hideProjects")
                : ts("loginExpired.showProjects", {
                    count: summary.totalCount,
                  })}
            </span>
          </button>
          {expanded && (
            <div className="notice-expand-box">
              {summary.activeNames.length > 0 && (
                <div className="notice-chip-list">
                  {summary.activeNames.map((name, index) => (
                    <span
                      key={`active-${index}-${name}`}
                      className="notice-chip"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              )}
              {summary.inactiveNames.length > 0 && (
                <>
                  <span className="notice-expand-group-label">
                    {ts("loginExpired.archivedOrHidden", {
                      count: summary.inactiveNames.length,
                    })}
                  </span>
                  <div className="notice-chip-list">
                    {summary.inactiveNames.map((name, index) => (
                      <span
                        key={`inactive-${index}-${name}`}
                        className="notice-chip is-muted"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </>
              )}
              {summary.unnamedCount > 0 && (
                <span className="notice-expand-note">
                  {ts("loginExpired.otherUnlisted", {
                    count: summary.unnamedCount,
                  })}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </NoticeCard>
  );
}

export function StudioNotices({
  feedback: { problemQueue, noticeCenter, setNotice, report, action },
  library,
  route,
  dialogs: { setDialog },
  directory,
  router: { navigate, openPage, locateAssistantTarget },
  pageActions: { runSaveLocalCopy, keepDraftAsCopy },
  page,
  externalChange,
}: {
  feedback: StudioFeedback;
  library: LibraryState;
  route: RouteState;
  dialogs: DialogControl;
  directory: DirectoryState;
  router: StudioRouter;
  pageActions: PageActions;
  page: PageState;
  externalChange: PageState["externalChange"] | undefined;
}) {
  const {
    info,
    capabilities,
    projects,
    unreadableProjects,
    dismissedUnreadable,
    setDismissedUnreadable,
    syncOverview,
  } = library;
  const {
    view,
    selectedProject,
    settingsSection,
    setSettingsSection,
    setSyncRequest,
    catalogScrollRef,
  } = route;
  const { syncReadOnly, project } = directory;

  const t = useTranslator(studioMessages);
  const ts = useTranslator(syncMessages);
  const te = useTranslator(errorMessages);
  const tps = useTranslator(pageSessionMessages);

  const descriptors = useMemo(
    () =>
      collectStudioNoticeMeta({
        problems: problemQueue.problems,
        library,
        route,
        directory,
        page,
      }),
    [directory, library, page, problemQueue.problems, route],
  );
  const expiredIds = useMemo(
    () => syncOverview.expired.map((item) => item.connectionId),
    [syncOverview.expired],
  );
  useSyncNoticeCenter(noticeCenter, descriptors, syncOverview.loaded, expiredIds);

  const hasSaveError = view === "page" && Boolean(page.error);
  const saveNoticeKey =
    page.status === "conflict" ? "save:conflict" : "save:failure";
  const openNoticeCenter = noticeCenter.open;
  useEffect(() => {
    if (!hasSaveError) return;
    return registerSaveBannerOpener(() => openNoticeCenter(saveNoticeKey));
  }, [hasSaveError, openNoticeCenter, saveNoticeKey]);

  const visibility = computeNoticeVisibility(descriptors, noticeCenter);
  const isVisible = (key: string) => visibility.visibleKeys.has(key);

  const openLibrarySpace = capabilities.manageLibrary
    ? () => {
        setSettingsSection("storage");
        void navigate("settings").catch(report);
      }
    : undefined;

  const onSyncSettings = view === "settings" && settingsSection === "sync";
  const nonRetireIssues = page.backgroundIssues.filter(
    (issue) => issue.kind !== "retire",
  );
  const bgSaveKey = `bg-save:${nonRetireIssues
    .map((issue) => `${issue.projectId}:${issue.pageId}`)
    .sort()
    .join(",")}`;
  const readOnlyRevoked =
    !!selectedProject &&
    syncOverview.bindings.get(selectedProject)?.status === "revoked";
  const readOnlyKey = selectedProject
    ? `readonly:${selectedProject}:${readOnlyRevoked ? "revoked" : "viewer"}`
    : "";
  const conflictVariants =
    view === "page" && page.record?.retainedSyncConflicts?.length
      ? page.record.retainedSyncConflicts
          .flatMap((item) => item.variants)
          .filter((variant) => variant.pageId !== page.draft?.id)
      : [];
  const retainedConflictKey = `retained-conflict:${page.draft?.id ?? ""}`;
  const draftsKey = `drafts:${page.draft?.id ?? ""}:${page.availableDrafts.map((item) => item.id).join(",")}`;
  const draftNoticeKey = `draft-notice:${page.draft?.id ?? ""}:${page.draftNotice}`;

  return (
    <>
      {visibility.shown && (
        <div className="studio-notice-anchor">
          <NoticeStack
            id={STUDIO_NOTICE_CENTER_ID}
            defaultOpen={noticeCenter.panelOpen}
            hiddenCount={visibility.hiddenCount}
            onShowHidden={() => noticeCenter.open()}
            onClearErrors={
              problemQueue.problems.length > 1 ? problemQueue.clear : undefined
            }
            onCollapse={noticeCenter.collapse}
          >
            {problemQueue.problems
              .filter((entry) => isVisible(`problem:${entry.id}`))
              .map((entry) => (
                <ProblemNotice
                  key={`problem-${entry.id}`}
                  data-priority={3}
                  category={entry.problem.action || te("category.action")}
                  problem={entry.problem}
                  count={entry.count}
                  reportable={entry.problem.code !== "LOCKED"}
                  actions={bindProblemActions(entry.problem.actions, {
                    ...Object.fromEntries(
                      Object.entries({ ...entry.handlers, retry: entry.retry })
                        .filter(([, handler]) => handler)
                        .map(([id, handler]) => [
                          id,
                          () => {
                            problemQueue.dismiss(entry.id);
                            handler!();
                          },
                        ]),
                    ),
                    reload: () => window.location.reload(),
                    librarySpace: openLibrarySpace,
                  })}
                  onDismiss={() => problemQueue.dismiss(entry.id)}
                />
              ))}
            {!onSyncSettings &&
              syncOverview.expired
                .filter((entry) => isVisible(`expired:${entry.connectionId}`))
                .map((entry) => (
                  <ExpiredSyncNotice
                    key={`expired-${entry.connectionId}`}
                    data-priority={3}
                    entry={entry}
                    projects={projects}
                    syncOverview={syncOverview}
                    onHide={() =>
                      noticeCenter.hide(`expired:${entry.connectionId}`)
                    }
                    onSignIn={action(async () => {
                      noticeCenter.collapse();
                      setSyncRequest({
                        projectId: entry.projectIds[0],
                        intent: "signIn",
                        key: Date.now(),
                      });
                      setSettingsSection("sync");
                      await navigate("settings");
                    })}
                  />
                ))}
            {(view === "page" || view === "project") &&
              selectedProject &&
              syncReadOnly &&
              isVisible(readOnlyKey) && (
                <NoticeCard
                  key={readOnlyKey}
                  data-priority={2}
                  tone={readOnlyRevoked ? "warning" : "info"}
                  role="status"
                  category={te("category.sync")}
                  title={ts(
                    readOnlyRevoked
                      ? "readOnly.revokedTitle"
                      : "readOnly.title",
                  )}
                  meta={project?.name || undefined}
                  summary={ts(
                    readOnlyRevoked
                      ? "readOnly.revokedBanner"
                      : "readOnly.banner",
                    { name: project?.name ?? "" },
                  )}
                  onDismiss={() => noticeCenter.hide(readOnlyKey)}
                  actions={
                    view === "page" && page.draft
                      ? [
                          {
                            label: ts("readOnly.copy"),
                            primary: true,
                            onSelect: runSaveLocalCopy,
                          },
                        ]
                      : []
                  }
                />
              )}
            {unreadableProjects
              .filter(
                (item) =>
                  !dismissedUnreadable.includes(item.directory) &&
                  isVisible(`unreadable:${item.directory}`),
              )
              .map((item) => (
                <div
                  key={`unreadable-${item.directory}`}
                  id={`unreadable-${item.directory}`}
                  tabIndex={-1}
                  data-priority={2}
                >
                  <ProblemNotice
                    category={te("category.library")}
                    problem={{
                      ...describeError(item, {
                        action: t("readProject"),
                        object: item.directory,
                      }),
                      title: t("unreadableProject", { name: item.directory }),
                      cause: t("unreadableProjectCause"),
                    }}
                    tone="warning"
                    actions={[
                      {
                        label: revealLabel(info?.platform),
                        onSelect: () =>
                          void desktop
                            .invoke("library:reveal", { path: item.path })
                            .catch(report),
                      },
                    ]}
                    onDismiss={() =>
                      setDismissedUnreadable((current) => [
                        ...current,
                        item.directory,
                      ])
                    }
                  />
                </div>
              ))}
            {page.backgroundIssues
              .filter(
                (issue) =>
                  issue.kind === "retire" &&
                  isVisible(`retire:${issue.projectId}:${issue.pageId}`),
              )
              .map((issue) => {
                const key = `retire:${issue.projectId}:${issue.pageId}`;
                return (
                  <NoticeCard
                    key={key}
                    data-priority={3}
                    tone="error"
                    role="alert"
                    category={te("category.save")}
                    title={t("retireIssueTitle", { title: issue.title })}
                    summary={t("retireIssueBody", { error: issue.error })}
                    onDismiss={() => noticeCenter.hide(key)}
                    actions={[
                      {
                        label: t("openPageAgain"),
                        primary: true,
                        onSelect: action(() =>
                          openPage(issue.pageId, issue.projectId),
                        ),
                      },
                    ]}
                  />
                );
              })}
            {nonRetireIssues.length > 0 && isVisible(bgSaveKey) && (
              <NoticeCard
                key={bgSaveKey}
                data-priority={3}
                tone="error"
                role="alert"
                category={te("category.save")}
                title={t("backgroundSaveTitle")}
                summary={t("backgroundSaveIssue")}
                onDismiss={() => noticeCenter.hide(bgSaveKey)}
                actions={
                  nonRetireIssues.length === 1
                    ? [
                        {
                          label: t("viewIssue", {
                            title: nonRetireIssues[0].title,
                          }),
                          primary: true,
                          onSelect: action(() =>
                            openPage(
                              nonRetireIssues[0].pageId,
                              nonRetireIssues[0].projectId,
                            ),
                          ),
                        },
                      ]
                    : []
                }
              >
                <ExpandableItemList
                  items={nonRetireIssues.map((issue) => ({
                    key: `${issue.projectId}:${issue.pageId}`,
                    label: t("viewIssue", { title: issue.title }),
                    onSelect: action(() =>
                      openPage(issue.pageId, issue.projectId),
                    ),
                  }))}
                />
              </NoticeCard>
            )}
            {view === "page" &&
              page.draftNotice &&
              !page.error &&
              isVisible(draftNoticeKey) && (
                <NoticeCard
                  key={draftNoticeKey}
                  data-priority={1}
                  tone="info"
                  role="status"
                  category={te("category.draft")}
                  title={t("draftNoticeTitle")}
                  summary={page.draftNotice}
                  onDismiss={() => noticeCenter.hide(draftNoticeKey)}
                />
              )}
            {view === "page" &&
              conflictVariants.length > 0 &&
              isVisible(retainedConflictKey) && (
                <NoticeCard
                  key={retainedConflictKey}
                  data-priority={2}
                  tone="info"
                  role="status"
                  category={te("category.sync")}
                  title={t("retainedSyncConflictTitle")}
                  summary={t("retainedSyncConflict")}
                  onDismiss={() => noticeCenter.hide(retainedConflictKey)}
                  actions={
                    conflictVariants.length === 1
                      ? [
                          {
                            label: t("viewOtherVariant", {
                              account: conflictVariants[0].source.account,
                              device: conflictVariants[0].source.deviceId.slice(
                                0,
                                8,
                              ),
                            }),
                            primary: true,
                            onSelect: action(() =>
                              openPage(conflictVariants[0].pageId),
                            ),
                          },
                        ]
                      : []
                  }
                >
                  <ExpandableItemList
                    items={conflictVariants.map((variant) => ({
                      key: variant.pageId,
                      label: t("viewOtherVariant", {
                        account: variant.source.account,
                        device: variant.source.deviceId.slice(0, 8),
                      }),
                      onSelect: action(() => openPage(variant.pageId)),
                    }))}
                  />
                </NoticeCard>
              )}
            {view === "page" &&
              page.error &&
              page.status !== "conflict" &&
              isVisible("save:failure") && (
                <SaveFailureBanner
                  data-priority={4}
                  state={{
                    error: page.error,
                    failure: page.failure,
                    dirty: page.dirty,
                    draftDurable: page.draftDurable,
                    title: page.draft?.title,
                  }}
                  platform={info?.platform}
                  onRetry={action(page.retry)}
                  onKeepCopy={action(keepDraftAsCopy)}
                  onLibrarySpace={openLibrarySpace}
                  onReveal={(path) =>
                    void desktop.invoke("library:reveal", { path }).catch(report)
                  }
                  onLocateLargest={() => {
                    const id = largestBlock(page.draft?.content);
                    if (id && page.draft)
                      void locateAssistantTarget(page.draft.id, [id]);
                  }}
                  onDiscard={
                    page.dirty
                      ? () => setDialog({ type: "discardDraft" })
                      : action(page.acceptResolution)
                  }
                  onDismiss={() => noticeCenter.hide("save:failure")}
                />
              )}
            {view === "page" &&
              page.error &&
              page.status === "conflict" &&
              isVisible("save:conflict") && (
                <NoticeCard
                  key="save-conflict"
                  data-priority={4}
                  tone="error"
                  role="alert"
                  tabIndex={-1}
                  className="studio-save-conflict"
                  category={te("category.save")}
                  title={t("saveConflictTitle")}
                  summary={page.error}
                  onDismiss={() => noticeCenter.hide("save:conflict")}
                  actions={[
                    ...(page.reviewingConflict
                      ? [{ label: t("saveAgain"), onSelect: action(page.retry) }]
                      : []),
                    page.conflictId
                      ? {
                          label: t("resolveExternal"),
                          primary: true,
                          onSelect: action(async () => {
                            await page.retainDraft();
                            setDialog({
                              type: "externalConflict",
                              id: page.conflictId!,
                            });
                          }),
                        }
                      : page.mergeBase && page.draft && selectedProject
                        ? {
                            label: t("compareAndMerge"),
                            primary: true,
                            onSelect: action(async () => {
                              await page.retainDraft();
                              setDialog({
                                type: "merge",
                                projectId: selectedProject,
                                document: structuredClone(page.draft!),
                                baseRevision: page.mergeBase!,
                              });
                            }),
                          }
                        : {
                            label: t("keepAsCopy"),
                            primary: true,
                            onSelect: action(keepDraftAsCopy),
                          },
                    {
                      label: t("discardAndLoad"),
                      destructive: true,
                      onSelect: () => setDialog({ type: "discardDraft" }),
                    },
                  ]}
                />
              )}
            {view === "page" &&
              page.availableDrafts.length > 0 &&
              isVisible(draftsKey) && (
                <NoticeCard
                  key={draftsKey}
                  data-priority={2}
                  tone="info"
                  role="status"
                  category={te("category.draft")}
                  title={t("draftsAvailableTitle")}
                  summary={t("draftsAvailable")}
                  onDismiss={() => noticeCenter.hide(draftsKey)}
                  actions={
                    page.availableDrafts.length === 1
                      ? [
                          {
                            label: t("restoreDraft", {
                              time: new Date(
                                page.availableDrafts[0].savedAt,
                              ).toLocaleString(getLocale()),
                            }),
                            primary: true,
                            onSelect: action(() =>
                              page.recoverDraft(page.availableDrafts[0].id),
                            ),
                          },
                        ]
                      : []
                  }
                >
                  <ExpandableItemList
                    items={page.availableDrafts.map((item) => ({
                      key: item.id,
                      label: t("restoreDraft", {
                        time: new Date(item.savedAt).toLocaleString(
                          getLocale(),
                        ),
                      }),
                      onSelect: action(() => page.recoverDraft(item.id)),
                    }))}
                  />
                </NoticeCard>
              )}
          </NoticeStack>
        </div>
      )}
      {externalChange && (
        <ExternalChangeNotice
          key={`external-${externalChange.id}`}
          change={externalChange}
          onLocate={() =>
            locateBlocks(catalogScrollRef.current, externalChange.blockIds)
          }
          onUndo={action(async () => {
            const name = authorName(externalChange.author);
            const outcome = await page.undoExternalChange();
            if (outcome === "merged")
              setNotice(tps("external.undone", { name }), {
                kind: "success",
              });
            else if (outcome === "conflict")
              setNotice(tps("external.undoConflict"), { kind: "warning" });
          })}
          onDismiss={action(page.dismissExternalChange)}
        />
      )}
    </>
  );
}

export function ExportReceipt({
  feedback: { action },
  library: { info, capabilities },
  pageActions: { exportReceipt, setExportReceipt },
}: {
  feedback: StudioFeedback;
  library: LibraryState;
  pageActions: PageActions;
}) {
  const tc = useTranslator(commonMessages);
  return (
    exportReceipt && (
      <div className="studio-toast studio-export-receipt" role="status">
        <Check size={14} />
        <span className="studio-export-receipt-text">
          <span>{exportReceipt.message}</span>
          <code title={exportReceipt.path}>{exportReceipt.path}</code>
        </span>
        {capabilities.revealFiles && (
          <button
            type="button"
            className="studio-toast-action"
            onClick={action(async () => {
              await desktop.invoke("export:reveal", {
                path: exportReceipt.path,
              });
              setExportReceipt(null);
            })}
          >
            {revealLabel(info?.platform)}
          </button>
        )}
        <button
          type="button"
          className="studio-toast-close studio-export-receipt-close"
          aria-label={tc("close")}
          title={tc("close")}
          onClick={() => setExportReceipt(null)}
        >
          <X size={14} />
        </button>
      </div>
    )
  );
}
