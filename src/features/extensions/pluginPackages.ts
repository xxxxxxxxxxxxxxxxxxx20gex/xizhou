import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "../runtime/appServerClient";
import { clearRules, packageId } from "./pluginPolicy";

export interface PersonalPackage {
  name: string;
  version: string;
  source: string;
  digest: string;
  skills: string[];
  resources: number;
}
export interface PreparedPackage { package: PersonalPackage; marketplacePath: string }
export type PackageChange =
  | { previous: PersonalPackage; candidate?: PreparedPackage }
  | { previous?: undefined; candidate: PreparedPackage };

export function discardPackage({ marketplacePath }: PreparedPackage) {
  return invoke<void>("discard_plugin_package", { marketplacePath });
}

export async function preparePackage(home: string, source: string) {
  return invoke<PreparedPackage>("prepare_plugin_package", { home, source: source.trim() });
}

async function verifySkills(client: AppServerClient, name: string, expected?: PersonalPackage) {
  const result = await client.listSkills({ cwds: [], forceReload: true });
  const actual = new Set(result.data.flatMap(row => row.skills).filter(s => s.pluginId === packageId(name)).map(s => s.name));
  if (!result.data.length || actual.size !== (expected?.skills.length ?? 0)
    || expected?.skills.some(skill => !actual.has(name + ":" + skill))) {
    throw new Error("内核返回的技能与确认清单不同。");
  }
}

export async function applyPackage(client: AppServerClient, home: string, { previous, candidate }: PackageChange) {
  const name = (previous ?? candidate!.package).name;
  const id = packageId(name);
  const current = client.extensions.packages();
  if (!home || client.serverInfo?.codexHome !== home || current.find(p => p.name === name)?.digest !== previous?.digest
      || (candidate && candidate.package.name !== name)) throw Error("插件或数据目录已变化，请重新检查。");
  const generation = client.generation;
  const assertCurrent = () => {
    if (client.generation !== generation || client.connectionStatus !== "ready") {
      throw Error("运行环境已变化，请重新核对插件状态。");
    }
  };
  const request = { name, previous: previous?.digest, candidate: candidate?.package.digest, marketplacePath: candidate?.marketplacePath };
  const check = (commit: boolean) => invoke<string | null>("check_plugin_change", { home, request, commit });
  const uninstall = () => client.extensions.uninstallPlugin({ pluginId: id });
  const install = (marketplacePath: string) => client.extensions.installPlugin({ marketplacePath, pluginName: name });
  const release = client.pauseExecution();
  try {
    const restorePath = await check(false);
    assertCurrent();
    const marketplacePath = candidate?.marketplacePath ?? restorePath;
    if (!marketplacePath || !!previous !== !!restorePath) throw Error("未找到原安装记录。");
    const { plugin } = await client.extensions.readPlugin({ marketplacePath, pluginName: name });
    const target = candidate?.package ?? previous!;
    if (plugin.summary.id !== id || plugin.summary.installed !== !!previous || (previous && !plugin.summary.enabled)) {
      throw Error("内核中的同名插件或启停状态已变化，未覆盖。");
    }
    if (plugin.mcpServers.length || plugin.apps.length || plugin.hooks.length || plugin.appTemplates.length ||
      plugin.scheduledTasks?.length || !!plugin.onboardingSkill || plugin.skills.length !== target.skills.length ||
      target.skills.some(skill => !plugin.skills.some(item => item.name === name + ":" + skill))) {
      throw Error("内核识别的能力与纯技能清单不符，未更改。");
    }
    assertCurrent();
    if (!previous) clearRules(home, name);
    try {
      if (candidate) await install(candidate.marketplacePath);
      else await uninstall();
      assertCurrent();
      await verifySkills(client, name, candidate?.package);
      assertCurrent();
      await check(true);
    } catch (cause) {
      try {
        assertCurrent();
        if (restorePath) await install(restorePath);
        else if ((await client.extensions.readPlugin({ marketplacePath, pluginName: name })).plugin.summary.installed) await uninstall();
        await verifySkills(client, name, previous);
      } catch (rollback) {
        throw Error(errorMessage(cause) + "；无法确认恢复结果：" + errorMessage(rollback));
      }
      throw Error(errorMessage(cause) + "；已核对原技能列表。");
    }
    const next = current.filter(item => item.name !== name);
    if (candidate) next.push(candidate.package);
    client.extensions.setPackages({ Ok: next });
  } finally { release(); }
}
