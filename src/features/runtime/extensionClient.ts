import type { ConfigReadResponse } from "../../generated/app-server/v2/ConfigReadResponse";
import type { ConfigBatchWriteParams } from "../../generated/app-server/v2/ConfigBatchWriteParams";
import type { ConfigWriteResponse } from "../../generated/app-server/v2/ConfigWriteResponse";
import type { AppServerProcess } from "./appServerTransport";
import type { ThreadStartResponse, ThreadSettingsUpdatedNotification, TurnStartParams } from "../../generated/app-server/v2";
import { disabledForTurn, managedPackageName, packageId, readRules, referencesPlugin, type ThreadPlugins } from "../extensions/pluginPolicy";
import type { PluginListParams, PluginListResponse, PluginReadParams, PluginReadResponse, PluginInstallParams, PluginInstallResponse,
  PluginUninstallParams, PluginUninstallResponse } from "../../generated/app-server/v2";

export class ExtensionClient {
  private catalog: AppServerProcess["personalPlugins"];
  private threads = new Map<string, ThreadPlugins>();
  constructor(private readonly request: <T>(method: string, params?: unknown) => Promise<T>) {}

  setPackages(catalog: AppServerProcess["personalPlugins"]) {
    this.catalog = catalog;
    if (!catalog) this.threads.clear();
  }

  packages() {
    if (this.catalog && "Err" in this.catalog) throw Error("无法读取个人插件：" + this.catalog.Err);
    return this.catalog?.Ok ?? [];
  }

  get catalogUnavailable() {
    return !!this.catalog && "Err" in this.catalog;
  }

  track(result: Pick<ThreadStartResponse, "thread" | "cwd" | "disabledPluginIds">) {
    const id = result.thread?.id;
    if (id) {
      this.threads.delete(id);
      if (this.threads.size >= 256) this.threads.delete(this.threads.keys().next().value!);
      this.threads.set(id, { threadId: id, cwd: result.cwd, ephemeral: result.thread.ephemeral, disabledPluginIds: result.disabledPluginIds });
    }
  }

  update({ threadId, threadSettings }: ThreadSettingsUpdatedNotification) {
    const state = this.threads.get(threadId);
    if (state && threadSettings?.disabledPluginIds) state.disabledPluginIds = threadSettings.disabledPluginIds;
  }

  forget(id: string) {
    this.threads.delete(id);
  }

  rememberTurn({threadId, disabledPluginIds}: TurnStartParams) {
    const state = this.threads.get(threadId);
    if (state && disabledPluginIds) state.disabledPluginIds = disabledPluginIds;
  }

  checkContinuation(params: Pick<TurnStartParams, "threadId" | "input">, home?: string) {
    if (!params.input.some(item => item.type === "skill" || item.type === "mention" && item.path.startsWith("plugin://"))) return;
    this.filterTurn(params, home);
    const disabled = this.threads.get(params.threadId)?.disabledPluginIds;
    if (this.packages().some(pkg => disabled?.includes(packageId(pkg.name)) && referencesPlugin(params.input, packageId(pkg.name)))) {
      throw Error("所选插件或技能在当前回合不可用，排队和引导不能切换插件。请在本轮结束后发送。");
    }
  }

  filterTurn(params: TurnStartParams, home?: string, unavailable?: string[]): TurnStartParams {
    const packages = unavailable ? [] : this.packages();
    for (const item of params.input) {
      if (item.type !== "mention" || !item.path.startsWith("plugin://")) continue;
      const name = managedPackageName(item.path.slice("plugin://".length));
      if (name && !packages.some(pkg => pkg.name === name)) throw Error("个人插件不可用，请移除或重新选择插件。");
    }
    if (!packages.length && !unavailable?.length) return params;
    const state = this.threads.get(params.threadId);
    if (!home || !state?.disabledPluginIds) throw Error("无法核对插件选择，请重新打开会话。");
    const exclude = (ids: string[]) => {
      if (ids.some(id => referencesPlugin(params.input, id)))
        throw Error("插件记录不可用，请先移除所选插件或技能。");
      return { ...params, disabledPluginIds: [...new Set([...state.disabledPluginIds, ...ids])] };
    };
    if (unavailable) return exclude(unavailable);
    let rules;
    try { rules = readRules(home); }
    catch { return exclude(packages.map(pkg => packageId(pkg.name))); }
    return { ...params, disabledPluginIds: disabledForTurn(packages, rules, state, params.input) };
  }

  readConfig(cwd?: string | null, includeLayers = true) {
    return this.request<ConfigReadResponse>("config/read", { includeLayers, ...(cwd && { cwd }) });
  }

  writeConfig(params: ConfigBatchWriteParams) {
    return this.request<ConfigWriteResponse>("config/batchWrite", params);
  }

  async listLocalPlugins(cwd?: string | null) {
    const params: PluginListParams = { cwds: cwd ? [cwd] : [], marketplaceKinds: ["local"] };
    const result = await this.request<PluginListResponse>("plugin/list", params);
    return result.marketplaces.flatMap(market => market.plugins.map(plugin => ({
      id: plugin.id,
      title: plugin.interface?.displayName?.trim() || plugin.name,
      enabled: plugin.installed && plugin.enabled && plugin.availability === "AVAILABLE" && !plugin.disabledReason,
    })));
  }

  readPlugin(params: PluginReadParams) {
    return this.request<PluginReadResponse>("plugin/read", params);
  }

  installPlugin(params: PluginInstallParams) {
    return this.request<PluginInstallResponse>("plugin/install", params);
  }

  uninstallPlugin(params: PluginUninstallParams) {
    return this.request<PluginUninstallResponse>("plugin/uninstall", params);
  }
}
