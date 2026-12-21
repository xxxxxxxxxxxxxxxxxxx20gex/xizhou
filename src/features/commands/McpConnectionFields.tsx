import { Plus, Trash2 } from "lucide-react";
import { useRef, type Ref } from "react";
import type { Field, McpDraft } from "../extensions/mcpDraft";

interface Props {
  draft: McpDraft;
  editing: boolean;
  update: (values: Partial<McpDraft>) => void;
  tokenRef: Ref<HTMLInputElement>;
}

const fields = {
  args: ["参数", "添加参数", "", "参数值"],
  env: ["环境变量", "添加环境变量", "变量名", "值"],
  env_vars: ["传递环境变量", "添加变量", "", "环境变量名"],
  http_headers: ["请求头", "添加请求头", "请求头名称", "值"],
  env_http_headers: ["来自环境变量的请求头", "添加变量", "请求头名称", "环境变量名"],
} as const;

function Rows({ field, draft, update }: Pick<Props, "draft" | "update"> & { field: Field }) {
  const [title, add, keyLabel, valueLabel] = fields[field];
  const rows = draft.rows[field];
  const group = useRef<HTMLDivElement>(null);
  function change(items: typeof rows) {
    update({ rows: { ...draft.rows, [field]: items } });
  }
  function focus(index: number) {
    requestAnimationFrame(() => {
      const root = group.current;
      const target = root?.querySelectorAll(".mcp-entry")[index]?.querySelector("input") ?? root?.querySelector("button.mcp-add-row");
      if (target instanceof HTMLElement) target.focus();
    });
  }
  return <div className="mcp-entries" ref={group} role="group" aria-label={title}>
    <div className="mcp-entries-title"><strong>{title}</strong>
      <button type="button" className="mcp-add-row" onClick={() => {
        change([...rows, { key: "", value: "" }]);
        focus(rows.length);
      }}><Plus aria-hidden="true" />{add}</button>
    </div>
    {rows.map((row, index) => {
      function edit(prop: "key" | "value", value: string) {
        change(rows.map((item, i) => i === index ? { ...item, [prop]: value } : item));
      }
      const label = title + " " + (index + 1);
      return <div className="mcp-entry" key={index}>
        {keyLabel && <input aria-label={label + " " + keyLabel} placeholder={keyLabel} value={row.key} readOnly={row.preserved}
          onChange={event => edit("key", event.target.value)} />}
        {row.source && <span>{row.source === "remote" ? "远程" : "本机"}</span>}
        <input aria-label={label + " " + valueLabel} placeholder={row.preserved ? "保留原配置，建议改用环境变量" : valueLabel}
          value={row.value} readOnly={row.preserved}
          onChange={event => edit("value", event.target.value)} />
        <button type="button" aria-label={"删除" + label} onClick={() => {
          change(rows.filter((_, i) => i !== index));
          focus(Math.min(index, rows.length - 2));
        }}><Trash2 aria-hidden="true" /></button>
      </div>;
    })}
  </div>;
}

export function McpConnectionFields({ draft, editing, update, tokenRef }: Props) {
  const http = draft.transport === "http";
  return <>
    <label>服务器名称<input autoFocus={!editing} required value={draft.name} disabled={editing}
      placeholder="例如 browser-tools" onChange={event => update({ name: event.target.value })} /></label>
    <div className="mcp-transport">
      <strong>连接方式</strong>
      <div role="group" aria-label="连接方式">
        <button type="button" aria-pressed={!http} onClick={() => update({ transport: "stdio" })}>STDIO</button>
        <button type="button" aria-pressed={http} onClick={() => update({ transport: "http" })}>流式 HTTP</button>
      </div>
    </div>
    {http ? <>
      <label>HTTP 地址<input autoFocus={editing} required value={draft.url} placeholder="https://example.com/mcp"
        onChange={event => update({ url: event.target.value })} /></label>
      <div className="mcp-auth">
        <label>认证方式<select value={draft.auth} onChange={event => update({ auth: event.target.value as McpDraft["auth"] })}>
          <option value="vault">Windows 凭据</option>
          <option value="variable">环境变量</option>
          <option value="none">不指定 Bearer</option>
        </select></label>
        {draft.auth === "vault" && <label>Bearer Token<input type="password" ref={tokenRef} autoComplete="new-password" key={draft.url}
          placeholder={editing ? "留空不新增或替换 Token" : "可选，保存到 Windows 凭据管理器"} /></label>}
        {draft.auth === "variable" && <label>Bearer 令牌环境变量<input required value={draft.bearer}
          placeholder="MCP_BEARER_TOKEN" onChange={event => update({ bearer: event.target.value })} /></label>}
      </div>
      <Rows field="http_headers" draft={draft} update={update} />
      <Rows field="env_http_headers" draft={draft} update={update} />
    </> : <>
      <label>可执行命令<input autoFocus={editing} required value={draft.command} placeholder="例如 npx、uvx 或程序完整路径"
        onChange={event => update({ command: event.target.value })} /></label>
      <Rows field="args" draft={draft} update={update} />
      <Rows field="env" draft={draft} update={update} />
      <Rows field="env_vars" draft={draft} update={update} />
      <label>工作目录<input value={draft.cwd} placeholder="可选，填写本机目录路径" onChange={event => update({ cwd: event.target.value })} /></label>
    </>}
    <p className="mcp-form-hint">{http ? "固定请求头" : "参数和固定环境变量"}会明文保存。密钥请用环境变量{http && "或 Windows 凭据"}。</p>
  </>;
}
