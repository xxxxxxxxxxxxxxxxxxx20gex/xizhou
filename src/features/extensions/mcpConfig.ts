import type { JsonValue } from "../../generated/app-server/serde_json/JsonValue";
import type { ConfigReadResponse } from "../../generated/app-server/v2/ConfigReadResponse";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import { errorMessage } from "../../shared/errors";
import type { PersonalPackage } from "./pluginPackages";
import { effectiveMode, packageId, readRules, type Scope } from "./pluginPolicy";

export type McpConfig = { [key: string]: JsonValue | undefined };
export type McpQuery = "discover" | Pick<McpServerStatus, "name" | "environmentId">;
type Declaration = Pick<McpServerStatus, "name" | "pluginId" | "environmentId">;
export type McpRegistration = McpServerStatus | Declaration;
export interface UserMcpConfig {
  version: string;
  servers: Record<string, McpConfig>;
  systemServers?: ReadonlySet<string>;
  declarations?: Declaration[];
}

export function matchMcpRegistration(registration: McpRegistration, rows: McpServerStatus[]): McpServerStatus | undefined {
  const { name, pluginId, environmentId } = registration;
  // A package only declares a name. Core supplies its environment on discovery.
  const unresolved = !!pluginId && !("runtimeStatus" in registration) && environmentId === undefined;
  const matches = rows.filter(row => row.name === name && (row.pluginId ?? null) === (pluginId ?? null)
    && (unresolved || (row.environmentId ?? null) === (environmentId ?? null)));
  return matches.length === 1 ? matches[0] : undefined;
}

export function mcpHttpUrl(endpoint: string) {
  const url = new URL(endpoint.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("请输入不含账号密码的 HTTP/HTTPS 地址。");
  const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
  if (url.protocol === "http:" && !loopback) throw new Error("远程 MCP 服务必须使用 HTTPS；HTTP 仅允许本机回环地址。");
  return url.href;
}

export function userMcpConfig({ layers }: Pick<ConfigReadResponse, "layers">, packages: PersonalPackage[] = []): UserMcpConfig {
  const layer = layers?.find((item) => item.name.type === "user" && !item.name.profile);
  if (!layer) throw new Error("未找到栖舟用户配置层，无法安全编辑 MCP。");
  const config = layer.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("用户配置格式无效。");
  const servers = config.mcp_servers ?? {};
  if (typeof servers !== "object" || !servers || Array.isArray(servers)) throw new Error("MCP 配置格式无效。");
  for (const server of Object.values(servers)) {
    if (!server || typeof server !== "object" || Array.isArray(server)) throw new Error("MCP 服务器配置格式无效。");
  }
  // Keep only names from other layers. A shared name alone cannot establish system ownership.
  const systemServers = new Set<string>();
  const personal = new Set<string>();
  for (const { name, config, disabledReason } of layers ?? []) {
    if (disabledReason || !config || typeof config !== "object" || Array.isArray(config)) continue;
    const entries = config.mcp_servers;
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) continue;
    const system = ["packagedDefaults", "system", "mdm", "enterpriseManaged",
      "legacyManagedConfigTomlFromFile", "legacyManagedConfigTomlFromMdm"].includes(name.type);
    for (const key of Object.keys(entries)) (system ? systemServers : personal).add(key);
  }
  for (const key of personal) systemServers.delete(key);
  const declarations: Declaration[] = [...systemServers, ...personal].map(name => ({ name, pluginId: null }));
  for (const pkg of packages) {
    for (const name of pkg.mcpServers ?? []) declarations.push({ name, pluginId: packageId(pkg.name) });
  }
  return { version: layer.version, servers: servers as Record<string, McpConfig>, systemServers, declarations };
}

interface EnabledMcpServer {
  name: string;
  source: string;
  mode: "enabled" | "auto";
}

export interface EnabledMcpList {
  servers: EnabledMcpServer[];
  error?: string;
}

// Use Core's merged configuration. A status probe can launch every enabled service.
export function enabledMcpServers(config: McpConfig,
  packages: PersonalPackage[], home: string, scope: Scope): EnabledMcpList {
  const servers: EnabledMcpServer[] = [];
  const entries = config.mcp_servers;
  if (entries && typeof entries === "object" && !Array.isArray(entries)) {
    for (const [name, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || entry.enabled === false) continue;
      const tools = entry.enabled_tools;
      const disabled = entry.disabled_tools;
      if (Array.isArray(tools) && tools.every(tool => Array.isArray(disabled) && disabled.includes(tool))) continue;
      servers.push({ name, source: entry.url ? "流式 HTTP" : "本地命令", mode: "enabled" });
    }
  }
  const plugins = config.plugins;
  let error: string | undefined;
  if (plugins && typeof plugins === "object" && !Array.isArray(plugins) && packages.some(pkg => pkg.mcpServers?.length)) {
    let rules;
    try { rules = readRules(home); }
    catch (value) { error = errorMessage(value); }
    for (const pkg of packages) {
      if (!rules || !pkg.mcpServers?.length) continue;
      const plugin = plugins[packageId(pkg.name)];
      if (!plugin || typeof plugin !== "object" || Array.isArray(plugin) || plugin.enabled !== true) continue;
      const mode = effectiveMode(rules, pkg.name, scope);
      if (mode === "off") continue;
      for (const name of pkg.mcpServers) {
        servers.push({ name, source: "插件 · " + pkg.name, mode: mode === "auto" ? "auto" : "enabled" });
      }
    }
  }
  return { servers: servers.sort((a, b) => a.name.localeCompare(b.name)), error };
}

export function mcpKey(name: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw new Error("服务器名称只能使用 1–64 个字母、数字、下划线或连字符。");
  return `mcp_servers.${name}`;
}

export function bearerEnv(name: string) {
  mcpKey(name);
  return `CS_MCP_${Array.from(name, (char) => char.charCodeAt(0).toString(16).toUpperCase()).join("")}`;
}
