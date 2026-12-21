import type { UserInput } from "../../generated/app-server/v2/UserInput";
import { historyProjectKey } from "../threads/historyGroups";
import type { PersonalPackage } from "./pluginPackages";

const packageSuffix = "@xizhou-local";
export const packageId = (name: string) => name + packageSuffix;
export const managedPackageName = (id?: string | null) =>
  id?.endsWith(packageSuffix) ? id.slice(0, -packageSuffix.length) : null;

export type PluginMode = "auto" | "always" | "off";
export const modeLabels = { auto: "按需", always: "常驻", off: "禁用" } as const;
export interface Scope { cwd?: string | null; threadId?: string | null }
export type Rule = { name: string; scope: string; mode: PluginMode };

function key(home: string) {
  if (!home) throw Error("插件目录尚未就绪。");
  return "xizhou.plugin-policy:" + historyProjectKey(home);
}

export function readRules(home: string): Rule[] {
  const raw = localStorage.getItem(key(home));
  if (raw === null) return [];
  const invalid = "插件选择设置损坏，已保留原数据。请检查本地存储。";
  let rules: Rule[];
  try { rules = JSON.parse(raw); }
  catch { throw Error(invalid); }
  if (!Array.isArray(rules) || rules.length > 2000 || rules.some(rule => !rule || typeof rule.name !== "string" ||
    typeof rule.scope !== "string" || typeof rule.mode !== "string" || !Object.prototype.hasOwnProperty.call(modeLabels, rule.mode))) {
    throw Error(invalid);
  }
  return rules;
}

export function scopeKey({ cwd, threadId }: Scope) {
  return threadId ? "thread:" + threadId : cwd ? "project:" + historyProjectKey(cwd) : "global";
}

export function writeRule(home: string, name: string, scope: string, mode: PluginMode | null) {
  const rules = readRules(home).filter(row => row.name !== name || row.scope !== scope);
  if (mode) rules.push({ name, scope, mode });
  if (rules.length > 2000) throw Error("已达 2000 条插件规则上限，请移除不再使用的覆盖设置。");
  localStorage.setItem(key(home), JSON.stringify(rules));
  return rules;
}

export function clearRules(home: string, name: string) {
  const rules = readRules(home);
  const remaining = rules.filter(rule => rule.name !== name);
  if (remaining.length !== rules.length) localStorage.setItem(key(home), JSON.stringify(remaining));
}

export function effectiveMode(rules: Rule[], name: string, scope: Scope): PluginMode {
  for (const id of [scopeKey(scope), scopeKey({ cwd: scope.cwd }), "global"]) {
    const rule = rules.find(row => row.scope === id && row.name === name);
    if (rule) return rule.mode;
  }
  return "auto";
}

export interface ThreadPlugins extends Scope {
  disabledPluginIds: string[];
  ephemeral: boolean;
}

export function referencesPlugin(input: UserInput[], id: string) {
  const prefix = id.split("@")[0] + ":";
  return input.some(item => item.type === "skill" ? item.name.startsWith(prefix)
    : item.type === "mention" && item.path === "plugin://" + id);
}

export function disabledForTurn(packages: PersonalPackage[], rules: Rule[], thread: ThreadPlugins, input: UserInput[]): string[] {
  const names = new Set<string>();
  const skills = new Set<string>();
  const mentions = new Set<string>();
  for (const item of input) {
    if (item.type === "mention") mentions.add(item.path);
    if (item.type === "skill") skills.add(item.name);
    if (item.type === "text") {
      for (const name of item.text.toLowerCase().match(/[a-z0-9_-]+/g) ?? []) names.add(name);
    }
  }
  const managed = new Set(packages.map(p => packageId(p.name)));
  const disabled = thread.disabledPluginIds.filter(id => !managed.has(id));
  for (const pkg of packages) {
    const mode = effectiveMode(rules, pkg.name, thread);
    const id = packageId(pkg.name);
    const explicit = mentions.has("plugin://" + id)
      || (skills.size > 0 && pkg.skills.some(skill => skills.has(pkg.name + ":" + skill)));
    if (thread.ephemeral || mode === "off") {
      if (explicit) throw Error("插件「" + pkg.name + "」已禁用，请移除所选插件或技能，或调整插件设置。");
      disabled.push(id);
      continue;
    }
    if (mode === "always" || explicit) continue;
    const matched = names.has(pkg.name) || pkg.skills.some(skill => names.has(skill))
      || pkg.mcpServers?.some(server => names.has(server));
    if (!matched) disabled.push(id);
  }
  return disabled;
}
