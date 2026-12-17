import { ToastContext } from "../problems/toast-context";
import { browserSearch } from "../browser/codex-workbench";
import { useCodexReferenceLabel } from "./shell/useCodexReferenceLabel";
import RemoteMcpApprovalDialog from "./RemoteMcpApprovalDialog";
import { trackDesktopPreviewActivity } from "./preview-work";
import { ComponentLibraryContext } from "../components/ComponentLibrary";
import { useAppearancePreference } from "../design/appearance-preference";
import { useCallback, useEffect, useRef, useState } from "react";
import DatabaseRecordPeek from "./DatabaseRecordPeek";
import { useDatabaseRecordPeek } from "./useDatabaseRecordPeek";
import { desktop } from "../host/bridge";
import { usePage } from "./usePage";
import { DirectorySelectionBar } from "./DirectoryPageSelection";
import PluginUpdateNotice from "./PluginUpdateNotice";
import AppUpdateNotice from "./AppUpdateNotice";
import { useAppUpdate } from "./useAppUpdate";
import { WELCOME_DOC } from "./builtin-docs";
import { useSampleProject } from "./sample-project";
import AutoHideSidebar from "./AutoHideSidebar";
import { clickDisposition } from "./open-target";
import WorkspaceTabs, { WorkspaceHistory } from "./WorkspaceTabs";
import WorkspaceSplit from "./WorkspaceSplit";
import WorkspaceSplitAddress from "./WorkspaceSplitAddress";
import { PageWorkspace } from "./PageWorkspace";
import { splitViewTabId } from "./page-sessions";
import { WorkspaceSwipeNavigation } from "./WorkspaceSwipeNavigation";
import { clientIsMac } from "./keyboard-shortcuts";
import { FindBar } from "./find/FindBar";
import { useFind } from "./find/useFind";
import { useWindowFullscreen } from "./useWindowFullscreen";
import "./studio.css";
import {
  ToastViewport,
  configureProblemRedaction,
  configureProblemPlatform,
} from "../problems";
import { useTranslator } from "../i18n/react";
import commonMessages from "../i18n/messages/common";
import studioMessages from "../i18n/messages/studio";
import { flashBlocks } from "./ExternalChangeNotice";
import AssistantWorkbench from "./assistant/AssistantWorkbench";
import { CommentsPanel } from "../comments/CommentsPanel";
import type {
  AssistantControl,
  WorkspaceTabs as Workspace,
} from "./shell/types";
import { useStudioFeedback } from "./shell/useStudioFeedback";
import { useLibraryState, useLibraryUpdates } from "./shell/useLibraryState";
import { useRouteState } from "./shell/useRouteState";
import { useCatalogState } from "./shell/useCatalogState";
import { useDialogState, useSaveConflictDialog } from "./shell/useDialogState";
import { useMenuState } from "./shell/menus/useMenuState";
import { useDirectory } from "./shell/useDirectory";
import { useStudioRouter } from "./shell/useStudioRouter";
import { loadRichTextEditor } from "../components/rich-text/load-editor";
import { usePageActions } from "./shell/usePageActions";
import { useLibraryEdits } from "./shell/useLibraryEdits";
import { useLibraryMoves } from "./shell/useLibraryMoves";
import { useCatalogActions } from "./shell/useCatalogActions";
import { useStudioWorkspace } from "./shell/useStudioWorkspace";
import { useMenuItems } from "./shell/menus/useMenuItems";
import { useStudioCommands } from "./shell/commands";
import { StudioSidebar, useLibraryRows } from "./shell/StudioSidebar";
import { StudioTopbar } from "./shell/StudioTopbar";
import {
  ExportReceipt,
  StudioNotices,
  useExternalChangeCount,
} from "./shell/StudioNotices";
import { StudioViews } from "./shell/StudioViews";
import { StudioMenus } from "./shell/menus/StudioMenus";
import { StudioDialogs } from "./shell/StudioDialogs";

export default function Studio() {
  useEffect(() => {
    trackDesktopPreviewActivity();
  }, []);
  const codexReference = useCodexReferenceLabel();
  const t = useTranslator(studioMessages);
  const tc = useTranslator(commonMessages);
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void desktop
          .invoke("sync:wake")
          .catch((error) => console.error("Sync wake failed", error));
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, []);
  const windowFullscreen = useWindowFullscreen();
  const feedback = useStudioFeedback();
  const { toasts, report, action } = feedback;
  const library = useLibraryState(feedback);
  const {
    navigationUpdating,
    info,
    capabilities,
    externalChangesAvailable,
    projects,
    organization,
    syncOverview,
    setContents,
    contents,
    refresh,
  } = library;
  const route = useRouteState({ info, capabilities });
  const {
    workspaceReady,
    routing,
    docPage,
    showDocs,
    docTitle,
    selectedProject,
    selectedFolder,
    view,
    settingsSection,
    setSettingsSection,
    setRevealNode,
    catalogScrollRef,
  } = route;
  const pageOnly =
    capabilities.singlePage &&
    (view === "page" || (!workspaceReady && browserSearch().has("page")));
  const appUpdate = useAppUpdate();
  const catalog = useCatalogState(route);
  const dialogs = useDialogState();
  const { dialog, dialogRef } = dialogs;
  const menus = useMenuState();
  const { sectionMenu, contextMenu, newMenu } = menus;
  const [assistantPrefill, setAssistantPrefill] = useState<{
    key: string;
    pageId: string;
    text: string;
  } | null>(null);
  const appearance = useAppearancePreference();
  const page = usePage(info?.home);
  const openingPage = page.opening;
  const openingTitle = openingPage
    ? contents[openingPage.projectId]?.pages.find(
        (item) => item.id === openingPage.pageId,
      )?.title
    : undefined;
  const preloadEditor =
    !!openingPage &&
    syncOverview.markers.get(openingPage.projectId) !== "readOnly";
  useEffect(() => {
    if (preloadEditor)
      void loadRichTextEditor().catch((error: unknown) =>
        console.warn("Could not preload the page editor", error),
      );
  }, [preloadEditor]);
  const { deferConflict } = useSaveConflictDialog({
    route,
    page,
    dialogs,
    feedback,
  });

  useEffect(() => {
    configureProblemRedaction(info?.home ? { library: info.home } : {});
  }, [info?.home]);
  useEffect(() => configureProblemPlatform(info?.platform), [info?.platform]);
  const directory = useDirectory({ library, route, dialogs, menus });
  const {
    syncReadOnly,
    recent,
    currentFolder,
    visibleEntries,
    pageSelection,
    directoryMarquee,
  } = directory;
  const workspaceRef = useRef<Workspace>(null!);
  const router = useStudioRouter({
    feedback,
    library,
    route,
    catalog,
    menus,
    page,
    workspaceRef,
  });
  const {
    navigate,
    openProject,
    openPage,
    locateAssistantTarget,
    openDoc,
    locateCurrentPage,
  } = router;
  const sampleProject = useSampleProject(
    info && capabilities.manageLibrary ? info.home : null,
    refresh,
    report,
  );
  useLibraryUpdates({ feedback, library, route, catalog, page });
  const pageActions = usePageActions({
    feedback,
    library,
    route,
    dialogs,
    menus,
    directory,
    router,
    page,
    workspaceRef,
  });
  const {
    busy,
    setExportReceipt,
    copyPageReference,
    copyPageLink,
    createLinkedPage,
    renameLinkedPage,
    beginPageIcon,
  } = pageActions;
  const edits = useLibraryEdits({
    feedback,
    library,
    route,
    dialogs,
    menus,
    router,
    page,
  });
  const moves = useLibraryMoves({
    feedback,
    library,
    route,
    dialogs,
    menus,
    directory,
    router,
    edits,
    page,
    workspaceRef,
  });
  const { libraryDrag, beginBatchPages } = moves;
  const catalogActions = useCatalogActions({
    library,
    route,
    catalog,
    dialogs,
    router,
    page,
  });
  const { pickerLibrary } = catalogActions;
  const workbench = useStudioWorkspace({
    feedback,
    library,
    route,
    catalog,
    menus,
    directory,
    page,
    workspaceRef,
  });
  const { workspace, workspaceEntry } = workbench;
  const activeWorkspaceTab = workspace.tabs.find(
    (tab) => tab.id === workspace.activeId,
  )!;
  const split = activeWorkspaceTab.split;
  const pageVisible = view === "page" && !!page.draft;
  const splitVisible = pageVisible && !!split;
  const [focusedSplitPane, setFocusedSplitPane] = useState<
    "primary" | "secondary"
  >("primary");
  useEffect(() => {
    setFocusedSplitPane(splitVisible ? "secondary" : "primary");
  }, [splitVisible, workspace.activeId, split?.entry.location.pageId]);

  const secondaryScrollRef = useRef<HTMLDivElement>(null);
  const [secondaryReveal, setSecondaryReveal] = useState<string | null>(null);
  const findSecondary = splitVisible && focusedSplitPane === "secondary";
  const findKey = findSecondary
    ? split.entry.location.pageId
    : view === "page" && page.draft
      ? page.draft.id
      : view === "docs" && docPage && docPage.id !== WELCOME_DOC
        ? `docs:${docPage.id}`
        : null;
  const find = useFind({
    available: () => !!findKey && !dialogRef.current,
    mac: clientIsMac(),
  });
  const findPage = useCallback(() => {
    const scroll = findSecondary ? secondaryScrollRef.current : catalogScrollRef.current;
    return [...(scroll?.querySelectorAll<HTMLElement>(".surface-editor-shell") ?? [])]
      .find((shell) => shell.getClientRects().length > 0) ?? null;
  }, [findSecondary, catalogScrollRef]);
  const findLocation = findSecondary ? split.entry.location : null;
  const findRecord = findLocation?.projectId && findLocation.pageId
    ? page.sessions.sessionFor(findLocation.projectId, findLocation.pageId)?.getSnapshot().record
    : page.record;

  useEffect(() => {
    document.title =
      view === "page" && page.draft
        ? `${page.draft.title || tc("untitled")} — ShowAI`
        : view === "docs" && docPage
          ? `${docTitle(docPage.id).title} — ShowAI`
          : "ShowAI";
  }, [view, page.draft?.title, tc, docPage?.id]);
  const externalChangeCount = useExternalChangeCount({
    available: externalChangesAvailable,
    dialogOpen: !!dialog,
    home: info?.home,
  });
  const seededSamples =
    sampleProject.samples?.state === "seeded" ? sampleProject.samples : null;
  const sampleProjectId =
    seededSamples &&
    projects.some(
      (item) => item.id === seededSamples.projectId && !item.archived,
    )
      ? seededSamples.projectId
      : null;
  const welcoming =
    workspaceReady &&
    !!info &&
    !recent.some((item) => item.projectId !== sampleProjectId);
  const studioRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const link = (event: PointerEvent) => {
      const element =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-open-page]")
          : null;
      return element?.dataset.openProject && element.dataset.openPage
        ? {
            projectId: element.dataset.openProject,
            pageId: element.dataset.openPage,
          }
        : null;
    };
    const over = (event: PointerEvent) => {
      clearTimeout(timer);
      const target = link(event);
      if (target)
        timer = window.setTimeout(
          () => page.sessions.prefetch(target.projectId, target.pageId),
          80,
        );
    };
    const out = () => clearTimeout(timer);
    const down = (event: PointerEvent) => {
      clearTimeout(timer);
      const target = link(event);
      if (target) page.sessions.prefetch(target.projectId, target.pageId);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("pointerdown", down);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("pointerdown", down);
    };
  }, [page.sessions]);
  const recordPeek = useDatabaseRecordPeek({
    sessions: page.sessions,
    home: info?.home,
    tabId: workspace.activeId,
    hostProjectId: page.projectId,
    hostPageId: page.draft?.id,
    visible: view === "page" && !!page.draft,
    blocked: busy || routing || !!dialog,
    report,
    openFullPage: (pageId, projectId) => openPage(pageId, projectId),
  });
  const assistantOpen = !capabilities.remote && workspace.assistantOpen;
  const changeAssistantOpen = (open: boolean) =>
    workspace.setAssistantOpen(
      !capabilities.remote && open,
      workspace.activeId,
    );
  const launchedWelcome = useRef(false);
  useEffect(() => {
    if (!workspaceReady || !info || launchedWelcome.current) return;
    if (!welcoming && !sampleProject.ready) return;
    const launch = workspace.launchState();
    if (!launch) return;
    launchedWelcome.current = true;
    const params = browserSearch();
    if (
      launch !== "new" ||
      !welcoming ||
      !showDocs ||
      view !== "projects" ||
      params.has("project") ||
      params.has("invite")
    )
      return;
    void openDoc(WELCOME_DOC).catch(report);
  }, [workspaceReady, info, sampleProject.ready, welcoming, showDocs, view, routing]);
  const assistant: AssistantControl = {
    assistantOpen,
    changeAssistantOpen,
    setAssistantPrefill,
  };
  const menuItems = useMenuItems({
    feedback,
    library,
    route,
    dialogs,
    menus,
    directory,
    router,
    pageActions,
    edits,
    moves,
    workspace,
  });
  const commands = useStudioCommands({
    feedback,
    library,
    route,
    dialogs,
    menus,
    router,
    pageActions,
    menuItems,
    page,
    workspace,
    find,
    appearance,
    assistant,
  });
  const externalChange = view === "page" ? page.externalChange : undefined;
  useEffect(() => {
    if (externalChange?.fresh)
      flashBlocks(catalogScrollRef.current, externalChange.blockIds);
  }, [externalChange]);
  const openedPage =
    view === "page" && page.projectId && page.draft
      ? { projectId: page.projectId, pageId: page.draft.id }
      : null;
  const openedAgentPage =
    openedPage &&
    contents[openedPage.projectId]?.pages.some(
      (item) => item.id === openedPage.pageId && item.agentCreated,
    )
      ? openedPage
      : null;
  useEffect(() => {
    if (!openedAgentPage) return;
    const { projectId, pageId } = openedAgentPage;
    void desktop
      .invoke("pages:markSeen", { projectId, pageId })
      .then(() =>
        setContents((current) =>
          current[projectId]
            ? {
                ...current,
                [projectId]: {
                  ...current[projectId],
                  pages: current[projectId].pages.map((item) =>
                    item.id === pageId
                      ? { ...item, agentCreated: undefined }
                      : item,
                  ),
                },
              }
            : current,
        ),
      )
      .catch(report);
  }, [openedAgentPage?.projectId, openedAgentPage?.pageId, report]);

  const contentCreationDisabled =
    !workspaceReady ||
    routing ||
    workspace.switching ||
    busy ||
    !!syncReadOnly ||
    (!!selectedFolder && !currentFolder);
  const rows = useLibraryRows({
    feedback,
    library,
    dialogs,
    menus,
    router,
    edits,
  });
  const inlineAddress =
    pageOnly || document.documentElement.dataset.native === "ios";
  const addressBar = (
    <StudioTopbar
      feedback={feedback}
      library={library}
      route={route}
      catalog={catalog}
      catalogActions={catalogActions}
      dialogs={dialogs}
      menus={menus}
      directory={directory}
      router={router}
      pageActions={pageActions}
      moves={moves}
      page={page}
      workbench={workbench}
      assistant={assistant}
      externalChangeCount={externalChangeCount}
    />
  );
  const workbenchView = (
    <ComponentLibraryContext.Provider value={pickerLibrary}>
      <div
        ref={studioRoot}
        className={`studio ${view === "templates" || view === "components" ? "catalog-view" : ""} ${view === "templates" ? "templates-view" : ""} ${view === "components" ? "components-view" : ""}`}
        data-navigation-state={navigationUpdating ? "updating" : "current"}
        data-window-fullscreen={windowFullscreen}
        data-native-titlebar={
          info?.platform === "darwin" && info.mode !== "browser"
            ? "mac"
            : undefined
        }
      >
        {info && info.mode !== "browser" && capabilities.remoteApprovals && (
          <RemoteMcpApprovalDialog />
        )}
        <WorkspaceSwipeNavigation
          rootRef={studioRoot}
          busy={
            workspace.switching ||
            routing ||
            !workspaceReady ||
            !!dialog ||
            !capabilities.tabs
          }
          canBack={workspace.canBack}
          canForward={workspace.canForward}
          locationKey={`${info?.home}:${workspace.activeId}:${JSON.stringify(workspaceEntry.location)}`}
          onStep={(offset) => void workspace.step(offset).catch(report)}
        />
        <AutoHideSidebar
          onOpenSearch={commands.openQuickJump}
          pageOnly={pageOnly}
          documentation={
            showDocs
              ? {
                  activeId: view === "docs" ? (docPage?.id ?? null) : null,
                  onOpen: (id, event) => {
                    event.preventDefault();
                    void openDoc(
                      id,
                      "",
                      clickDisposition(event, info?.platform === "darwin"),
                    ).catch(report);
                  },
                }
              : undefined
          }
          compactOverlay={
            capabilities.singlePage
              ? "always"
              : view === "settings" &&
                (settingsSection === "sync" || settingsSection === "projects")
          }
          mobileBoardKey={
            view === "page" && page.draft?.content.attrs?.kind === "board"
              ? page.draft.id
              : undefined
          }
          onMobileBack={() => {
            if (selectedProject)
              void openProject(selectedProject, selectedFolder).catch(report);
          }}
          interactionHeld={
            !!dialog ||
            libraryDrag.dragging ||
            !!sectionMenu ||
            !!newMenu ||
            !!contextMenu?.anchor.closest(".studio-sidebar")
          }
          switchingTab={(workspace.switching || routing) && !page.opening}
          navigation={
            <StudioSidebar
              feedback={feedback}
              library={library}
              route={route}
              catalog={catalog}
              dialogs={dialogs}
              menus={menus}
              router={router}
              moves={moves}
              rows={rows}
              page={page}
              workspace={workspace}
            />
          }
          canLocate={
            view === "page" &&
            !!page.draft &&
            !routing &&
            !workspace.switching &&
            projects.some(
              (item) =>
                item.id === page.projectId &&
                (item.pinned ||
                  !organization.groups.some(
                    (group) =>
                      group.id === organization.projectGroups[item.id] &&
                      group.hidden,
                  )),
            )
          }
          onLocate={() => void locateCurrentPage().catch(report)}
          history={
            <WorkspaceHistory
              busy={
                workspace.switching || routing || !workspaceReady || !!dialog
              }
              canBack={workspace.canBack}
              canForward={workspace.canForward}
              onStep={(offset) => void workspace.step(offset).catch(report)}
            />
          }
          topbar={
            capabilities.tabs && (
              <WorkspaceTabs
                tabs={workspace.tabs}
                activeId={workspace.activeId}
                busy={
                  workspace.switching || routing || !workspaceReady || !!dialog
                }
                onSelect={(id) => void workspace.select(id).catch(report)}
                onClose={(id) => void workspace.close(id).catch(report)}
                onAdd={() => void workspace.add().catch(report)}
                onMove={workspace.move}
                onSetPinned={workspace.setPinned}
                canSplit={
                  view === "page" &&
                  !!page.draft &&
                  !workspace.switching &&
                  !routing &&
                  workspaceReady &&
                  !dialog
                }
                onSplit={(id, side) => {
                  const tab = workspace.tabs.find((item) => item.id === id);
                  if (tab)
                    void workspace
                      .openSplit(tab.entries[tab.cursor], side)
                      .catch(report);
                }}
                split={splitVisible ? split : undefined}
                focusedPane={focusedSplitPane}
                onFocusPane={setFocusedSplitPane}
                contextItems={menuItems.workspaceTabMenuItems}
                shortcutHint={info?.mode !== "browser"}
              />
            )
          }
        >
          <AssistantWorkbench
            enabled={view === "page" && !!page.draft}
            open={assistantOpen}
            onOpenChange={changeAssistantOpen}
            projectId={view === "page" && page.draft ? page.projectId : null}
            pageId={view === "page" ? (page.draft?.id ?? null) : null}
            pageTitle={page.draft?.title}
            flush={page.flush}
            onLocate={locateAssistantTarget}
            referenceLabel={codexReference}
            onReference={(target) => {
              const projectId = page.projectId;
              if (projectId)
                void copyPageReference(projectId, target).catch(report);
            }}
            onOpenSettings={() => {
              setSettingsSection("agent");
              void navigate("settings").catch(report);
            }}
            prefill={assistantPrefill}
            onPrefillUsed={() => setAssistantPrefill(null)}
            onExported={(path) =>
              setExportReceipt({ message: t("conversationExported"), path })
            }
          >
            <main
              className={`studio-main${recordPeek.view ? " has-record-peek" : ""}`}
              id="studio-tab-panel"
              role={capabilities.tabs ? "tabpanel" : undefined}
              aria-labelledby={
                capabilities.tabs
                  ? `workspace-tab-${workspace.activeId}`
                  : undefined
              }
            >
              {view === "project" && pageSelection.active && (
                <DirectorySelectionBar
                  selection={pageSelection}
                  total={visibleEntries.length}
                  onMove={() => beginBatchPages("move")}
                  onDelete={() => beginBatchPages("delete")}
                />
              )}
              <div
                ref={directoryMarquee.overlayRef}
                className="studio-directory-marquee"
                hidden
                aria-hidden="true"
              />
              <WorkspaceSplit
                split={split}
                visible={splitVisible}
                dropEnabled={
                  pageVisible &&
                  !workspace.switching &&
                  !routing &&
                  workspaceReady &&
                  !dialog
                }
                inlineAddress={inlineAddress}
                primaryAddress={addressBar}
                secondaryAddress={
                  <WorkspaceSplitAddress
                    entry={split?.entry ?? workspaceEntry}
                    project={projects.find(
                      (item) => item.id === split?.entry.location.projectId,
                    )}
                    sessions={page.sessions}
                    tabId={workspace.activeId}
                    readOnly={syncReadOnly}
                  />
                }
                notices={
                  <StudioNotices
                    feedback={feedback}
                    library={library}
                    route={route}
                    dialogs={dialogs}
                    directory={directory}
                    router={router}
                    pageActions={pageActions}
                    page={page}
                    externalChange={externalChange}
                  />
                }
                findBar={find.request && findKey && (
                  <div className="find-bar-anchor">
                    <FindBar
                      key={findKey}
                      request={find.request}
                      page={findPage}
                      readOnly={view === "docs" || !!syncReadOnly || !!findRecord?.readOnly}
                      onClose={find.close}
                      onReveal={findSecondary ? setSecondaryReveal : setRevealNode}
                    />
                  </div>
                )}
                primaryTitle={page.draft?.title || tc("untitled")}
                focusedPane={focusedSplitPane}
                onFocusPane={setFocusedSplitPane}
                primary={<>
                  {page.opening && (
                    <div
                      className="studio-page-opening"
                      role="status"
                      data-opening-page={page.opening.pageId}
                    >
                      <span>{openingTitle ? t("openingPage", { title: openingTitle }) : tc("opening")}</span>
                    </div>
                  )}
                  <StudioViews
                    feedback={feedback}
                    library={library}
                    route={route}
                    catalog={catalog}
                    catalogActions={catalogActions}
                    dialogs={dialogs}
                    menus={menus}
                    directory={directory}
                    router={router}
                    pageActions={pageActions}
                    edits={edits}
                    moves={moves}
                    rows={rows}
                    page={page}
                    commands={commands}
                    appearance={appearance}
                    recordPeek={recordPeek}
                    welcome={{ sampleProject, sampleProjectId, welcoming }}
                    assistant={assistant}
                    contentCreationDisabled={contentCreationDisabled}
                  />
                </>}
                secondary={
                  <div ref={secondaryScrollRef} className="studio-scroll has-page-surface">
                    <PageWorkspace
                      sessions={page.sessions}
                      visible={splitVisible}
                      viewTabId={splitViewTabId(workspace.activeId)}
                      readOnly={syncReadOnly}
                      revealId={secondaryReveal}
                      onControlsChange={route.setEditorControls}
                      onActiveSurfaceChange={() => {}}
                      onRevealHandled={() => setSecondaryReveal(null)}
                      linkablePages={contents}
                      onCopyLink={(target) =>
                        void copyPageLink(target).catch(report)
                      }
                      onCreateLinkedPage={createLinkedPage}
                      onRenameLinkedPage={renameLinkedPage}
                      onEditIcon={() => {
                        const entry = split?.entry;
                        const location = entry?.location;
                        if (!entry || !location?.projectId || !location.pageId)
                          return;
                        void beginPageIcon({
                          kind: "page",
                          projectId: location.projectId,
                          id: location.pageId,
                          title: entry.title,
                          icon: entry.icon,
                          pinned: !!contents[location.projectId]?.pages.find(
                            (item) => item.id === location.pageId,
                          )?.favorite,
                          parentId: location.folderId,
                        }).catch(report);
                      }}
                    />
                  </div>
                }
                onResize={workspace.resizeSplit}
                onClose={(pane) =>
                  void workspace.closeSplit(pane).catch(report)
                }
              />
              {recordPeek.view && (
                <DatabaseRecordPeek
                  peek={recordPeek}
                  sessions={page.sessions}
                  linkablePages={contents}
                  readOnly={
                    syncOverview.markers.get(
                      recordPeek.request?.projectId ?? "",
                    ) === "readOnly"
                  }
                  report={report}
                  onCopyLink={(target) =>
                    void copyPageLink(target).catch(report)
                  }
                  onCreateLinkedPage={createLinkedPage}
                  onRenameLinkedPage={renameLinkedPage}
                  onEditIcon={action(async () => {
                    const request = recordPeek.request;
                    const draft = recordPeek.view?.session.getSnapshot().draft;
                    if (!request || !draft) return;
                    await beginPageIcon({
                      kind: "page",
                      projectId: request.projectId,
                      id: draft.id,
                      title: draft.title,
                      icon: draft.icon,
                      pinned: !!draft.favorite,
                      parentId: draft.parentId ?? null,
                    });
                  })}
                />
              )}
            </main>
            <CommentsPanel
              documentId={view === "page" ? (page.draft?.id ?? null) : null}
              assistantOpen={assistantOpen}
            />
          </AssistantWorkbench>
        </AutoHideSidebar>
        <AppUpdateNotice state={appUpdate.state} run={appUpdate.run} />
        <PluginUpdateNotice
          home={
            info &&
            view !== "settings" &&
            info.mode !== "browser" &&
            capabilities.localPlugins
              ? info.home
              : null
          }
          hidden={
            !!dialog ||
            appUpdate.state?.restartAt !== undefined ||
            view === "settings" ||
            (view === "docs" && docPage?.id === WELCOME_DOC) ||
            (view === "projects" && workspaceReady && welcoming && !showDocs)
          }
          onOpenSettings={() => {
            setSettingsSection("plugins");
            void navigate("settings").catch(report);
          }}
        />
        <ToastViewport
          toasts={toasts.toasts}
          onDismiss={toasts.dismiss}
          onPause={toasts.pause}
          onResume={toasts.resume}
        >
          <ExportReceipt
            feedback={feedback}
            library={library}
            pageActions={pageActions}
          />
        </ToastViewport>
        <StudioMenus
          feedback={feedback}
          library={library}
          route={route}
          dialogs={dialogs}
          menus={menus}
          menuItems={menuItems}
          directory={directory}
          router={router}
          pageActions={pageActions}
          edits={edits}
          moves={moves}
          commands={commands}
          page={page}
          workspace={workspace}
          find={find}
          externalChangeCount={externalChangeCount}
        />
        <StudioDialogs
          feedback={feedback}
          library={library}
          route={route}
          catalog={catalog}
          catalogActions={catalogActions}
          dialogs={dialogs}
          router={router}
          pageActions={pageActions}
          edits={edits}
          moves={moves}
          commands={commands}
          page={page}
          deferConflict={deferConflict}
          contentCreationDisabled={contentCreationDisabled}
        />
      </div>
    </ComponentLibraryContext.Provider>
  );
  return (
    <ToastContext.Provider value={toasts.show}>
      {workbenchView}
    </ToastContext.Provider>
  );
}
