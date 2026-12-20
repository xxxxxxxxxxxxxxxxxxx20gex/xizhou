import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { historyProjectKey } from "../threads/historyGroups";

export type Member =
  | { type: "skill"; path: string; name: string; pluginId: string | null }
  | { type: "mcp"; name: string };

export interface PluginGroup {
  id: string;
  name: string;
  members: Member[];
}

export function memberKey(member: Member) {
  return member.type === "mcp" ? "mcp:" + member.name
    : JSON.stringify([member.pluginId, historyProjectKey(member.path), member.name]);
}

export function skillMember(skill: SkillMetadata): Member {
  return { type: "skill", path: skill.path, name: skill.name, pluginId: skill.pluginId ?? null };
}

function validText(value: unknown, max: number) {
  return typeof value === "string" && value.trim() && value.length <= max && !/[\r\n\0]/.test(value);
}

function validate(groups: PluginGroup[]) {
  if (!Array.isArray(groups) || groups.length > 200) throw new Error("个人组合格式错误或超过 200 个。");
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const group of groups) {
    if (!group || !validText(group.id, 64) || ids.has(group.id)) throw new Error("组合标识无效。");
    ids.add(group.id);
    if (!validText(group.name, 48)) throw new Error("组合名称应为 1–48 个字符。");
    const key = group.name.trim().normalize("NFKC").toLowerCase();
    if (names.has(key)) throw new Error("已有同名组合，请换个名称。");
    names.add(key);
    if (!Array.isArray(group.members) || !group.members.length || group.members.length > 100)
      throw new Error("每个组合请选择 1–100 项。");
    const seen = new Set<string>();
    for (const ref of group.members) {
      if (!ref || !validText(ref.name, 512) || !(ref.type === "mcp" || (ref.type === "skill" &&
        validText(ref.path, 32768) && (ref.pluginId === null || validText(ref.pluginId, 512)))))
        throw new Error("组合成员不完整。");
      const id = memberKey(ref);
      if (seen.has(id)) throw new Error("不能重复添加同一项。");
      seen.add(id);
    }
  }
  return groups;
}

function storageKey(home: string) {
  if (!home) throw new Error("请等待数据目录就绪。");
  return "xizhou.plugin-groups:" + historyProjectKey(home);
}

export function readGroups(home: string) {
  try {
    const raw = home && localStorage.getItem(storageKey(home));
    return { groups: validate(raw == null || !home ? [] : JSON.parse(raw)), error: "" };
  } catch {
    return { groups: [], error: "无法读取个人组合，已保留原数据。" };
  }
}

export function saveGroups(home: string, previous: PluginGroup[], next: PluginGroup[]) {
  const latest = readGroups(home);
  if (latest.error) throw new Error(latest.error);
  if (JSON.stringify(previous) !== JSON.stringify(latest.groups)) throw new Error("组合已变更，请重新打开插件页。");
  validate(next);
  localStorage.setItem(storageKey(home), JSON.stringify(next));
}
