import { resolveResource } from "@tauri-apps/api/path";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "../runtime/appServerClient";
import { isOfficeGuide, officeId, officeReference } from "./officePlugin";

export async function installOfficePlugin(client: AppServerClient, home: string) {
  const generation = client.generation;
  function assertCurrent() {
    if (!home || home !== client.serverInfo?.codexHome || client.connectionStatus !== "ready" || client.generation !== generation) {
      throw Error("运行环境已变化，请重新选择栖舟办公。");
    }
  }
  assertCurrent();
  const marketplacePath = await resolveResource("_up_/bundled/builtin-plugins/.agents/plugins/marketplace.json");
  assertCurrent();
  const release = client.pauseExecution();
  try {
    const params = { marketplacePath, pluginName: officeReference.name };
    const { plugin } = await client.extensions.readPlugin(params);
    const { summary } = plugin;
    if (summary.id !== officeId || summary.source.type !== "local" || summary.disabledReason
      || summary.availability !== "AVAILABLE" || summary.installPolicy !== "AVAILABLE"
      || plugin.skills.length !== 1 || plugin.skills[0].name !== officeReference.name + ":office"
      || plugin.apps.length || plugin.hooks.length || plugin.mcpServers.length || plugin.appTemplates.length || plugin.scheduledTasks?.length) {
      throw Error("栖舟办公与随包清单不符或受策略限制，未安装。");
    }
    if (summary.installed) throw Error("栖舟办公已安装，请检查技能开关后重新选择。");
    assertCurrent();
    await client.extensions.installPlugin(params);
    try {
      assertCurrent();
      const { data } = await client.listSkills({ cwds: [], forceReload: true });
      assertCurrent();
      if (!data.some(entry => entry.skills.some(skill => skill.enabled && isOfficeGuide(skill)))) {
        throw Error("内核未启用办公协作技能。");
      }
    } catch (cause) {
      assertCurrent();
      try { await client.extensions.uninstallPlugin({ pluginId: officeId }); }
      catch (rollback) { throw Error(errorMessage(cause) + " 回退失败：" + errorMessage(rollback)); }
      throw cause;
    }
  } finally { release(); }
}
