import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { desktop, errorMessage } from "../host/bridge";
import { useTranslator } from "../i18n/react";
import messages from "../i18n/messages/pluginInstall";
import { launchSnippet, t3CodeLaunchSnippet, type McpLaunch, type T3CodeProvider } from "../plugin/launch-snippets";
import type { LocalInstallHost } from "../plugin/local-install";
import type { PluginHosts } from "./usePluginHosts";
import { useNotify } from "../problems/toast-context";
import Dialog from "../ui/Dialog";
import AgentBrandIcon from "./AgentBrandIcon";
import { Loader2 } from "../ui/icons";
import { SettingsPath } from "./SettingsPath";

const hosts = [
  { id: "t3-code", name: "T3 Code", brand: "t3-code", method: "provider" },
  { id: "kimi", name: "Kimi Work", brand: "kimi-work", method: "package" },
  {
    id: "cursor",
    name: "Cursor Agents",
    brand: "cursor",
    method: "package",
    direct: true,
  },
  {
    id: "cursor-ide",
    name: "Cursor IDE",
    brand: "cursor",
    method: "package",
    direct: true,
  },
  {
    id: "trae",
    name: "TRAE IDE",
    brand: "trae",
    method: "package",
    direct: true,
  },
  { id: "qoder", name: "Qoder", brand: "qoder", method: "package" },
  {
    id: "workbuddy",
    name: "WorkBuddy",
    brand: "workbuddy",
    method: "package",
    direct: true,
  },
  { id: "kimi-code", name: "Kimi Code", brand: "kimi", method: "package" },
  {
    id: "gemini",
    name: "Gemini CLI",
    brand: "gemini",
    method: "json",
    direct: true,
  },
  { id: "opencode", name: "OpenCode", brand: "opencode", method: "opencode" },
] as const;

type Host = (typeof hosts)[number];

export default function LocalPluginSetups({
  plugins,
  welcome = false,
}: {
  plugins: Pick<PluginHosts, "localHosts" | "localError" | "installLocal" | "installedLocally">;
  welcome?: boolean;
}) {
  const t = useTranslator(messages);
  const notify = useNotify();
  const [pending, setPending] = useState<Host["id"]>();
  const [t3Provider, setT3Provider] = useState<T3CodeProvider>("codex");
  const [prepared, setPrepared] = useState<{ host: Host; path: string }>();
  const [error, setError] = useState<{ host: Host["id"]; message: string }>();
  const [traeMcp, setTraeMcp] = useState<Host>();

  async function copyConfig(host: Host) {
    const launch = await desktop.invoke<McpLaunch>("plugins:launchConfig");
    if (host.id === "t3-code") {
      const info = await desktop.invoke<{ platform: string }>("app:info");
      await desktop.invoke("clipboard:write", { text: t3CodeLaunchSnippet(t3Provider, launch, info.platform) });
      notify(t("copied"));
      return;
    }
    const method = host.method === "opencode" ? "opencode" : "json";
    const env = {
      ...launch.env,
      SHOWAI_LINKED_WORKBENCH: "1",
      ...((host.id === "trae" || host.id === "kimi-code") && {
        SHOWAI_HOST_DISPLAY: "fragment-file",
      }),
      ...(host.id === "trae" && { SHOWAI_LOCAL_PAGE_REFERENCES: "1" }),
    };
    await desktop.invoke("clipboard:write", {
      text: launchSnippet(method, { ...launch, env }),
    });
    notify(t("copied"));
  }

  async function setup(host: Host, installer?: LocalInstallHost) {
    setPending(host.id);
    setError(undefined);
    try {
      if (installer) {
        const receipt = await plugins.installLocal(installer);
        if (receipt.next === "trae-mcp") setTraeMcp(host);
        notify(
          receipt.next === "trae-confirm"
            ? t("traeMcpConfirm")
            : receipt.next === "trae-mcp"
              ? t("traeExtensionInstalled")
              : receipt.next === "cursor-reload"
                ? t("cursorLocalAdded")
                : host.id === "gemini"
                  ? t("mcpConfigured")
                  : t("localInstalled", { host: host.name }),
        );
      } else if (host.method === "package") {
        const { path } = await desktop.invoke<{ path: string }>(
          "plugins:prepareLocal",
          { host: host.id },
        );
        setPrepared({ host, path });
      } else {
        await copyConfig(host);
      }
    } catch (reason) {
      setError({ host: host.id, message: errorMessage(reason) });
    } finally {
      setPending(undefined);
    }
  }

  const Row = welcome ? "li" : "div";
  const Name = welcome ? "strong" : "h3";
  const dialog = (content: ReactNode) => welcome ? createPortal(content, document.body) : content;
  return (
    <>
      {hosts.map((host) => {
        const installer = plugins.localHosts?.find((id) => id === host.id);
        if (welcome && !installer) return null;
        const checking = !plugins.localHosts && !plugins.localError && "direct" in host;
        const manualAction =
          host.method === "package" ? "preparePackage" : "copyMcpConfig";
        const action =
          installer === "gemini"
            ? "configureMcp"
            : installer
              ? plugins.installedLocally(installer)
                ? "reinstall"
                : "install"
              : manualAction;
        return (
          <Row
            className={welcome ? "studio-welcome-host" : "settings-row plugin-host"}
            key={host.id}
            data-host={host.id}
            data-state={welcome ? "found" : undefined}
          >
            <AgentBrandIcon brand={host.brand} />
            <div className={welcome ? "studio-welcome-host-text" : "settings-row-text"}>
              <Name>{host.name}</Name>
              <p className={welcome ? "studio-welcome-host-state" : "plugin-host-state"}>
                {!checking &&
                  (installer
                    ? t(`setup.local.${installer}`)
                    : t(`setup.${host.id}`))}
              </p>
              {error?.host === host.id && (
                <p role="alert" className="plugin-install-error">
                  {error.message}
                </p>
              )}
            </div>
            <div className="plugin-host-actions">
              {host.id === "t3-code" && (
                <select className="showai-select" aria-label={t("t3Provider")} value={t3Provider}
                  onChange={event => setT3Provider(event.target.value as T3CodeProvider)}>
                  <option value="codex">Codex</option>
                  <option value="claude">Claude Code ≥ 2.1.301</option>
                  <option value="claude-legacy">Claude Code &lt; 2.1.301</option>
                  <option value="opencode">OpenCode</option>
                  <option value="json">{t("t3OtherProvider")}</option>
                </select>
              )}
              <button
                className={
                  installer
                    ? "settings-button settings-primary-button"
                    : "settings-button"
                }
                type="button"
                disabled={checking || !!pending}
                aria-busy={checking || pending === host.id}
                onClick={() => void setup(host, installer)}
              >
                {(checking || pending === host.id) && (
                  <Loader2 size={13} className="studio-spin" aria-hidden="true" />
                )}
                {t(
                  checking
                    ? "scanning"
                    : pending === host.id
                      ? "preparing"
                      : action,
                )}
              </button>
              {installer && error?.host === host.id && (
                <button
                  type="button"
                  className="settings-button"
                  disabled={!!pending}
                  onClick={() => void setup(host)}
                >
                  {t(manualAction)}
                </button>
              )}
            </div>
          </Row>
        );
      })}
      {traeMcp && dialog(
        <Dialog title={t("traeMcpTitle")} onClose={() => setTraeMcp(undefined)}>
          <div className="studio-dialog-body">
            <p>{t("traeMcpManual")}</p>
            <button
              type="button"
              className="settings-button settings-primary-button"
              onClick={() =>
                void copyConfig(traeMcp).catch((reason) =>
                  notify(errorMessage(reason), { kind: "warning" }),
                )
              }
            >
              {t("copyMcpConfig")}
            </button>
          </div>
        </Dialog>
      )}
      {prepared && dialog(
        <Dialog
          title={prepared.host.name}
          onClose={() => setPrepared(undefined)}
        >
          <div className="studio-dialog-body">
            <p>{t(`setup.${prepared.host.id}`)}</p>
            <SettingsPath
              value={prepared.path}
              copyLabel={t("copyPath")}
              copiedLabel={t("copied")}
              onCopy={() =>
                desktop
                  .invoke("clipboard:write", { text: prepared.path })
                  .catch((reason) => {
                    notify(errorMessage(reason), { kind: "warning" });
                    return false;
                  })
              }
            />
            {prepared.host.id === "workbuddy" && (
              <a
                href="https://github.com/Renaissance-Mind/ShowAI/tree/main/plugins/showai#cursor-qoder-and-workbuddy"
                target="_blank"
                rel="noreferrer"
              >
                {t("workbuddyGuide")}
              </a>
            )}
            {(prepared.host.id === "trae" ||
              prepared.host.id === "kimi-code") && (
              <button
                type="button"
                className="settings-button"
                onClick={() =>
                  void copyConfig(prepared.host).catch((reason) =>
                    notify(errorMessage(reason), { kind: "warning" }),
                  )
                }
              >
                {t("copyMcpConfig")}
              </button>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
