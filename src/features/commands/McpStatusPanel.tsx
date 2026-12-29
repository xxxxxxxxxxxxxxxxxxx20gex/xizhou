import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import type { ResourceContent } from "../../generated/app-server/ResourceContent";
import { errorMessage } from "../../shared/errors";
import { safeHttpUrl } from "../../shared/externalUrl";
import type { CatalogSource } from "./CatalogTabs";
import { McpServerRow } from "./McpServerRow";
import { McpConfigPanel } from "./McpConfigPanel";
import "./ExtensionManagement.css";
import "./McpManagement.css";
import type { UserMcpConfig, McpConfig, McpQuery, McpRegistration } from "../extensions/mcpConfig";

export interface McpWorkspaceActions {
  loadServers: (query: McpQuery) => Promise<McpServerStatus[]>;
  loginServer: (name: string, environmentId?: string | null) => Promise<string>;
  reloadServers: () => Promise<void>;
  readResource: (server: string, uri: string, environmentId?: string | null) => Promise<ResourceContent[]>;
  readConfig: () => Promise<UserMcpConfig>;
  writeConfig: (name: string, value: McpConfig | null, version: string) => Promise<void | { warning: string | null }>;
  onChanged: () => void;
  revision: number;
}

interface Workspace {
  active: boolean;
  source: CatalogSource;
  onSource: (source: CatalogSource) => void;
  query: string;
  onFormChange: (state: { busy: boolean; editing: boolean }) => void;
  onAdded: () => void;
}
type Props = McpWorkspaceActions & { workspace: Workspace };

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

export function McpStatusPanel({ loadServers, loginServer, reloadServers, readResource, workspace, readConfig, writeConfig, onChanged, revision }: Props) {
  const lifecycle = useRef(0);
  const [inventory, setInventory] = useState<{ revision: number; rows: McpServerStatus[] }>();
  const servers = inventory && inventory.revision === revision ? inventory.rows : null;
  const [error, setError] = useState("");
  const [actionServer, setActionServer] = useState<string | null>(null);
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const [resourcePreview, setResourcePreview] = useState("");
  const [refreshRevision, setRefreshRevision] = useState(0);

  useEffect(() => {
    setActionServer(null);
    setAuthorizationUrl("");
    const generation = lifecycle.current;
    return () => { lifecycle.current = generation + 1; };
  }, [loadServers, revision]);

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
      const rows = await loadServers("discover");
      if (generation !== lifecycle.current) return;
      setInventory({ revision, rows });
      setRefreshRevision(value => value + 1);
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

  function renderServer(rows: McpRegistration[], actions?: ReactNode, config?: McpConfig) {
    return rows.map(server => {
      const editable = server.environmentId == null && !server.pluginId;
      const key = JSON.stringify([server.name, server.environmentId, server.pluginId, revision]);
      return <McpServerRow key={key} registration={server} refreshRevision={refreshRevision}
        actions={editable && actions}
        config={editable ? config : undefined}
        loadServers={loadServers} busy={actionServer !== null} loggingIn={actionServer === key}
        login={entry => void login(entry, key)} preview={previewResource} />;
    });
  }

  function configChanged() {
    setInventory(undefined);
    onChanged();
  }

  function selectSource(source: CatalogSource) {
    if (workspace.source === source) return;
    setResourcePreview("");
    setAuthorizationUrl("");
    setError("");
    workspace.onSource(source);
  }

  const refreshButton = <button className="mcp-refresh" title="重新加载配置并检查所有已启用的服务" disabled={actionServer !== null}
    onClick={() => void reload()}><RefreshCw aria-hidden="true" />刷新</button>;
  const feedback = <>
    {error && <p className="error">{error}</p>}
    {servers === null && <p className="mcp-config-hint">刷新可能启动所有已启用的服务。</p>}
    {authorizationUrl && <p className="mcp-auth-link">浏览器未打开？<a href={authorizationUrl} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); void openUrl(authorizationUrl).catch((value) => setError(errorMessage(value))); }}>继续 OAuth 登录</a></p>}
    {resourcePreview && <div className="mcp-resource-preview"><button onClick={() => setResourcePreview("")}>关闭预览</button><pre>{resourcePreview}</pre></div>}
  </>;
  return <div className="mcp-panel mcp-workspace" role="region" aria-label="MCP 服务器">
    <McpConfigPanel refreshRevision={refreshRevision} catalogRevision={revision} visible={workspace.active}
      read={readConfig} write={writeConfig} reload={reloadServers} onFormChange={workspace.onFormChange} onAdded={workspace.onAdded}
      workspace={{ source: workspace.source, onSource: selectSource, query: workspace.query,
        refreshButton, feedback, pending: actionServer !== null }}
      onChanged={configChanged} registrations={servers} renderServer={renderServer} />
  </div>;
}
