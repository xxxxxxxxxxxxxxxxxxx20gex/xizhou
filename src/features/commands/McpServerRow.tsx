import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { ChevronRight, Server } from "lucide-react";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import { errorMessage } from "../../shared/errors";
import { matchMcpRegistration, type McpConfig, type McpQuery, type McpRegistration } from "../extensions/mcpConfig";

const authLabels: Record<McpServerStatus["authStatus"], string> = {
  unknown: "", unsupported: "无需登录", notLoggedIn: "未登录", bearerToken: "Token", oAuth: "OAuth",
};
const statusLabels = {
  notStarted: "未启动", starting: "连接中", connected: "已连接", authenticationRequired: "需要认证",
  failed: "连接失败", cancelled: "已取消", disabled: "已禁用", unknown: "状态未知", configured: "已配置",
};

interface Props {
  registration: McpRegistration;
  refreshRevision: number;
  actions?: ReactNode;
  config?: McpConfig;
  loadServers: (query: McpQuery) => Promise<McpServerStatus[]>;
  busy: boolean;
  loggingIn: boolean;
  login: (server: McpServerStatus) => void;
  preview: (server: McpServerStatus, uri: string) => void;
}

function sourceLabel(pluginId: string | null, config?: McpConfig): string {
  if (pluginId) return "插件 · " + pluginId.split("@")[0];
  if (!config) return "独立 · 其他配置";
  return config.url ? "独立 · 流式 HTTP" : "独立 · 本地命令";
}

export function McpServerRow({ registration, refreshRevision, actions, config, loadServers, busy, loggingIn, login, preview }: Props) {
  const { name, pluginId } = registration;
  const disabled = config?.enabled === false;
  const listed = "runtimeStatus" in registration ? registration : undefined;
  const inactive = listed?.runtimeStatus ? listed.runtimeStatus === "disabled" : disabled;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ revision: number; data?: McpServerStatus; error?: string }>();
  // The row key already scopes name, plugin and environment. A config reread is not another probe.
  const readDetails = useEffectEvent(async () => {
    const rows = await loadServers({ name, environmentId: registration.environmentId });
    const data = matchMcpRegistration(registration, rows);
    if (!data) throw Error("无法确定对应的服务，请刷新列表。");
    return data;
  });
  useEffect(() => {
    if (inactive) {
      setOpen(false);
      setResult(undefined);
      return;
    }
    if (!open) return;
    let current = true;
    void readDetails().then(data => {
      if (current) setResult({ revision: refreshRevision, data });
    }).catch(error => {
      if (current) setResult({ revision: refreshRevision, error: errorMessage(error) });
    });
    return () => { current = false; };
  }, [open, inactive, refreshRevision]);

  const details = result?.revision === refreshRevision ? result : undefined;
  const server = details?.data ?? listed;
  const tools = Object.keys(server?.tools ?? {});
  const fallback = server ? "unknown" : "configured";
  const status = server?.runtimeStatus ?? listed?.runtimeStatus ?? (disabled ? "disabled" : fallback);
  const source = sourceLabel(pluginId, config);
  const environmentId = server?.environmentId ?? registration.environmentId;
  const subtitle = [source, environmentId != null && "环境：" + environmentId, server && authLabels[server.authStatus]].filter(Boolean).join(" · ");
  return <div className="mcp-server-entry">
    <div className="mcp-server-heading">
      <Server aria-hidden="true" />
      <div><strong title={name}>{name}</strong><small title={subtitle}>{subtitle}</small></div>
      <span className="mcp-connection-state" data-state={status}>{statusLabels[status]}</span>
      {actions}
    </div>
    {!inactive && <details className="mcp-server-details" onToggle={event => {
      if (event.currentTarget.open) setResult(undefined);
      setOpen(event.currentTarget.open);
    }}>
      <summary><ChevronRight aria-hidden="true" />工具与资源
        <span>{server ? tools.length + " 个工具" : "展开时连接"}{details?.data && " · " + details.data.resources.length + " 个资源"}</span>
      </summary>
      {open && !details && <small role="status">正在读取…</small>}
      {open && details?.error && <p className="error" role="alert">{details.error}</p>}
      {open && server && !details?.error && <>
        <div className="mcp-tool-list">{tools.length ? tools.map(tool => <code key={tool}>{tool}</code>)
          : !server.toolsError && <small>暂无可用工具</small>}</div>
        {server.toolsError && <p className="error">{server.toolsError}</p>}
        {server.resources.length > 0 && <div className="mcp-resource-list">{server.resources.map(resource =>
          <button key={resource.uri} title={resource.uri} disabled={busy}
            onClick={() => preview(server, resource.uri)}>{resource.title ?? resource.name}</button>)}</div>}
      </>}
    </details>}
    {status !== "disabled" && server?.authStatus === "notLoggedIn" && <button className="secondary-button"
      disabled={busy} onClick={() => login(server)}>{loggingIn ? "正在登录…" : "OAuth 登录"}</button>}
  </div>;
}
