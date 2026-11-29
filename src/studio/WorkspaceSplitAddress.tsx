import { useSyncExternalStore } from "react";
import type { ProjectSummary } from "../core/model";
import { useTranslator } from "../i18n/react";
import commonMessages from "../i18n/messages/common";
import studioMessages from "../i18n/messages/studio";
import PageIcon from "../components/PageIcon";
import ProjectIcon from "./ProjectIcon";
import { ChevronRight } from "../ui/icons";
import { SaveStatusMark } from "./SaveProblem";
import { focusSaveBanner } from "./SaveProblem";
import {
  splitViewTabId,
  type PageSessions,
  type PageViewSession,
} from "./page-sessions";
import type { WorkspaceEntry } from "./workspace-tabs";

function SplitAddressView({
  entry,
  project,
  view,
  sessions,
  readOnly,
}: {
  entry: WorkspaceEntry;
  project?: ProjectSummary;
  view: PageViewSession;
  sessions: PageSessions;
  readOnly?: boolean;
}) {
  const t = useTranslator(studioMessages);
  const tc = useTranslator(commonMessages);
  const state = useSyncExternalStore(
    view.session.subscribe,
    view.session.getSnapshot,
    view.session.getSnapshot,
  );
  return (
    <div className="studio-topbar studio-split-page-address">
      <div className="studio-address">
        <div className="studio-breadcrumb">
          {project && (
            <span className="studio-split-address-project">
              <ProjectIcon value={project.icon} size={17} />
              <span>{project.name}</span>
            </span>
          )}
          <ChevronRight size={13} />
          <PageIcon value={state.draft?.icon ?? entry.icon} size={18} />
          <input
            className="studio-page-title-input"
            aria-label={t("pageTitle")}
            readOnly={readOnly ?? state.record?.readOnly}
            placeholder={tc("untitled")}
            value={state.draft?.title ?? entry.title}
            maxLength={1000}
            onChange={(event) =>
              view.session.edit({
                title: event.target.value.replaceAll("\n", ""),
              })
            }
          />
          <SaveStatusMark
            sessions={sessions}
            session={view.session}
            onShowProblem={focusSaveBanner}
          />
        </div>
      </div>
    </div>
  );
}

export default function WorkspaceSplitAddress({
  entry,
  project,
  sessions,
  tabId,
  readOnly,
}: {
  entry: WorkspaceEntry;
  project?: ProjectSummary;
  sessions: PageSessions;
  tabId: string;
  readOnly?: boolean;
}) {
  const snapshot = useSyncExternalStore(
    sessions.subscribe,
    sessions.getSnapshot,
    sessions.getSnapshot,
  );
  const view = snapshot.views.find(
    (item) => item.tabId === splitViewTabId(tabId),
  );
  if (!view) return null;
  return (
    <SplitAddressView
      entry={entry}
      project={project}
      view={view}
      sessions={sessions}
      readOnly={readOnly}
    />
  );
}
