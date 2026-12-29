import { useCallback } from "react";
import type { McpServerStatus } from "../../generated/app-server/v2/McpServerStatus";
import type { McpQuery } from "../extensions/mcpConfig";
import type { ResourceContent } from "../../generated/app-server/ResourceContent";
import type { Model } from "../../generated/app-server/v2/Model";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import type { ThreadGoalSetParams } from "../../generated/app-server/v2/ThreadGoalSetParams";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import { assertModelVisibleInput } from "../../shared/modelVisibleInput";
import type { ModelSettings } from "../models/types";
import { turnModelParams } from "./sessionInput";
import type { AppServerClient } from "./appServerClient";
import type { RunningTurnKind } from "./useRunningTurns";

type EnsureConnected = () => Promise<AppServerClient>;
type EnsureActiveThread = () => Promise<{ client: AppServerClient; threadId: string }>;

async function readCatalog<T>(name: string, read: (page: { cursor: string | null; limit: number }) => Promise<{ data: T[]; nextCursor: string | null }>) {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const response = await read({ cursor, limit: 100 });
    items.push(...response.data);
    cursor = response.nextCursor;
    if (!cursor) return items;
  }
  throw new Error(`${name}超过 10 页，无法加载完整列表。`);
}

export function useListSkills(ensureConnected: EnsureConnected, projectCwd: string | null) {
  return useCallback(async (forceReload = false): Promise<SkillMetadata[]> => {
    const client = await ensureConnected();
    const response = await client.listSkills({
      cwds: projectCwd ? [projectCwd] : [],
      forceReload,
    });
    const errors = response.data.flatMap((entry) => entry.errors);
    if (errors.length) throw new Error(errors.map((error) => `${error.path}: ${error.message}`).join("\n"));
    return response.data.flatMap((entry) => entry.skills);
  }, [ensureConnected, projectCwd]);
}

export function useAgentCommands(
  ensureConnected: EnsureConnected,
  ensureActiveThread: EnsureActiveThread,
  currentThreadId: () => string | null,
  projectCwd: string | null,
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void,
  markThreadStopped: (threadId: string) => void,
  ensureModelThread = ensureActiveThread,
) {
  const listSkills = useListSkills(ensureConnected, projectCwd);
  const setSkillEnabled = useCallback(async (path: string, enabled: boolean) => {
    const client = await ensureConnected();
    return (await client.writeSkillConfig({ path, enabled })).effectiveEnabled;
  }, [ensureConnected]);
  const installBuiltinPlugin = useCallback(async (home: string, id: string) => {
    const installer = await import("../extensions/installBuiltinPlugin");
    await installer.installBuiltinPlugin(await ensureConnected(), home, id);
  }, [ensureConnected]);

  const clientForThread = useCallback(async (threadId: string | null) =>
    threadId ? (await ensureActiveThread()).client : ensureConnected(), [ensureActiveThread, ensureConnected]);

  const listMcpServers = useCallback(async (query: McpQuery): Promise<McpServerStatus[]> => {
    const threadId = currentThreadId();
    // A bulk toolsAndAuthOnly request can start dormant stdio servers even with a thread.
    const target = query === "discover" ? null : query;
    const client = await clientForThread(threadId);
    return readCatalog("MCP 状态", page => client.listMcpServers({
      threadId, detail: target ? "full" : "toolsAndAuthOnly",
      // A threadless lookup only accepts the name. The row still verifies the returned registration.
      ...(target && { serverName: target.name }),
      ...(target && threadId && { environmentId: target.environmentId }), ...page,
    }));
  }, [clientForThread, currentThreadId]);

  const loginMcpServer = useCallback(async (name: string, environmentId?: string | null) => {
    const threadId = currentThreadId();
    const client = await clientForThread(threadId);
    return (await client.loginMcpServer({ name, threadId, environmentId })).authorizationUrl;
  }, [clientForThread, currentThreadId]);

  const reloadMcpServers = useCallback(async () => {
    const client = await ensureConnected();
    await client.reloadMcpServers();
  }, [ensureConnected]);

  const readMcpResource = useCallback(async (server: string, uri: string, environmentId?: string | null): Promise<ResourceContent[]> => {
    const threadId = currentThreadId();
    const client = await clientForThread(threadId);
    return (await client.readMcpResource({ server, uri, threadId, environmentId })).contents;
  }, [clientForThread, currentThreadId]);

  const compactThread = useCallback(async () => {
    const { client, threadId } = await ensureModelThread();
    markThreadRunning(threadId, null, "compact");
    try {
      await client.compactThread({ threadId });
    } catch (error) {
      markThreadStopped(threadId);
      throw error;
    }
  }, [ensureModelThread, markThreadRunning, markThreadStopped]);

  const getThreadGoal = useCallback(async (): Promise<ThreadGoal | null> => {
    const threadId = currentThreadId();
    if (!threadId) return null;
    const client = await ensureConnected();
    return (await client.getThreadGoal({ threadId })).goal;
  }, [currentThreadId, ensureConnected]);

  const setThreadGoal = useCallback(async (change: Omit<ThreadGoalSetParams, "origin">, settings: ModelSettings): Promise<ThreadGoal> => {
    if (change.objective != null) assertModelVisibleInput(change.objective, "长期目标");
    const { client, threadId } = await ensureActiveThread();
    if (change.threadId !== threadId) throw new Error("会话已切换，请重新打开原目标。");
    if (change.status === "active") {
      return (await client.activateGoal({ threadId, input: [], ...turnModelParams(settings) }, change.objective ?? undefined)).goal;
    }
    return (await client.setThreadGoal({ ...change, origin: "user" })).goal;
  }, [ensureActiveThread]);

  const clearThreadGoal = useCallback(async () => {
    const { client, threadId } = await ensureActiveThread();
    return (await client.clearThreadGoal({ threadId })).cleared;
  }, [ensureActiveThread]);

  const listModels = useCallback(async (selectedProvider?: string): Promise<Model[]> => {
    const client = await ensureConnected();
    const { data, defaultProviderId } = await client.listModelProviders();
    const modelProvider = selectedProvider ?? defaultProviderId;
    if (!data.some(provider => provider.id === modelProvider)) {
      throw new Error("内核未返回当前渠道的模型提供方，请重新连接渠道。");
    }
    return readCatalog("模型目录", page => client.listModels({ modelProvider, ...page }));
  }, [ensureConnected]);

  const listPermissionProfiles = useCallback(async () => {
    const client = await clientForThread(currentThreadId());
    return readCatalog("权限配置", page => client.listPermissionProfiles({ cwd: projectCwd, ...page }));
  }, [clientForThread, currentThreadId, projectCwd]);

  return {
    listSkills,
    setSkillEnabled,
    installBuiltinPlugin,
    listMcpServers,
    loginMcpServer,
    reloadMcpServers,
    readMcpResource,
    compactThread,
    getThreadGoal,
    setThreadGoal,
    clearThreadGoal,
    listModels,
    listPermissionProfiles,
  };
}
