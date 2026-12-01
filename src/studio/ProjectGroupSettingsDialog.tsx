import { useState, type DragEvent } from "react";
import { flushSync } from "react-dom";
import type { ProjectGroup } from "../core/model";
import type { ProjectGroupSettings } from "../core/project-group-settings";
import { orderSidebarItems, placeSidebarItem } from "../core/sidebar-order";
import { errorMessage } from "../host/bridge";
import common from "../i18n/messages/common";
import messages from "../i18n/messages/studio";
import { useTranslator } from "../i18n/react";
import Dialog from "../ui/Dialog";
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical } from "../ui/icons";
import "./project-group-settings.css";

type GroupFields = Pick<Partial<ProjectGroup>, "name" | "hidden">;
type DropTarget = { id: string; placement: "before" | "after" };

function dropTarget(event: DragEvent<HTMLLIElement>, id: string): DropTarget {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    id,
    placement: event.clientY < rect.top + rect.height / 2 ? "before" : "after",
  };
}

export default function ProjectGroupSettingsDialog({
  groups,
  groupId,
  onSave,
  onClose,
  onCreate,
}: {
  groups: ProjectGroup[];
  groupId?: string;
  onSave: (settings: ProjectGroupSettings) => Promise<void>;
  onClose: () => void;
  onCreate: () => void;
}) {
  const t = useTranslator(messages);
  const tc = useTranslator(common);
  const [edits, setEdits] = useState(new Map<string, GroupFields>());
  const [order, setOrder] = useState<string[]>();
  const [dragging, setDragging] = useState<string>();
  const [target, setTarget] = useState<DropTarget>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sorted = order ? orderSidebarItems(groups, order) : groups;
  const rows = sorted.map((group) => ({
    group,
    name: edits.get(group.id)?.name ?? group.name,
    hidden: edits.get(group.id)?.hidden ?? !!group.hidden,
  }));
  const changes = rows.flatMap(({ group, name, hidden }) => {
    const fields: GroupFields = {};
    if (name.trim() !== group.name) fields.name = name.trim();
    if (hidden !== !!group.hidden) fields.hidden = hidden;
    return Object.keys(fields).length ? [{ id: group.id, ...fields }] : [];
  });
  const reordered = sorted.some(
    (group, index) => group.id !== groups[index].id,
  );
  const canSave =
    (changes.length > 0 || reordered) &&
    rows.every(({ name }) => name.trim()) &&
    !busy;
  const ids = sorted.map(({ id }) => id);

  function edit(group: ProjectGroup, fields: GroupFields) {
    setEdits((current) => {
      const next = { ...current.get(group.id), ...fields };
      if (next.name === group.name) delete next.name;
      if (next.hidden === !!group.hidden) delete next.hidden;
      return new Map(current).set(group.id, next);
    });
    setError("");
  }
  function move(id: string, relative: DropTarget) {
    if (id === relative.id || !ids.includes(id)) return;
    const next = placeSidebarItem(ids, id, relative.id, relative.placement);
    setOrder(
      next.some((key, index) => key !== groups[index].id) ? next : undefined,
    );
  }
  function endDrag() {
    setDragging(undefined);
    setTarget(undefined);
  }
  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ changes, ...(reordered ? { order: ids } : {}) });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t("editProjectGroups")}
      className="group-settings-dialog"
      onClose={onClose}
      dismissible={!busy}
    >
      {rows.length ? (
        <form
          className="group-settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="group-settings-table">
            <div className="group-settings-columns" aria-hidden="true">
              <span>{t("groupName")}</span>
              <span>{t("groupOrder")}</span>
              <span>{t("groupVisibility")}</span>
            </div>
            <ol aria-label={t("editProjectGroups")}>
              {rows.map(({ group, name, hidden }, index) => {
                const { id } = group;
                const label = name.trim() || group.name;
                return (
                  <li
                    key={id}
                    data-hidden={hidden || undefined}
                    data-dragging={dragging === id || undefined}
                    data-drop={
                      dragging && target?.id === id
                        ? target.placement
                        : undefined
                    }
                    onDragOver={(event) => {
                      if (!dragging) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      const next = dropTarget(event, id);
                      if (dragging === id) setTarget(undefined);
                      else if (
                        next.id !== target?.id ||
                        next.placement !== target.placement
                      )
                        setTarget(next);
                    }}
                    onDrop={(event) => {
                      if (!dragging) return;
                      event.preventDefault();
                      move(dragging, dropTarget(event, id));
                      endDrag();
                    }}
                  >
                    <span
                      className="group-settings-grip"
                      draggable={!busy && rows.length > 1}
                      aria-hidden="true"
                      title={t("dragGroup", { name: label })}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(
                          "application/x-showai-project-group",
                          id,
                        );
                        const row = event.currentTarget.closest("li");
                        if (row)
                          event.dataTransfer.setDragImage(
                            row,
                            16,
                            row.clientHeight / 2,
                          );
                        setDragging(id);
                      }}
                      onDragEnd={endDrag}
                    >
                      <GripVertical size={16} />
                    </span>
                    <div className="group-settings-name">
                      <input
                        className="showai-input"
                        value={name}
                        required
                        maxLength={1000}
                        aria-label={t("groupNameOf", { name: group.name })}
                        data-autofocus={groupId === id || undefined}
                        aria-invalid={!name.trim() || undefined}
                        aria-describedby={
                          !name.trim() ? `group-name-error-${id}` : undefined
                        }
                        disabled={busy}
                        onChange={({ target: input }) =>
                          edit(group, { name: input.value })
                        }
                      />
                      {!name.trim() && (
                        <span
                          id={`group-name-error-${id}`}
                          className="group-settings-field-error"
                        >
                          {t("groupNameRequired")}
                        </span>
                      )}
                    </div>
                    <div className="group-settings-order">
                      {(["before", "after"] as const).map((placement) => {
                        const up = placement === "before";
                        const neighbor = ids[index + (up ? -1 : 1)];
                        const action = t(up ? "moveGroupUp" : "moveGroupDown", {
                          name: label,
                        });
                        return (
                          <button
                            type="button"
                            key={placement}
                            className="studio-icon"
                            aria-label={action}
                            title={action}
                            aria-disabled={!neighbor || busy}
                            onClick={(event) => {
                              if (!neighbor || busy) return;
                              flushSync(() =>
                                move(id, { id: neighbor, placement }),
                              );
                              if (event.detail === 0)
                                event.currentTarget.focus();
                            }}
                          >
                            {up ? (
                              <ChevronUp size={16} />
                            ) : (
                              <ChevronDown size={16} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!hidden}
                      aria-label={t("groupVisible", { name: label })}
                      title={t(hidden ? "groupVisible" : "hideGroupInSidebar", {
                        name: label,
                      })}
                      className="showai-button group-settings-visibility"
                      disabled={busy}
                      onClick={() => edit(group, { hidden: !hidden })}
                    >
                      {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                      {t(hidden ? "groupHidden" : "groupShown")}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          {error && (
            <p className="studio-form-error" role="alert">
              {error}
            </p>
          )}
          <footer className="studio-dialog-actions">
            <span className="group-settings-count" aria-live="polite">
              {t("visibleGroupCount", {
                shown: rows.filter(({ hidden }) => !hidden).length,
                total: rows.length,
              })}
            </span>
            <button
              className="studio-button"
              type="button"
              disabled={busy}
              onClick={onClose}
            >
              {tc("cancel")}
            </button>
            <button
              className="studio-button primary"
              type="submit"
              disabled={!canSave}
            >
              {tc(busy ? "saving" : "save")}
            </button>
          </footer>
        </form>
      ) : (
        <div className="studio-dialog-body">
          <p className="studio-dialog-description">{t("noProjectGroups")}</p>
          <div className="studio-dialog-actions">
            <button type="button" className="studio-button" onClick={onClose}>
              {tc("close")}
            </button>
            <button
              type="button"
              className="studio-button primary"
              onClick={onCreate}
            >
              {t("newGroup")}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
