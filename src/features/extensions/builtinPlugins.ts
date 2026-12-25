import type { LucideIcon } from "lucide-react";
import marketplace from "../../../bundled/builtin-plugins/.agents/plugins/marketplace.json";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { builtinDefinitions } from "./builtinPluginDefinitions";

type SkillLabel = { name: string; title: string; description: string; Icon: LucideIcon };
interface Definition {
  name: string;
  label: string;
  keyword: string;
  Icon: LucideIcon;
  guide: SkillLabel;
  members: readonly (SkillLabel & { owner: string; aliases: string })[];
}

function createBuiltinCatalog(definitions: readonly Definition[]) {
  const plugins = definitions.map(({ name, label, keyword, Icon, guide, members }) => {
    const id = name + "@" + marketplace.name;
    const reference = { type: "mention", name, label, path: "plugin://" + id } as const;
    const guideName = name + ":" + guide.name;
    const matchesGuide = (skill: SkillMetadata) => skill.pluginId === id && skill.name === guideName;
    const matches = (term: string) => label.toLocaleLowerCase().includes(term) || id.includes(term)
      || term === keyword + "插件" || term === label + "插件";
    return { id, reference, keyword, Icon, guide, guideName, matchesGuide, matches, members };
  });
  const byId = new Map(plugins.map(plugin => [plugin.id, plugin]));
  const byPath = new Map(plugins.map(plugin => [plugin.reference.path, plugin]));
  const labels = new Map<string, SkillLabel & {
    groupId: string; order: number; source: string; aliases: string;
  }>();
  for (const { id, guide, guideName, reference, members } of plugins) {
    const source = reference.label;
    const group = { groupId: id, source };
    const aliases = [id, source, reference.name.replace(/-/g, " ")].join(" ");
    labels.set(id + "/" + guideName, { ...guide, ...group, order: -1, aliases });
    members.forEach((item, order) => {
      const prefix = item.owner + "@openai-primary-runtime/";
      const info = { ...item, ...group, order, aliases: aliases + " " + item.aliases };
      labels.set(prefix + item.name, info);
      labels.set(prefix + item.owner + ":" + item.name, info);
    });
  }
  return {
    plugins,
    byId: (id: string) => byId.get(id),
    byPath: (path: string) => byPath.get(path),
    member: (skill: SkillMetadata) => skill.pluginId ? labels.get(skill.pluginId + "/" + skill.name.toLowerCase()) : undefined,
  };
}

export const builtinPlugins = createBuiltinCatalog(builtinDefinitions);
export type BuiltinPlugin = typeof builtinPlugins.plugins[number];
