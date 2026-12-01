import {
  useEffect,
  useMemo,
  useRef,
  type Dispatch,
  type KeyboardEvent,
  type MouseEvent,
  type SetStateAction,
  type ReactNode,
} from "react";
import { Folder, FolderOpen, MoreHorizontal, Plus } from "../ui/icons";
import type {
  ProjectGroup,
  ProjectSummary,
  SidebarOrganization,
} from "../core/model";
import { orderSidebarProjects } from "../core/sidebar-order";
import { useLibraryDrag } from "./LibraryDrag";
import type { LibraryMenuPoint } from "../ui/LibraryContextMenu";
import { isContextMenuShortcut } from "./keyboard-shortcuts";
import { useSidebarRootTones } from "./sidebar-root-tones";
import { sidebarRootProps, useSidebarPalette } from "../design/sidebar-palette";
import "./sidebar-root-tones.css";
import { useTranslator } from "../i18n/react";
import sidebarMessages from "../i18n/messages/sidebar";
import navigationMessages from "../i18n/messages/navigation";
import accountFlowMessages from "../i18n/messages/accountFlow";

const hoverTargets =
  ".studio-tree-row, .studio-sidebar-label, .studio-new-project";

export default function ProjectSidebar({
  home,
  projects: libraryProjects,
  organization,
  selectedProject,
  collapsed,
  setCollapsed,
  renderProject,
  onCreate,
  onNew,
  onMenu,
  onManage,
  unreadable,
}: {
  home?: string;
  projects: ProjectSummary[];
  organization: SidebarOrganization;
  selectedProject: string | null;
  collapsed: Record<string, boolean>;
  setCollapsed: Dispatch<SetStateAction<Record<string, boolean>>>;
  renderProject: (project: ProjectSummary) => ReactNode;
  onCreate: (groupId?: string) => void;
  onNew: (anchor: HTMLButtonElement) => void;
  onMenu: (
    anchor: HTMLElement,
    group?: ProjectGroup,
    point?: LibraryMenuPoint,
  ) => void;
  onManage?: () => void;
  unreadable?: ReactNode;
}) {
  const t = useTranslator(sidebarMessages);
  const tn = useTranslator(navigationMessages);
  const accountFlow = useTranslator(accountFlowMessages);
  const drag = useLibraryDrag();
  const hovered = useRef<Element | null>(null);
  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const showHover = (element: Element | null) => {
    if (hovered.current === element) return;
    hovered.current?.removeAttribute("data-sidebar-hover");
    hovered.current = element;
    element?.setAttribute("data-sidebar-hover", "");
  };
  const projects = useMemo(
    () => orderSidebarProjects(libraryProjects, organization.projectOrder),
    [libraryProjects, organization.projectOrder],
  );
  const rootIds = useMemo(
    () => [
      ...projects
        .filter((item) => item.pinned || !organization.projectGroups[item.id])
        .map((item) => `project:${item.id}`),
      ...organization.groups.map((group) => `group:${group.id}`),
    ],
    [projects, organization.projectGroups, organization.groups],
  );
  const rootTones = useSidebarRootTones(home, rootIds);
  const palette = useSidebarPalette();
  const selected = projects.find((item) => item.id === selectedProject);
  const selectedSection =
    selected && !selected.pinned
      ? (organization.projectGroups[selected.id] ?? null)
      : null;
  const previousSelection = useRef({ selectedProject, selectedSection });
  useEffect(() => {
    const previous = previousSelection.current;
    previousSelection.current = { selectedProject, selectedSection };
    if (
      selectedSection &&
      (previous.selectedProject !== selectedProject ||
        previous.selectedSection !== selectedSection)
    )
      setCollapsed((current) => ({ ...current, [selectedSection]: false }));
  }, [selectedProject, selectedSection, setCollapsed]);
  const toggle = (id: string) =>
    setCollapsed((current) => ({ ...current, [id]: !current[id] }));
  const ungrouped = projects.filter(
    (item) => !item.pinned && !organization.projectGroups[item.id],
  );
  const pinned = projects.filter((item) => item.pinned);
  function openSectionMenu(
    event: KeyboardEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>,
    group?: ProjectGroup,
  ) {
    if ("key" in event && !isContextMenuShortcut(event)) return;
    const anchor = event.currentTarget.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="menu"]',
    );
    if (!anchor) return;
    event.preventDefault();
    event.stopPropagation();
    onMenu(
      anchor,
      group,
      "clientX" in event ? { x: event.clientX, y: event.clientY } : undefined,
    );
  }
  const section = (
    id: string,
    name: string,
    items: ProjectSummary[],
    group?: ProjectGroup,
  ) => (
    <section
      className="studio-project-section"
      key={id}
      data-project-section={id}
      {...sidebarRootProps(palette, group && rootTones[`group:${id}`])}
      aria-label={name}
    >
      <div
        className="studio-sidebar-label"
        {...drag?.section(id, () =>
          setCollapsed((current) => ({ ...current, [id]: false })),
        )}
        onContextMenu={(event) => openSectionMenu(event, group)}
        onKeyDown={(event) => openSectionMenu(event, group)}
      >
        {group ? (
          <button
            className="studio-section-toggle"
            aria-expanded={!collapsed[id]}
            onClick={() => toggle(id)}
          >
            {collapsed[id] ? (
              <Folder size={15} strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <FolderOpen size={15} strokeWidth={1.7} aria-hidden="true" />
            )}
            <span>{name}</span>
          </button>
        ) : id === "projects" && onManage ? (
          <button
            type="button"
            className="studio-section-title studio-project-manager-entry"
            onClick={onManage}
          >
            {accountFlow("projects.title")}
          </button>
        ) : (
          <span className="studio-section-title">{name}</span>
        )}
        <div className="studio-section-tools">
          {id !== "pinned" && (
            <button
              className="studio-row-menu"
              aria-label={
                group ? t("newProjectIn", { name }) : t("createProject")
              }
              title={t("createProject")}
              onClick={() => onCreate(group?.id)}
            >
              <Plus size={16} />
            </button>
          )}
          {id !== "pinned" && (
            <button
              className="studio-row-menu"
              aria-label={
                group ? t("groupActions", { name }) : t("projectListActions")
              }
              aria-haspopup="menu"
              onClick={(event) => onMenu(event.currentTarget, group)}
            >
              <MoreHorizontal size={16} />
            </button>
          )}
        </div>
      </div>
      {(!group || !collapsed[id]) && (
        <div
          className={`studio-project-section-items${group ? " studio-tree-children" : ""}`}
          {...drag?.section(id, () =>
            setCollapsed((current) => ({ ...current, [id]: false })),
          )}
        >
          {items.map((item) => (
            <div
              key={item.id}
              className="studio-tree-entry"
              {...sidebarRootProps(
                palette,
                group ? undefined : rootTones[`project:${item.id}`],
              )}
            >
              {renderProject(item)}
            </div>
          ))}
          {id === "projects" && unreadable}
          {!items.length && group && (
            <div className="studio-group-empty">{t("noProjects")}</div>
          )}
        </div>
      )}
    </section>
  );
  return (
    <div
      className="studio-sidebar-projects"
      data-sidebar-scheme={palette.scheme}
      onPointerOver={({ target, pointerType }) => {
        if (
          !hoverTimer.current &&
          pointerType !== "touch" &&
          target instanceof Element
        )
          showHover(target.closest(hoverTargets));
      }}
      onPointerLeave={() => showHover(null)}
      onScroll={({ currentTarget: list }) => {
        showHover(null);
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => {
          hoverTimer.current = 0;
          showHover(list.querySelector(`:is(${hoverTargets}):hover`));
        }, 150);
      }}
    >
      <button
        className="studio-new-project"
        type="button"
        aria-label={tn("newHint")}
        aria-haspopup="menu"
        title={tn("newHint")}
        onClick={(event) => onNew(event.currentTarget)}
      >
        <Plus size={17} aria-hidden="true" />
        <span>{tn("new")}</span>
      </button>
      {!!pinned.length && section("pinned", t("section.pinned"), pinned)}
      {section("projects", t("section.projects"), ungrouped)}
      {organization.groups
        .filter((group) => !group.hidden)
        .map((group) =>
          section(
            group.id,
            group.name,
            projects.filter(
              (item) =>
                !item.pinned &&
                organization.projectGroups[item.id] === group.id,
            ),
            group,
          ),
        )}
    </div>
  );
}
