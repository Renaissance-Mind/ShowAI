import {
  Children,
  isValidElement,
  useEffect,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import Dialog from "../ui/Dialog";
import commonMessages from "../i18n/messages/common";
import { problemReportText } from "./report-text";
import { useTranslator } from "../i18n/react";
import messages from "../i18n/messages/errors";
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  Copy,
  Flag,
  Info,
  TriangleAlert,
  X,
} from "../ui/icons";
import {
  actionLabel,
  safetyText,
  type ProblemActionId,
  type ProblemDescription,
} from "./describe";
import { dispatchReportProblem } from "./report-event";
import "./problems.css";

export type ProblemLevel = "toast" | "banner" | "dialog" | "page";
export type ProblemTone = "error" | "warning" | "info";

export interface ProblemAction {
  label: string;
  onSelect: () => void;
  primary?: boolean;
  destructive?: boolean;
}

export function bindProblemActions(
  suggested: readonly ProblemActionId[],
  handlers: Partial<Record<ProblemActionId, () => void>>,
): ProblemAction[] {
  return suggested.flatMap((id) => {
    const onSelect = handlers[id];
    return onSelect ? [{ label: actionLabel(id), onSelect }] : [];
  });
}

export function arrangeProblemActions(actions: readonly ProblemAction[]) {
  const safe = actions.filter((item) => !item.destructive);
  const destructive = actions.filter((item) => item.destructive);
  const primaryIndex = Math.max(
    0,
    safe.findIndex((item) => item.primary),
  );
  const ordered = [
    ...safe.slice(primaryIndex, primaryIndex + 1),
    ...safe.filter((_, index) => index !== primaryIndex),
    ...destructive,
  ].slice(0, 3);
  if (destructive.length && !ordered.some((item) => item.destructive))
    ordered.splice(ordered.length - 1, 1, destructive[0]);
  return ordered.map((item, index) => ({
    ...item,
    primary: index === 0 && !item.destructive,
  }));
}

async function writeClipboard(text: string) {
  if (window.showai) await window.showai.invoke("clipboard:write", { text });
  else await navigator.clipboard.writeText(text);
}

export { problemReportText };

export function ToneIcon({
  tone,
  size = 16,
}: {
  tone: ProblemTone | "success";
  size?: number;
}) {
  if (tone === "success") return <CircleCheck size={size} aria-hidden />;
  if (tone === "warning") return <TriangleAlert size={size} aria-hidden />;
  if (tone === "info") return <Info size={size} aria-hidden />;
  return <CircleAlert size={size} aria-hidden />;
}

function ActionRow({ actions }: { actions: readonly ProblemAction[] }) {
  if (!actions.length) return null;
  return (
    <div className="problem-notice-actions">
      {actions.map((item) => (
        <button
          key={item.label}
          type="button"
          className={
            item.primary
              ? "is-primary"
              : item.destructive
                ? "is-destructive"
                : undefined
          }
          onClick={item.onSelect}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface ProblemNoticeProps {
  problem: ProblemDescription;
  level?: ProblemLevel;
  tone?: ProblemTone;
  category?: string;
  meta?: string;
  actions?: readonly ProblemAction[];
  onDismiss?: () => void;
  dismissLabel?: string;
  count?: number;
  reportable?: boolean;
  details?: boolean;
  children?: ReactNode;
  className?: string;
  "data-priority"?: number;
}

export function ProblemNotice({
  problem,
  level = "banner",
  tone = "error",
  category,
  meta,
  actions = [],
  onDismiss,
  dismissLabel,
  count = 1,
  reportable = true,
  details = true,
  children,
  className,
}: ProblemNoticeProps) {
  const t = useTranslator(messages);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const arranged = arrangeProblemActions(actions);
  const closeLabel = dismissLabel ?? t("dismiss");
  const copy = () => {
    setCopyError("");
    writeClipboard(problemReportText(problem)).then(
      () => setCopied(true),
      (error: unknown) =>
        setCopyError(String((error as Error)?.message ?? error)),
    );
  };
  const report = () =>
    dispatchReportProblem({
      source: problem.source,
      code: problem.code,
      message: problemReportText(problem),
      at: problem.at,
      ...(problem.action ? { action: problem.action } : {}),
    });
  const Title = level === "page" ? "h1" : "strong";
  if (level === "toast")
    return (
      <div
        className={`problem-notice is-toast tone-${tone}${className ? ` ${className}` : ""}`}
        role={tone === "info" ? "status" : "alert"}
      >
        <ToneIcon tone={tone} size={15} />
        <span className="problem-notice-title">{problem.title}</span>
        {arranged[0] && (
          <button
            type="button"
            className="problem-notice-link"
            onClick={arranged[0].onSelect}
          >
            {arranged[0].label}
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            className="problem-notice-close"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onDismiss}
          >
            <X size={14} />
          </button>
        )}
      </div>
    );
  const repeated = count > 1 && (
    <span className="problem-notice-count">{t("repeated", { count })}</span>
  );
  const safety = problem.safety && (
    <span className={`problem-notice-safety is-${problem.safety}`}>
      {safetyText(problem.safety)}
    </span>
  );
  const cause = problem.cause && (
    <span className="problem-notice-cause">{problem.cause}</span>
  );
  const actionRow = <ActionRow actions={arranged} />;
  const detailBlock = details && (
    <details className="problem-notice-details">
      <summary>{t("technicalDetails")}</summary>
      <pre>{problem.details}</pre>
      <div className="problem-notice-detail-actions">
        <button type="button" onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? t("detailsCopied") : t("copyDetails")}
        </button>
        {reportable && (
          <button type="button" onClick={report}>
            <Flag size={13} />
            {t("reportProblem")}
          </button>
        )}
        {copyError && (
          <span className="problem-notice-copy-error" title={copyError}>
            {t("copyFailed")}
          </span>
        )}
      </div>
    </details>
  );
  if (level === "banner")
    return (
      <div
        className={`problem-notice is-banner tone-${tone}${className ? ` ${className}` : ""}`}
        role={tone === "info" ? "status" : "alert"}
      >
        <span className="problem-notice-icon">
          <ToneIcon tone={tone} size={16} />
        </span>
        <div className="problem-notice-body">
          <div className="problem-notice-head">
            <div className="problem-notice-heading">
              {category && (
                <span className="problem-notice-category">{category}</span>
              )}
              <strong className="problem-notice-title">
                {problem.title}
                {repeated}
              </strong>
              {meta && <span className="problem-notice-meta">{meta}</span>}
            </div>
            {onDismiss && (
              <button
                type="button"
                className="problem-notice-close"
                aria-label={closeLabel}
                title={closeLabel}
                onClick={onDismiss}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {problem.cause && (
            <p className="problem-notice-cause">{problem.cause}</p>
          )}
          {problem.safety && (
            <p className={`problem-notice-safety is-${problem.safety}`}>
              {safetyText(problem.safety)}
            </p>
          )}
          {children}
          {detailBlock}
          {actionRow}
        </div>
      </div>
    );
  return (
    <div
      className={`problem-notice is-${level} tone-${tone}${className ? ` ${className}` : ""}`}
    >
      <span className="problem-notice-icon">
        <ToneIcon tone={tone} size={level === "page" ? 28 : 16} />
      </span>
      <div className="problem-notice-body">
        <Title className="problem-notice-title">
          {problem.title}
          {repeated}
        </Title>
        {safety && <p>{safety}</p>}
        {cause && <p>{cause}</p>}
        {children}
        {actionRow}
        {detailBlock}
      </div>
    </div>
  );
}

export interface NoticeCardProps {
  id?: string;
  tabIndex?: number;
  tone?: ProblemTone;
  role?: "alert" | "status";
  category?: string;
  title: string;
  meta?: string;
  summary?: ReactNode;
  safety?: string;
  safetyKind?: "safe" | "windowOnly";
  actions?: readonly ProblemAction[];
  onDismiss?: () => void;
  dismissLabel?: string;
  children?: ReactNode;
  className?: string;
  "data-priority"?: number;
}

export function NoticeCard({
  id,
  tabIndex,
  tone = "info",
  role,
  category,
  title,
  meta,
  summary,
  safety,
  safetyKind = "safe",
  actions = [],
  onDismiss,
  dismissLabel,
  children,
  className,
}: NoticeCardProps) {
  const t = useTranslator(messages);
  const arranged = arrangeProblemActions(actions);
  const closeLabel = dismissLabel ?? t("hideNotice");
  return (
    <div
      id={id}
      tabIndex={tabIndex}
      className={`problem-notice is-banner tone-${tone}${className ? ` ${className}` : ""}`}
      role={role ?? (tone === "info" ? "status" : "alert")}
    >
      <span className="problem-notice-icon">
        <ToneIcon tone={tone} size={16} />
      </span>
      <div className="problem-notice-body">
        <div className="problem-notice-head">
          <div className="problem-notice-heading">
            {category && (
              <span className="problem-notice-category">{category}</span>
            )}
            <strong className="problem-notice-title">{title}</strong>
            {meta && <span className="problem-notice-meta">{meta}</span>}
          </div>
          {onDismiss && (
            <button
              type="button"
              className="problem-notice-close"
              aria-label={closeLabel}
              title={closeLabel}
              onClick={onDismiss}
            >
              <X size={14} />
            </button>
          )}
        </div>
        {summary && <p className="problem-notice-cause">{summary}</p>}
        {safety && (
          <p
            className={`problem-notice-safety ${safetyKind === "windowOnly" ? "is-windowOnly" : "is-saved"}`}
          >
            {safety}
          </p>
        )}
        {children}
        <ActionRow actions={arranged} />
      </div>
    </div>
  );
}

export interface NoticeStackProps {
  children?: ReactNode;
  id?: string;
  className?: string;
  headerTitle?: string;
  defaultOpen?: boolean;
  hiddenCount?: number;
  onShowHidden?: () => void;
  onClearErrors?: () => void;
  onCollapse?: () => void;
}

export function NoticeStack({
  children,
  id,
  className,
  headerTitle,
  defaultOpen = false,
  hiddenCount = 0,
  onShowHidden,
  onClearErrors,
  onCollapse,
}: NoticeStackProps) {
  const t = useTranslator(messages);
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  const items = Children.toArray(children)
    .filter((child): child is ReactElement<Record<string, unknown>> =>
      isValidElement(child),
    )
    .map((child, index) => ({
      child,
      index,
      priority: Number(child.props["data-priority"] ?? 0),
    }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index)
    .map((item) => item.child);
  useEffect(() => {
    if (items.length <= 1 && !defaultOpen) setOpen(false);
  }, [items.length, defaultOpen]);
  if (!items.length) return null;
  const hidden = items.length - 1;
  const isPanel = Boolean(onCollapse || headerTitle);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      !onCollapse ||
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onCollapse();
  };
  return (
    <section
      id={id}
      className={`notice-stack${isPanel ? " is-panel" : ""}${className ? ` ${className}` : ""}`}
      aria-label={isPanel ? (headerTitle ?? t("noticeCenter")) : undefined}
      onKeyDown={isPanel ? onKeyDown : undefined}
    >
      {isPanel && (
        <header className="notice-stack-header">
          <div className="notice-stack-header-title">
            <span>{headerTitle ?? t("noticeCenter")}</span>
            <span className="notice-stack-badge">
              {items.length + hiddenCount}
            </span>
          </div>
          <div className="notice-stack-header-actions">
            {onClearErrors && (
              <button
                type="button"
                className="notice-stack-header-btn"
                onClick={onClearErrors}
              >
                {t("clearDismissible")}
              </button>
            )}
            {onCollapse && (
              <button
                type="button"
                className="notice-stack-header-btn is-collapse"
                onClick={onCollapse}
              >
                <ChevronUp size={13} aria-hidden />
                <span>{t("collapsePanel")}</span>
              </button>
            )}
          </div>
        </header>
      )}
      <div className="notice-stack-items">{open ? items : items[0]}</div>
      {(hidden > 0 || (hiddenCount > 0 && onShowHidden)) && (
        <div className="notice-stack-footer">
          {hidden > 0 && (
            <button
              type="button"
              className="notice-stack-toggle"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? (
                <ChevronUp size={13} aria-hidden />
              ) : (
                <ChevronDown size={13} aria-hidden />
              )}
              <span>{open ? t("collapse") : t("more", { count: hidden })}</span>
            </button>
          )}
          {hiddenCount > 0 && onShowHidden && (
            <button
              type="button"
              className="notice-stack-toggle is-secondary"
              onClick={() => {
                setOpen(true);
                onShowHidden();
              }}
            >
              <span>{t("showHiddenNotices", { count: hiddenCount })}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export type ToastKind = "success" | "info" | "warning";

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  action?: { label: string; onSelect: () => void };
  details?: string;
}

export function ToastViewport({
  toasts,
  onDismiss,
  onPause,
  onResume,
  children,
}: {
  toasts: readonly ToastItem[];
  onDismiss: (id: number) => void;
  onPause?: (id: number) => void;
  onResume?: (id: number) => void;
  children?: ReactNode;
}) {
  const t = useTranslator(messages);
  const common = useTranslator(commonMessages);
  const [details, setDetails] = useState<{
    title: string;
    text: string;
  } | null>(null);
  const hasChildren = Children.toArray(children).some(Boolean);
  if (!toasts.length && !details && !hasChildren) return null;
  const firstLine = details?.text.trim().split("\n", 1)[0] ?? "";
  const summary =
    firstLine.length > 120 ? firstLine.slice(0, 119) + "…" : firstLine;
  return (
    <>
      {(toasts.length > 0 || hasChildren) && (
        <div className="studio-toast-stack">
          {children}
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`studio-toast is-${toast.kind}`}
              role={toast.kind === "warning" ? "alert" : "status"}
              onPointerEnter={() => onPause?.(toast.id)}
              onPointerLeave={() => onResume?.(toast.id)}
              onFocus={() => onPause?.(toast.id)}
              onBlur={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  onResume?.(toast.id);
              }}
            >
              <span className="studio-toast-icon">
                <ToneIcon tone={toast.kind} size={14} />
              </span>
              <span className="studio-toast-message">{toast.message}</span>
              {toast.action && (
                <button
                  type="button"
                  className="studio-toast-action"
                  onClick={() => {
                    toast.action!.onSelect();
                    onDismiss(toast.id);
                  }}
                >
                  {toast.action.label}
                </button>
              )}
              {toast.details && (
                <button
                  type="button"
                  className="studio-toast-action"
                  onClick={() => {
                    setDetails({ title: toast.message, text: toast.details! });
                    onDismiss(toast.id);
                  }}
                >
                  {common("details")}
                </button>
              )}
              <button
                type="button"
                className="studio-toast-close"
                aria-label={t("dismiss")}
                title={t("dismiss")}
                onClick={() => onDismiss(toast.id)}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      {details && (
        <Dialog title={details.title} onClose={() => setDetails(null)}>
          <div className="studio-dialog-body">
            <p className="studio-failure-details" role="alert">
              {summary}
            </p>
            {details.text.trim() !== summary && (
              <details className="studio-failure-diagnostics">
                <summary>{common("details")}</summary>
                <pre>{details.text}</pre>
              </details>
            )}
            <div className="studio-dialog-actions">
              <button
                type="button"
                className="settings-button"
                onClick={() => setDetails(null)}
              >
                {common("done")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
