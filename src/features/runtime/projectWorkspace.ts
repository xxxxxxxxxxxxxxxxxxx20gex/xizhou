import type { Thread } from "../../generated/app-server/v2/Thread";
import { projectPathKey } from "../../shared/projectPath";

export type ProjectFolders = (cwd: string, projectId?: string | null) => string[] | undefined;

// A resumed thread can retain roots that are no longer part of the project.
export function workspaceParams(cwd: string | null | undefined, folders?: ProjectFolders, thread: "new" | "existing" = "new", projectId?: string | null) {
  if (!cwd || !folders) return {};
  const roots = folders(cwd, projectId);
  if (roots && roots.length > 1) return { runtimeWorkspaceRoots: roots };
  return thread === "existing" ? { runtimeWorkspaceRoots: [cwd] } : {};
}

export function workspaceChange(thread: Thread, folders?: ProjectFolders) {
  const environments = thread.environments;
  if (!folders || environments?.length !== 1 || environments[0].environmentId !== "local") return;
  const local = environments[0];
  const roots = folders(local.cwd, thread.projectId) ?? [local.cwd];
  const current = local.runtimeWorkspaceRoots;
  if (roots.length === current.length && roots.every((path, index) => projectPathKey(path) === projectPathKey(current[index]))) return;
  return { threadId: thread.id, environments: [{ ...local, runtimeWorkspaceRoots: roots }] };
}
