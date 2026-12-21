import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { effectiveMode, managedPackageName, readRules, type Scope } from "../extensions/pluginPolicy";
import type { PersonalPackage } from "../extensions/pluginPackages";
import type { ExtensionMention } from "../runtime/sessionInput";
import { builtins, localFolder, matchesSkillQuery, officeMember, skillInfo } from "./skillCatalog";

export function refreshSelectedSkills(selected: ExtensionMention[], skills: SkillMetadata[]) {
  const enabled = skills.filter(skill => skill.enabled);
  const paths = new Set(enabled.map(skill => skill.path));
  const office = new Set(enabled.filter(officeMember).map(skill => skill.pluginId));
  return selected.flatMap<ExtensionMention>(item => {
    if (item.type === "mention") return [item];
    if (item.type !== "pluginGroup") return paths.has(item.path) ? [item] : [];
    // Refresh can narrow a selection, but never implicitly add a new source.
    const pluginIds = item.pluginIds.filter(id => office.has(id));
    if (pluginIds.length === item.pluginIds.length) return [item];
    return pluginIds.length ? [{ ...item, pluginIds }] : [];
  });
}

// @ also has installation records, including packages with only MCP servers.
export function selectableSkills(home: string, scope: Scope, skills: SkillMetadata[], packages?: PersonalPackage[]) {
  const enabled = skills.filter(skill => skill.enabled);
  const names = packages?.map(pkg => pkg.name) ?? enabled.flatMap(skill => managedPackageName(skill.pluginId) ?? []);
  const allowed = new Set<string>();
  let policyError: string | undefined;
  if (names.length) {
    try {
      const rules = readRules(home);
      for (const name of new Set(names)) {
        if (effectiveMode(rules, name, scope) !== "off") allowed.add(name);
      }
    } catch (error) {
      policyError = errorMessage(error);
    }
  }
  const selectable = enabled.filter(skill => {
    const owner = managedPackageName(skill.pluginId);
    return owner === null || allowed.has(owner);
  });
  return { selectable, allowed, policyError };
}

export function skillOption(skill: SkillMetadata, home: string) {
  const folder = localFolder(skill, home);
  const builtin = builtins.find(item => item.id === folder);
  const info = skillInfo(skill, builtin);
  const aliases = "aliases" in info ? info.aliases : builtin?.aliases ?? "";
  const reference = { name: skill.name, path: skill.path, ...(info.title !== skill.name && { label: info.title }) };
  return { skill, reference, ...info, matches: (term: string) =>
    matchesSkillQuery(term, skill, info.title, info.description, builtin?.title ?? "", aliases) };
}
