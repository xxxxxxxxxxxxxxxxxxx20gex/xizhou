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
  mcpServers?: string[];
  resources: number;
}
export interface PreparedPackage {
  package: PersonalPackage;
  marketplacePath: string;
  services?: Record<string, { command: string; args: string[] }>;
}
export type PackageChange =
  | { previous: PersonalPackage; candidate?: undefined; approvedMcpDigest?: never }
  | { previous?: PersonalPackage; candidate: PreparedPackage; approvedMcpDigest?: string };

export function discardPackage({ marketplacePath }: PreparedPackage) {
  return invoke<void>("discard_plugin_package", { marketplacePath });
}

export async function preparePackage(home: string, source: string) {
  return invoke<PreparedPackage>("prepare_plugin_package", { home, source: source.trim() });
}

async function verifyInstalled(client: AppServerClient, name: string, expected: PersonalPackage | undefined, services: boolean) {
  if (services) {
    // Listing running MCP servers can launch them. Check the registration, not liveness.
    const { config } = await client.extensions.readConfig();
    const plugins = config.plugins;
    const entry = plugins && typeof plugins === "object" && !Array.isArray(plugins) ? plugins[packageId(name)] : undefined;
    if (expected ? !entry || typeof entry !== "object" || Array.isArray(entry) || entry.enabled !== true : !!entry) {
      throw Error("无法确认内核中的插件注册状态。");
    }
  }
  const result = await client.listSkills({ cwds: [], forceReload: true });
  const actual = new Set(result.data.flatMap(row => row.skills).filter(s => s.pluginId === packageId(name)).map(s => s.name));
  if (!result.data.length || actual.size !== (expected?.skills.length ?? 0)
    || expected?.skills.some(skill => !actual.has(name + ":" + skill))) {
    throw new Error("内核返回的技能与确认清单不同。");
  }
}

export async function applyPackage(client: AppServerClient, home: string, { previous, candidate, approvedMcpDigest }: PackageChange) {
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
  const target = candidate?.package ?? previous!;
  const servers = target.mcpServers ?? [];
  if (candidate && servers.length && (approvedMcpDigest !== target.digest ||
    servers.some(key => !candidate.services?.[key]?.command))) throw Error("请核对并允许此版本的 MCP 服务启动。");
  const includesServices = !!(servers.length || previous?.mcpServers?.length);
  const request = { name, previous: previous?.digest, candidate: candidate?.package.digest, marketplacePath: candidate?.marketplacePath, approvedMcpDigest };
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
    if (plugin.summary.id !== id || plugin.summary.installed !== !!previous || (previous && !plugin.summary.enabled)) {
      throw Error("内核中的同名插件或启停状态已变化，未覆盖。");
    }
    if (plugin.mcpServers.length !== servers.length || servers.some(key => !plugin.mcpServers.includes(key))
      || plugin.apps.length || plugin.hooks.length || plugin.appTemplates.length ||
      plugin.scheduledTasks?.length || !!plugin.onboardingSkill || plugin.skills.length !== target.skills.length ||
      target.skills.some(skill => !plugin.skills.some(item => item.name === name + ":" + skill))) {
      throw Error("内核识别的能力与确认清单不符，未更改。");
    }
    assertCurrent();
    if (!previous) clearRules(home, name);
    try {
      if (candidate) await install(candidate.marketplacePath);
      else await uninstall();
      assertCurrent();
      await verifyInstalled(client, name, candidate?.package, includesServices);
      assertCurrent();
      await check(true);
    } catch (cause) {
      try {
        assertCurrent();
        if (restorePath) await install(restorePath);
        else if ((await client.extensions.readPlugin({ marketplacePath, pluginName: name })).plugin.summary.installed) await uninstall();
        await verifyInstalled(client, name, previous, includesServices);
      } catch (rollback) {
        throw Error(errorMessage(cause) + "；无法确认恢复结果：" + errorMessage(rollback));
      }
      throw Error(errorMessage(cause) + (includesServices
        ? "；已核对原插件登记和技能列表。已启动的服务可能仍驻留。"
        : "；已核对原技能列表。"));
    }
    assertCurrent();
    const next = current.filter(item => item.name !== name);
    if (candidate) next.push(candidate.package);
    client.extensions.setPackages({ Ok: next });
  } finally { release(); }
}
