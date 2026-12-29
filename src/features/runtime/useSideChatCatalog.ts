import { useCallback } from "react";
import { managedPackageName } from "../extensions/pluginPolicy";
import { useExtensions } from "../extensions/useExtensions";
import type { AppServerClient } from "./appServerClient";
import type { ProjectFolders } from "./projectWorkspace";
import { useListSkills } from "./useAgentCommands";
import { useWorkspaceFiles } from "./useWorkspaceFiles";

const noPersonalPackages = async () => [];

// Xizhou's turn filter excludes managed packages from ephemeral threads.
export function useSideChatCatalog(ensureConnected: () => Promise<AppServerClient>, cwd: string | null,
  getProjectFolders?: ProjectFolders) {
  const { searchFiles, readWorkspaceFile } = useWorkspaceFiles(ensureConnected, cwd, getProjectFolders);
  const { listLocalPlugins, listEnabledMcp } = useExtensions(ensureConnected, cwd, true);
  const listSkills = useListSkills(ensureConnected, cwd);
  return {
    multiRoot: !!cwd && (getProjectFolders?.(cwd)?.length ?? 0) > 1,
    readWorkspaceFile, listEnabledMcp, listPackages: noPersonalPackages,
    searchFiles: useCallback((query: string) => searchFiles(query, "side-chat"), [searchFiles]),
    listSkills: useCallback(async (force?: boolean) =>
      (await listSkills(force)).filter(item => !managedPackageName(item.pluginId)), [listSkills]),
    listLocalPlugins: useCallback(async () =>
      (await listLocalPlugins(cwd)).filter(item => !managedPackageName(item.id)), [cwd, listLocalPlugins]),
  };
}
