import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { errorMessage } from "../../shared/errors";
import { effectiveMode, managedPackageName, readRules, type Scope } from "../extensions/pluginPolicy";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { builtinPlugins } from "../extensions/builtinPlugins";
import type { ExtensionMention } from "../runtime/sessionInput";
import { builtins, localFolder, matchesSkillQuery, skillInfo } from "./skillCatalog";

export function refreshSelectedSkills(selected: ExtensionMention[], skills: SkillMetadata[]) {
  const enabled = skills.filter(skill => skill.enabled);
  const paths = new Set(enabled.map(skill => skill.path));
  return selected.filter(item => {
    if (item.type !== "mention") return paths.has(item.path);
    const plugin = builtinPlugins.byPath(item.path);
    return !plugin || (enabled.some(plugin.matchesGuide)
      && enabled.some(skill => skill.pluginId !== plugin.id && builtinPlugins.member(skill)?.groupId === plugin.id));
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
