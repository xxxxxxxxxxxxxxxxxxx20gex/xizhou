import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../../shared/errors";
import { bearerEnv, mcpHttpUrl, mcpKey, type McpConfig, type McpRegistration, type UserMcpConfig } from "../extensions/mcpConfig";
import { CatalogTabs, catalogSources, type CatalogSource } from "./CatalogTabs";

const tokenRestartHint = "新 Token 需重启栖舟。请等任务结束后，右键托盘图标选择「退出栖舟」，再重新打开。";

interface Props {
  read: () => Promise<UserMcpConfig>;
  write: (name: string, value: McpConfig | null, version: string) => Promise<void | { warning: string | null }>;
  reload: () => Promise<void>;
  onFormChange: (busy: boolean, editing: boolean) => void;
  onAdded?: () => void;
  onChanged: () => void;
  registrations: McpRegistration[] | null;
  refreshRevision: number;
  workspace?: {
    source: CatalogSource;
    onSource: (source: CatalogSource) => void;
    query: string;
    refreshButton: ReactNode;
    feedback: ReactNode;
    pending: boolean;
    hasStatus: boolean;
  };
  renderServer: (servers: McpRegistration[], actions?: ReactNode, config?: McpConfig) => ReactNode;
}

function groupRegistrations(registrations: McpRegistration[] | null, config: UserMcpConfig | null): Map<string, McpRegistration[]> {
  const groups = new Map<string, McpRegistration[]>();
  for (const server of registrations ?? config?.declarations ?? []) {
    const group = groups.get(server.name);
    if (group) group.push(server);
    else groups.set(server.name, [server]);
  }
  for (const name of Object.keys(config?.servers ?? {})) {
    const group = groups.get(name) ?? [];
    if (!group.some(server => server.environmentId == null && !server.pluginId)) {
      groups.set(name, [{ name, pluginId: null }, ...group]);
    }
  }
  return groups;
}

function serverRows(config: UserMcpConfig | null, groups: Map<string, McpRegistration[]>, workspace: Props["workspace"]) {
  const system = workspace?.source === "系统内置";
  const query = workspace?.query ?? "";
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, group]) => {
    const matches = name.toLowerCase().includes(query);
    const value = config && Object.prototype.hasOwnProperty.call(config.servers, name) ? config.servers[name] : undefined;
    const servers = workspace ? group.filter(server => {
      if (!matches && !server.pluginId?.split("@")[0].toLowerCase().includes(query)) return false;
      const builtin = server.pluginId ? server.pluginId.endsWith("@openai-primary-runtime")
        : !value && server.environmentId == null && !!config?.systemServers?.has(name);
      return builtin === system;
    }) : group;
    return servers.length ? [{ name, value, servers }] : [];
  });
}

export function McpConfigPanel({ read, write, reload, onFormChange, onChanged, onAdded, registrations, renderServer, refreshRevision, workspace }: Props) {
  const [config, setConfig] = useState<UserMcpConfig | null>(null);
  const [editor, setEditor] = useState<{ server: string | null; snapshot: UserMcpConfig } | null>(null);
  const editorOpen = editor !== null;
  const editing = editor?.server ?? null;
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState("stdio");
  const [endpoint, setEndpoint] = useState("");
  const [args, setArgs] = useState("[]");
  const [envVars, setEnvVars] = useState("");
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [failedReload, setFailedReload] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const tokenRef = useRef<HTMLInputElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);

  useLayoutEffect(() => { onFormChange(busy, editorOpen); }, [busy, editorOpen, onFormChange]);

  useEffect(() => {
    if (confirmDelete) deleteDialog.current?.showModal();
    else deleteDialog.current?.close();
  }, [confirmDelete]);

  useEffect(() => {
    let active = true;
    void read().then((value) => {
      if (active) { setConfig(value); setReadError(""); }
    }).catch((value) => { if (active) setReadError(errorMessage(value)); });
    return () => { active = false; };
  }, [read, revision, refreshRevision]);

  async function reloadSavedConfig() {
    try { await reload(); setFailedReload(null); }
    catch { setFailedReload(refreshRevision); }
  }

  function closeEditor() {
    setEditor(null); setError("");
    requestAnimationFrame(() => addButton.current?.focus());
  }

  function edit(server: string | null) {
    if (!config) return;
    setEditor({ server, snapshot: config });
    setError(""); setNotice(""); setConfirmDelete(null);
    const value = server ? config.servers[server] : undefined;
    setName(server ?? "");
    setTransport(value?.url ? "http" : "stdio");
    setEndpoint(String(value?.url ?? value?.command ?? ""));
    setArgs(JSON.stringify(value?.args ?? []));
    setEnvVars(Array.isArray(value?.env_vars) ? value.env_vars.join(", ") : "");
    if (tokenRef.current) tokenRef.current.value = "";
  }

  function buildConfig(server: string, original: McpConfig, newToken: boolean): McpConfig {
    const value = { ...original };
    delete value.command; delete value.args; delete value.url;
    if (transport === "http") {
      value.url = mcpHttpUrl(endpoint);
      delete value.env_vars; delete value.env; delete value.cwd;
      if (newToken) value.bearer_token_env_var = bearerEnv(server);
    } else {
      const parsed: unknown = JSON.parse(args);
      if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) throw new Error("参数必须是 JSON 字符串数组。");
      const variables = envVars.split(",").map((item) => item.trim()).filter(Boolean);
      if (variables.some((item) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(item))) throw new Error("环境变量名格式无效；请使用逗号分隔。");
      value.command = endpoint.trim(); value.args = parsed; value.env_vars = variables;
      delete value.bearer_token_env_var; delete value.http_headers; delete value.env_http_headers;
    }
    return value;
  }

  async function save() {
    if (!config || !editor || saving.current) return;
    saving.current = true;
    const secret = transport === "http" ? tokenRef.current?.value : undefined;
    setBusy(true); setError(""); setNotice("");
    let configSaved = false;
    let writeAttempted = false;
    try {
      const server = name.trim();
      mcpKey(server);
      if (!editing && Object.prototype.hasOwnProperty.call(config.servers, server)) throw new Error("同名服务器已存在，请点击编辑。");
      if (!endpoint.trim()) throw new Error("请输入命令或 HTTP 地址。");
      if (secret && /[\r\n\0]/.test(secret)) throw new Error("Token 不能包含换行符或空字符。");
      const original = editing ? editor.snapshot.servers[editing] : { enabled: true };
      const value = buildConfig(server, original, !!secret);
      writeAttempted = true;
      const result = await write(server, value, editor.snapshot.version);
      configSaved = true;
      if (secret) {
        await invoke("save_mcp_secret", { name: server, secret });
      }
      setNotice([result?.warning, secret && tokenRestartHint].filter(Boolean).join(" "));
      closeEditor();
      await reloadSavedConfig();
    } catch (value) {
      if (configSaved) setEditor(null);
      setError(configSaved ? "配置已保存，但凭据保存失败。请重新编辑并输入 Token。" : errorMessage(value));
    } finally {
      if (tokenRef.current) tokenRef.current.value = "";
      if (configSaved) {
        if (!editing) onAdded?.();
        onChanged();
      }
      if (writeAttempted) setRevision((value) => value + 1);
      setBusy(false); saving.current = false;
    }
  }

  async function change(server: string, value: McpConfig | null) {
    if (!config || saving.current) return;
    saving.current = true;
    setBusy(true); setError(""); setNotice("");
    let saved = false;
    try {
      const result = await write(server, value, config.version); saved = true;
      if (value === null) {
        await invoke("save_mcp_secret", { name: server, secret: null });
        setNotice("MCP 配置与栖舟保存的 Token 已删除；运行中进程的旧环境变量在下次重启时清除。OAuth 授权由服务端管理。");
        setConfirmDelete(null);
      }
      await reloadSavedConfig();
      if (result?.warning) setNotice(result.warning);
    } catch (failure) { setError(saved ? "配置已删除，但凭据清理失败，请重新保存同名配置后重试删除。" : errorMessage(failure)); }
    finally {
      if (saved) onChanged();
      setRevision(current => current + 1);
      setBusy(false);
      saving.current = false;
    }
  }

  const submitLabel = editing ? "保存修改" : "添加服务器";
  const groups = useMemo(() => groupRegistrations(registrations, config), [registrations, config]);
  const visible = editorOpen || (!config && !readError) ? [] : serverRows(config, groups, workspace);
  const add = <button ref={addButton} className="mcp-primary" type="button" disabled={busy || !config}
    onClick={() => edit(null)}><Plus aria-hidden="true" />添加服务器</button>;
  const list = <>
    {workspace?.feedback}
    {error && !confirmDelete && <p className="error" role="alert">{error}</p>}
    {failedReload === refreshRevision && <p className="error" role="alert">配置已保存，但 MCP 重新加载失败。请点击「刷新」重试。</p>}
    {notice && <p role="status">{notice}</p>}
    {!config && !readError && <p role="status">正在读取配置…</p>}
    {readError && <p className="error" role="alert">{readError} <button type="button" disabled={busy} onClick={() => setRevision((value) => value + 1)}>重新读取配置</button></p>}
    {visible.map(({ name, value, servers }) => <div key={name} className="mcp-managed-server">
      {renderServer(servers, value && <div className="mcp-row-actions">
        <button type="button" title="编辑" aria-label={`编辑 ${name}`} disabled={busy} onClick={() => edit(name)}><Pencil aria-hidden="true" /></button>
        <button type="button" title="删除" aria-label={`删除 ${name}`} disabled={busy} onClick={() => setConfirmDelete(name)}><Trash2 aria-hidden="true" /></button>
        <button className="skill-enable-switch" type="button" role="switch" aria-label={`启用 ${name}`} aria-checked={value.enabled !== false} disabled={busy} onClick={() => void change(name, { ...value, enabled: value.enabled === false })}><span /></button>
      </div>, value)}
    </div>)}
    {config && !readError && (!workspace || workspace.hasStatus) && !visible.length && <div className="mcp-empty" role="status">
      {workspace?.query ? "没有匹配的 MCP 服务器" : workspace?.source === "系统内置"
        ? "当前环境没有内置 MCP 服务。" : "尚未添加服务器。点击“添加服务器”连接本地工具或 HTTP 服务。"}
    </div>}
  </>;
  return <section className="mcp-config-panel">
    {!editorOpen && (workspace
      ? <CatalogTabs label="MCP 来源" tabs={catalogSources} value={workspace.source} onSelect={workspace.onSource}
          disabled={busy || workspace.pending}
          actions={<div className="mcp-source-actions">{workspace.refreshButton}{add}</div>}>{list}</CatalogTabs>
      : <><header className="mcp-config-toolbar">{add}</header>{list}</>)}
    {editorOpen && <header className="mcp-config-toolbar">
      <button type="button" disabled={busy} onClick={closeEditor}><ArrowLeft aria-hidden="true" />返回列表</button>
      <strong>{editing ? `编辑 ${editing}` : "添加服务器"}</strong>
      {workspace?.refreshButton}
    </header>}
    {editorOpen && workspace?.feedback}
    {editorOpen && <form className="mcp-config-form" onChange={() => setError("")} onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy || !config}>
        <label>服务器名称<input autoFocus={editing === null} required value={name} disabled={editing !== null} placeholder="例如：browser-tools" onChange={(event) => setName(event.target.value)} /></label>
        <label>连接方式<select value={transport} onChange={(event) => { setTransport(event.target.value); setEndpoint(""); }}><option value="stdio">本地命令（stdio）</option><option value="http">HTTP</option></select></label>
        <label>{transport === "http" ? "HTTP 地址" : "可执行命令"}<input autoFocus={editing !== null} required value={endpoint} placeholder={transport === "http" ? "https://example.com/mcp" : "例如：npx、uvx 或程序完整路径"} onChange={(event) => setEndpoint(event.target.value)} /></label>
        {transport === "stdio" ? <><label>参数（JSON 数组）<input value={args} onChange={(event) => setArgs(event.target.value)} /></label><label>传入的环境变量名（逗号分隔）<input value={envVars} onChange={(event) => setEnvVars(event.target.value)} /></label></> : <label>Bearer Token（留空保留现有凭据）<input type="password" ref={tokenRef} autoComplete="new-password" /></label>}
        <p className="mcp-form-hint">{transport === "http" ? "Token 存入 Windows 凭据管理器，留空保留现有凭据。" : "参数使用 JSON 字符串数组；环境变量填写名称，不在这里输入密钥。"}</p>
      </fieldset>
      <div className="extension-actions">
        {(error || readError) && <span className="error" role="alert">{error || readError}</span>}
        <button type="button" disabled={busy} onClick={closeEditor}>取消</button>
        <button className="mcp-primary" disabled={busy || !config} type="submit">{busy ? "正在保存" : submitLabel}</button>
      </div>
    </form>}
    <dialog ref={deleteDialog} className="mcp-delete-confirm" aria-labelledby="mcp-delete-title" onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (!busy) setConfirmDelete(null); }}>
      <h2 id="mcp-delete-title">删除 {confirmDelete}？</h2><p>将移除此服务器配置和栖舟保存的 Token，OAuth 授权仍由服务端管理。</p>
      {error && <p className="error" role="alert">{error}</p>}
      <footer><button autoFocus disabled={busy} onClick={() => setConfirmDelete(null)}>取消</button><button className="mcp-delete-action" disabled={busy} onClick={() => { if (confirmDelete) void change(confirmDelete, null); }}>确认删除</button></footer>
    </dialog>
  </section>;
}
