import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Server } from "lucide-react";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import { errorMessage } from "../../shared/errors";
import type { McpQuery, McpRegistration } from "../extensions/mcpConfig";

const authLabels: Record<McpServerStatus["authStatus"], string> = {
  unknown: "", unsupported: "无需登录", notLoggedIn: "未登录", bearerToken: "Token", oAuth: "OAuth",
};
const statusLabels = {
  notStarted: "未启动", starting: "连接中", connected: "已连接", authenticationRequired: "需要认证",
  failed: "连接失败", cancelled: "已取消", disabled: "已禁用", unknown: "状态未知", configured: "已配置",
};

interface Props {
  registration: McpRegistration;
  actions?: ReactNode;
  description?: string;
  disabled?: boolean;
  loadServers: (query?: McpQuery) => Promise<McpServerStatus[] | null>;
  busy: boolean;
  loggingIn: boolean;
  login: (server: McpServerStatus) => void;
  preview: (server: McpServerStatus, uri: string) => void;
}

export function McpServerRow({ registration, actions, description, disabled, loadServers, busy, loggingIn, login, preview }: Props) {
  const { name, environmentId, pluginId } = registration;
  const listed = "runtimeStatus" in registration ? registration : undefined;
  const inactive = listed?.runtimeStatus ? listed.runtimeStatus === "disabled" : disabled;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ forRow: McpRegistration; data?: McpServerStatus; error?: string }>();
  useEffect(() => {
    if (!open || inactive) {
      setOpen(false);
      setResult(undefined);
      return;
    }
    let current = true;
    void loadServers({ name, environmentId }).then(rows => {
      const data = rows?.find(row => row.name === name && (row.environmentId ?? null) === (environmentId ?? null)
        && (row.pluginId ?? null) === (pluginId ?? null));
      if (!data) throw Error("当前找不到此服务，请刷新列表。");
      if (current) setResult({ forRow: registration, data });
    }).catch(error => {
      if (current) setResult({ forRow: registration, error: errorMessage(error) });
    });
    return () => { current = false; };
  }, [open, inactive, registration, loadServers, name, environmentId, pluginId]);

  const details = result?.forRow === registration ? result : undefined;
  const server = details?.data ?? listed;
  const tools = Object.keys(server?.tools ?? {});
  const status = server?.runtimeStatus ?? listed?.runtimeStatus ?? (disabled ? "disabled" : server ? "unknown" : "configured");
  const source = pluginId ? "插件 · " + pluginId.split("@")[0] : description ?? "独立 · 其他配置";
  const subtitle = [source, environmentId != null && "环境：" + environmentId, server && authLabels[server.authStatus]].filter(Boolean).join(" · ");
  return <div className="mcp-server-entry">
    <div className="mcp-server-heading">
      <Server aria-hidden="true" />
      <div><strong title={name}>{name}</strong><small title={subtitle}>{subtitle}</small></div>
      <span className="mcp-connection-state" data-state={status}>{statusLabels[status]}</span>
      {actions}
    </div>
    {!inactive && <details className="mcp-server-details" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary><ChevronRight aria-hidden="true" />工具与资源
        <span>{server ? tools.length + " 个工具" : "展开时连接"}{details?.data && " · " + details.data.resources.length + " 个资源"}</span>
      </summary>
      {open && !details && <small role="status">正在读取…</small>}
      {details?.error && <p className="error" role="alert">{details.error}</p>}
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
