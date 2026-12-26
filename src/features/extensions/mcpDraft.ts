import { bearerEnv, mcpHttpUrl, type McpConfig } from "./mcpConfig";

export type Field = "args" | "env" | "env_vars" | "http_headers" | "env_http_headers";
interface Entry { key: string; value: string; source?: "remote" | "local"; preserved?: boolean }
export interface McpDraft {
  name: string;
  transport: "stdio" | "http";
  command: string;
  cwd: string;
  url: string;
  auth: "vault" | "variable" | "none";
  bearer: string;
  rows: Record<Field, Entry[]>;
}

const sensitive = /(?:^|[-_])(authorization|cookie|token|api[-_]?key|password|secret)(?:$|[-_])/i;

function pairs(value: McpConfig[string], literal = true): Entry[] {
  if (value == null) return [];
  if (typeof value !== "object" || Array.isArray(value)) throw Error("无法编辑非键值格式的配置。");
  return Object.entries(value).map(([key, value]) => {
    if (typeof value !== "string") throw Error("无法编辑非文本的环境变量或请求头。");
    return literal && sensitive.test(key) ? { key, value: "", preserved: true } : { key, value };
  });
}

function list(value: McpConfig[string], sources = false): Entry[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw Error("参数或传递变量的格式无效。");
  return value.map(item => {
    if (typeof item === "string") return { key: "", value: item };
    if (sources && item && typeof item === "object" && !Array.isArray(item)
      && typeof item.name === "string" && (item.source === "remote" || item.source === "local")
      && Object.keys(item).length === 2) return { key: "", value: item.name, source: item.source };
    throw Error("当前配置包含无法编辑的参数或传递变量，请在配置文件中修改。");
  });
}

export function mcpDraft(name: string, original: McpConfig): McpDraft {
  const bearer = String(original.bearer_token_env_var ?? "");
  const managed = bearer && name && bearer === bearerEnv(name);
  return {
    name, transport: original.url ? "http" : "stdio", command: String(original.command ?? ""),
    url: String(original.url ?? ""), cwd: String(original.cwd ?? ""),
    auth: managed || !original.url ? "vault" : bearer ? "variable" : "none", bearer: managed ? "" : bearer,
    rows: { args: list(original.args), env_vars: list(original.env_vars, true), env: pairs(original.env),
      http_headers: pairs(original.http_headers), env_http_headers: pairs(original.env_http_headers, false) },
  };
}

function variable(name: string) {
  const key = name.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw Error("请填写有效的环境变量名，例如 MCP_TOKEN。");
  if (/^(OPENAI_API_KEY$|XIZHOU_KEY_|CS_MCP_)/i.test(key)) throw Error("不能引用栖舟的内部凭据变量。");
  return key;
}

function unique(seen: Set<string>, key: string) {
  const normalized = key.toLowerCase();
  if (seen.has(normalized)) throw Error("存在重复的请求头或环境变量名，请检查大小写。");
  seen.add(normalized);
}

function readPairs(field: "env" | "http_headers" | "env_http_headers", rows: Entry[], seen: Set<string>, original: McpConfig) {
  return Object.fromEntries(rows.map(row => {
    const key = row.key.trim();
    const header = field !== "env";
    if (header && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)) throw Error("请填写有效的请求头名称。");
    if (!header) variable(key);
    unique(seen, key);
    if (row.preserved) {
      const values = original[field];
      if (values && typeof values === "object" && !Array.isArray(values) && typeof values[key] === "string") return [key, values[key]];
      throw Error("原配置已变化，请重新编辑。");
    }
    if (/[\r\n\0]/.test(row.value)) throw Error("请求头和环境变量值不能包含换行符或空字符。");
    if (header && !row.value.trim()) throw Error("请填写请求头的值或删除空行。");
    if (field !== "env_http_headers" && sensitive.test(key)) {
      throw Error("敏感值请改用环境变量引用或 Windows 凭据。");
    }
    return [key, field === "env_http_headers" ? variable(row.value) : row.value];
  }));
}

export function buildMcpConfig(draft: McpDraft, original: McpConfig, newToken: boolean): McpConfig {
  const { rows } = draft;
  const value = { ...original };
  const seen = new Set<string>();
  for (const key of ["command", "args", "env", "env_vars", "cwd", "url", "bearer_token_env_var", "http_headers", "env_http_headers"]) {
    delete value[key];
  }
  if (draft.transport === "stdio") {
    if (!draft.command.trim()) throw Error("请输入可执行命令。");
    if (original.url) {
      for (const key of ["auth", "http_headers_helper", "scopes", "oauth_resource"]) delete value[key];
    }
    value.command = draft.command.trim();
    value.args = rows.args.map(row => row.value);
    if (rows.env.length) value.env = readPairs("env", rows.env, seen, original);
    value.env_vars = rows.env_vars.map(row => {
      const name = variable(row.value);
      unique(seen, name);
      return row.source ? { name, source: row.source } : name;
    });
    if (draft.cwd.trim()) value.cwd = draft.cwd.trim();
    return value;
  }
  if (!draft.url.trim()) throw Error("请输入 HTTP 地址。");
  value.url = mcpHttpUrl(draft.url);
  if (draft.auth === "variable") value.bearer_token_env_var = variable(draft.bearer);
  if (draft.auth === "vault" && (newToken || original.bearer_token_env_var === bearerEnv(draft.name.trim()))) {
    value.bearer_token_env_var = bearerEnv(draft.name.trim());
  }
  if (value.bearer_token_env_var) seen.add("authorization");
  for (const field of ["http_headers", "env_http_headers"] as const) {
    if (rows[field].length) value[field] = readPairs(field, rows[field], seen, original);
  }
  if (typeof original.url === "string" && new URL(original.url).origin !== new URL(value.url).origin
    && (value.http_headers || value.env_http_headers || value.http_headers_helper || value.auth
      || value.bearer_token_env_var)) {
    throw Error("更换服务地址前，请先移除原来的认证与请求头，或新建服务器。");
  }
  return value;
}
