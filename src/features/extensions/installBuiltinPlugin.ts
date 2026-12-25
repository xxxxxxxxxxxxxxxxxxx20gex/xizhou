import { resolveResource } from "@tauri-apps/api/path";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "../runtime/appServerClient";
import { builtinPlugins } from "./builtinPlugins";

export async function installBuiltinPlugin(client: AppServerClient, home: string, id: string) {
  const builtin = builtinPlugins.byId(id);
  if (!builtin) throw Error("找不到内置插件。");
  const { reference, guideName, guide, matchesGuide } = builtin;
  const generation = client.generation;
  function assertCurrent() {
    if (!home || home !== client.serverInfo?.codexHome || client.connectionStatus !== "ready" || client.generation !== generation) {
      throw Error("运行环境已变化，请重新选择" + reference.label + "。");
    }
  }
  assertCurrent();
  const marketplacePath = await resolveResource("_up_/bundled/builtin-plugins/.agents/plugins/marketplace.json");
  assertCurrent();
  const release = client.pauseExecution();
  try {
    const params = { marketplacePath, pluginName: reference.name };
    const { plugin } = await client.extensions.readPlugin(params);
    const { summary } = plugin;
    if (summary.id !== id || summary.source.type !== "local" || summary.disabledReason
      || summary.availability !== "AVAILABLE" || summary.installPolicy !== "AVAILABLE"
      || plugin.skills.length !== 1 || plugin.skills[0].name !== guideName
      || plugin.apps.length || plugin.hooks.length || plugin.mcpServers.length || plugin.appTemplates.length || plugin.scheduledTasks?.length) {
      throw Error(reference.label + "与随包清单不符或受策略限制，未安装。");
    }
    if (summary.installed) throw Error(reference.label + "已安装，请检查技能开关后重新选择。");
    assertCurrent();
    await client.extensions.installPlugin(params);
    try {
      assertCurrent();
      const { data } = await client.listSkills({ cwds: [], forceReload: true });
      assertCurrent();
      if (!data.some(entry => entry.skills.some(skill => skill.enabled && matchesGuide(skill)))) {
        throw Error("内核未启用" + guide.title + "技能。");
      }
    } catch (cause) {
      assertCurrent();
      try { await client.extensions.uninstallPlugin({ pluginId: id }); }
      catch (rollback) { throw Error(errorMessage(cause) + " 回退失败：" + errorMessage(rollback)); }
      throw cause;
    }
  } finally { release(); }
}
