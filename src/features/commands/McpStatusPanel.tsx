import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import type { ResourceContent } from "../../generated/app-server/ResourceContent";
import { errorMessage } from "../../shared/errors";
import { safeHttpUrl } from "../../shared/externalUrl";
import type { CatalogSource } from "./CatalogTabs";
import { McpServerRow } from "./McpServerRow";
import { groupRegistrations, McpConfigPanel } from "./McpConfigPanel";
import "./ExtensionManagement.css";
import "./McpManagement.css";
import type { UserMcpConfig, McpConfig, McpQuery, McpRegistration } from "../extensions/mcpConfig";

interface McpActions {
  loadServers: (query?: McpQuery) => Promise<McpServerStatus[] | null>;
  loginServer: (name: string, environmentId?: string | null) => Promise<string>;
  reloadServers: () => Promise<void>;
  readResource: (server: string, uri: string, environmentId?: string | null) => Promise<ResourceContent[]>;
  readConfig?: () => Promise<UserMcpConfig>;
  writeConfig?: (name: string, value: McpConfig | null, version: string) => Promise<void | { warning: string | null }>;
  onChanged?: () => void;
  revision?: number;
}

export type McpWorkspaceActions = Required<McpActions>;
interface Workspace {
  active: boolean;
  source: CatalogSource;
  onSource: (source: CatalogSource) => void;
  query: string;
  onFormChange: (state: { busy: boolean; editing: boolean }) => void;
  onAdded: () => void;
}
type Props = McpActions & (
  | { onClose: () => void; workspace?: never }
  | { onClose?: never; workspace: Workspace } & McpWorkspaceActions
);

const MAX_RESOURCE_PREVIEW_CHARS = 100_000;

function buildResourcePreview(contents: ResourceContent[]) {
  let text = "";
  for (const content of contents) {
    const part = "text" in content ? content.text : `[二进制资源 · ${content.mimeType ?? "未知类型"} · ${content.blob.length} 字符]`;
    const separator = text ? "\n\n" : "";
    const remaining = MAX_RESOURCE_PREVIEW_CHARS - text.length;
    if (separator.length + part.length > remaining) {
      return text + (separator + part.slice(0, remaining)).slice(0, remaining) + "\n\n[预览已截断]";
    }
    text += separator + part;
  }
  return text;
}

export function McpStatusPanel({ loadServers, loginServer, reloadServers, readResource, onClose, workspace, readConfig, writeConfig, onChanged, revision }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [configBusy, setConfigBusy] = useState(false);
  const requestSequence = useRef(0);
  const lifecycle = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    const generation = ++lifecycle.current;
    requestSequence.current++;
    mounted.current = true;
    return () => { mounted.current = false; lifecycle.current = generation + 1; };
  }, [loadServers]);
  useEffect(() => {
    if (!onClose || configBusy) return;
    const outside = (event: PointerEvent) => { if (!panelRef.current?.contains(event.target as Node)) onClose(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [onClose, configBusy]);
  const [servers, setServers] = useState<McpServerStatus[] | null>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [actionServer, setActionServer] = useState<string | null>(null);
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const [resourcePreview, setResourcePreview] = useState("");
  const [configRevision, setConfigRevision] = useState(0);

  const refresh = useCallback(async (discover = false) => {
    if (!mounted.current) return;
    const request = ++requestSequence.current;
    try {
      const result = await loadServers(discover ? "discover" : undefined);
      if (mounted.current && request === requestSequence.current) {
        setServers(result);
        setLoadError("");
      }
    } catch (value) {
      if (mounted.current && request === requestSequence.current) {
        setServers(null);
        setLoadError(errorMessage(value));
      }
    } finally {
      if (mounted.current && request === requestSequence.current) setLoading(false);
    }
  }, [loadServers]);

  const active = workspace?.active ?? true;
  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh, revision]);

  async function login(server: McpServerStatus, key: string) {
    const generation = lifecycle.current;
    setActionServer(key);
    setAuthorizationUrl("");
    setError("");
    try {
      const url = safeHttpUrl(await loginServer(server.name, server.environmentId));
      if (generation !== lifecycle.current) return;
      if (!url) throw new Error("MCP 服务器返回了不安全的 OAuth 地址");
      setAuthorizationUrl(url);
      await openUrl(url);
    } catch (value) {
      if (generation === lifecycle.current) setError(errorMessage(value));
    } finally {
      if (generation === lifecycle.current) setActionServer(null);
    }
  }

  async function reload() {
    const generation = lifecycle.current;
    setActionServer("*");
    setError("");
    try {
      await reloadServers();
      if (generation !== lifecycle.current) return;
      await refresh(true);
      if (generation === lifecycle.current) setConfigRevision((value) => value + 1);
    } catch (value) {
      if (generation === lifecycle.current) setError(errorMessage(value));
    } finally {
      if (generation === lifecycle.current) setActionServer(null);
    }
  }

  async function previewResource(server: McpServerStatus, uri: string) {
    const generation = lifecycle.current;
    setActionServer(server.name);
    setResourcePreview("");
    setError("");
    try {
      const contents = await readResource(server.name, uri, server.environmentId);
      if (generation === lifecycle.current) setResourcePreview(buildResourcePreview(contents));
    } catch (value) {
      if (generation === lifecycle.current) setError(errorMessage(value));
    } finally {
      if (generation === lifecycle.current) setActionServer(null);
    }
  }

  function renderServer(name: string, matches: McpRegistration[], actions?: ReactNode, description?: string, disabled?: boolean) {
    const shared = matches.find(entry => entry.environmentId == null && !entry.pluginId);
    const rows = shared || !actions ? matches : [{ name, pluginId: null }, ...matches];
    return rows.map(server => {
      const editable = server.environmentId == null && !server.pluginId;
      const key = JSON.stringify([name, server.environmentId, server.pluginId]);
      return <McpServerRow key={key} registration={server} actions={editable && actions}
        description={editable ? description : undefined} disabled={editable && disabled}
        loadServers={loadServers} busy={actionServer !== null} loggingIn={actionServer === key}
        login={entry => void login(entry, key)} preview={previewResource} />;
    });
  }

  function configChanged() {
    onChanged?.();
    if (!onChanged || revision === undefined) void refresh();
  }

  function selectSource(source: CatalogSource) {
    if (!workspace || workspace.source === source) return;
    setResourcePreview("");
    setAuthorizationUrl("");
    setError("");
    workspace.onSource(source);
  }

  const refreshButton = <button className="mcp-refresh" title="重新加载配置并检查已启用的服务" disabled={configBusy || actionServer !== null}
    onClick={() => void reload()}><RefreshCw aria-hidden="true" />刷新</button>;
  const formChanged = workspace?.onFormChange;
  const handleForm = useCallback((busy: boolean, editing: boolean) => {
    setConfigBusy(busy);
    formChanged?.({ busy, editing });
  }, [formChanged]);
  const feedback = <>
    {loading && <p>正在读取 MCP 状态…</p>}{(error || loadError) && <p className="error">{error || loadError}</p>}
    {servers === null && !loadError && <p className="mcp-config-hint">当前仅显示配置，刷新会连接已启用的服务。</p>}
    {!readConfig && !loading && !error && !loadError && !servers?.length && <p>当前没有配置 MCP 服务器。</p>}
    {authorizationUrl && <p className="mcp-auth-link">浏览器未打开？<a href={authorizationUrl} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); void openUrl(authorizationUrl).catch((value) => setError(errorMessage(value))); }}>继续 OAuth 登录</a></p>}
    {resourcePreview && <div className="mcp-resource-preview"><button onClick={() => setResourcePreview("")}>关闭预览</button><pre>{resourcePreview}</pre></div>}
  </>;
  return <div ref={panelRef} className={workspace ? "mcp-panel mcp-workspace" : "agent-command-panel mcp-panel"}
    role={workspace ? "region" : "dialog"} aria-label="MCP 服务器">
    {onClose && <header><strong>MCP 服务器</strong><span>{refreshButton}<button className="mcp-close" disabled={configBusy} onClick={onClose} aria-label="关闭 MCP" title="关闭"><X aria-hidden="true" /></button></span></header>}
    <div className="command-panel-list">
      {!workspace && feedback}
      {readConfig && writeConfig ? <McpConfigPanel refreshRevision={configRevision} read={readConfig} write={writeConfig}
        reload={reloadServers} onFormChange={handleForm} onAdded={workspace?.onAdded}
        workspace={workspace && { source: workspace.source, onSource: selectSource, query: workspace.query,
          refreshButton, feedback, pending: actionServer !== null, hasStatus: !loading && !loadError }}
        onChanged={configChanged} registrations={servers} renderServer={renderServer} />
        : [...groupRegistrations(servers ?? [])].map(([name, group]) => renderServer(name, group))}
    </div>
  </div>;
}
