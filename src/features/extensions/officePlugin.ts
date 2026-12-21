import catalog from "../../../bundled/builtin-plugins/.agents/plugins/marketplace.json";
import manifest from "../../../bundled/builtin-plugins/plugins/xizhou-office/plugin.json";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";

export const officeId = manifest.name + "@" + catalog.name;
export const officeReference = {
  type: "mention", name: manifest.name, label: manifest.extensions["com.openai"].interface.displayName,
  path: "plugin://" + officeId,
} as const;

export function isOfficeGuide(skill: SkillMetadata) {
  return skill.pluginId === officeId && skill.name === manifest.name + ":office";
}
