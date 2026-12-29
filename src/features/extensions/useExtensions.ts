import { useCallback } from "react";
import type { AppServerClient } from "../runtime/appServerClient";
import { applyPackage, type PackageChange } from "./pluginPackages";
import { enabledMcpServers, mcpHttpUrl, mcpKey, userMcpConfig, type McpConfig } from "./mcpConfig";

export function useExtensions(ensureConnected: () => Promise<AppServerClient>, projectCwd?: string | null, sideChat = false) {
  const listEnabledMcp = useCallback(async (home: string, threadId?: string) => {
    const { extensions } = await ensureConnected();
    const { config } = await extensions.readConfig(projectCwd, false);
    return enabledMcpServers(config, sideChat || extensions.catalogUnavailable ? [] : extensions.packages(), home, { cwd: projectCwd, threadId });
  }, [ensureConnected, projectCwd, sideChat]);
  const readMcpConfig = useCallback(async () => {
    const { extensions } = await ensureConnected();
    const config = await extensions.readConfig(projectCwd);
    return userMcpConfig(config, extensions.catalogUnavailable ? [] : extensions.packages());
  }, [ensureConnected, projectCwd]);
  const writeMcpConfig = useCallback(async (name: string, value: McpConfig | null, version: string) => {
    if (value?.url && value.enabled !== false) {
      if (typeof value.url !== "string") throw new Error("MCP 地址必须是字符串。");
      mcpHttpUrl(value.url);
    }
    const client = await ensureConnected();
    const result = await client.extensions.writeConfig({ expectedVersion: version, edits: [{ keyPath: mcpKey(name), value, mergeStrategy: "replace" }] });
    return { warning: result.status === "okOverridden" ? "用户配置已保存，但被上层配置覆盖，请检查项目或管理员设置。" : null };
  }, [ensureConnected]);
  const readSkillContent = useCallback(async (path: string) => {
    const response = await (await ensureConnected()).readFile({ path });
    return new TextDecoder().decode(Uint8Array.from(atob(response.dataBase64), (character) => character.charCodeAt(0)));
  }, [ensureConnected]);
  const listLocalPlugins = useCallback(async (cwd?: string | null) =>
    (await ensureConnected()).extensions.listLocalPlugins(cwd), [ensureConnected]);
  const listPackages = useCallback(async () => (await ensureConnected()).extensions.packages(), [ensureConnected]);
  const changePackage = useCallback(async (home: string, change: PackageChange) =>
    applyPackage(await ensureConnected(), home, change), [ensureConnected]);
  return { listEnabledMcp, readMcpConfig, writeMcpConfig, readSkillContent, listLocalPlugins, listPackages, changePackage };
}
