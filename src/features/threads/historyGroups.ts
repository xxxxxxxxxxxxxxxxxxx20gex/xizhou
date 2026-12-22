import type { Thread } from "../../generated/app-server/v2/Thread";
import { isMainConversation } from "../runtime/threadSource";
import { projectPath, projectPathKey } from "../../shared/projectPath";
import { isThreadPinned } from "../runtime/threadSection";
import { orderThreadsByBranch } from "./threadPresentation";

export function visibleMainThread(thread: Thread, hidden: readonly string[]) {
  return isMainConversation(thread) && !hidden.includes(projectPathKey(thread.cwd));
}

export function historyGroupKey(thread: Thread, defaultRoots?: ReadonlySet<string>) {
  if (isThreadPinned(thread)) return "pinned";
  return projectGroupKey(thread.cwd, defaultRoots);
}

function projectGroupKey(cwd: string, defaultRoots?: ReadonlySet<string>) {
  const path = projectPathKey(cwd);
  const parent = path.slice(0, path.lastIndexOf("/"));
  if (defaultRoots?.has(parent) && /\/\d{4}-\d{2}-\d{2}$/.test(path)) return "ordinary";
  return `project:${path}`;
}

/** Projects occupy the first section regardless of recent conversation activity. */
export function historyGroups(ordered: Thread[], baseline: Thread[], defaultRoots?: ReadonlySet<string>, addedProjects: string[] = [], projectOrder: string[] = []) {
  const groups = new Map<string, { key: string; label: string; path: string; pinned: boolean; threads: Thread[] }>();
  for (const thread of orderThreadsByBranch(baseline)) {
    const key = historyGroupKey(thread, defaultRoots);
    if (groups.has(key)) continue;
    const path = projectPath(thread.cwd);
    const pinned = isThreadPinned(thread);
    groups.set(key, { key, path, pinned, label: pinned ? "置顶" : key === "ordinary" ? "普通对话" : path.split("/").pop() || path, threads: [] });
  }
  for (const thread of ordered) groups.get(historyGroupKey(thread, defaultRoots))!.threads.push(thread);
  for (const path of addedProjects) {
    const key = projectGroupKey(path, defaultRoots);
    if (!groups.has(key) && key !== "ordinary") groups.set(key, { key, path, pinned: false, label: path.split("/").pop() || path, threads: [] });
  }
  const result = [...groups.values()];
  const names = new Map<string, number>();
  for (const group of result) if (!group.pinned) names.set(group.label, (names.get(group.label) ?? 0) + 1);
  for (const group of result) if (!group.pinned && group.key !== "ordinary" && names.get(group.label)! > 1) group.label = group.path;
  const rank = new Map(projectOrder.map((path, index) => [projectPathKey(path), index]));
  const projects = result.filter(group => group.key.startsWith("project:"));
  projects.sort((a, b) => (rank.get(projectPathKey(a.path)) ?? rank.size) - (rank.get(projectPathKey(b.path)) ?? rank.size));
  return projects.concat(result.filter(group => !group.key.startsWith("project:")));
}
