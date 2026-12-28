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

type ProjectGroup = { path: string; label: string; threads: Thread[] };

export function historyGroups(
  ordered: Thread[], visible: Thread[], defaultRoots?: ReadonlySet<string>,
  added: string[] = [], projectOrder: string[] = [], pinnedProjects: string[] = [],
) {
  const projects = new Map<string, ProjectGroup>();
  function register(path: string) {
    const key = projectGroupKey(path, defaultRoots);
    if (key !== "ordinary" && !projects.has(key)) {
      const normalized = projectPath(path);
      projects.set(key, { path: normalized, label: normalized.split("/").pop() || normalized, threads: [] });
    }
  }
  const unpinned = orderThreadsByBranch(visible).filter(thread => !isThreadPinned(thread));
  for (const thread of unpinned) register(thread.cwd);
  for (const path of added) register(path);

  const pinned: Thread[] = [];
  const ordinary: Thread[] = [];
  for (const thread of ordered) {
    const key = historyGroupKey(thread, defaultRoots);
    if (key === "pinned") pinned.push(thread);
    else if (key === "ordinary") ordinary.push(thread);
    else projects.get(key)!.threads.push(thread);
  }

  const folders = [...projects.values()];
  const names = new Map<string, number>();
  for (const folder of folders) names.set(folder.label, (names.get(folder.label) ?? 0) + 1);
  for (const folder of folders) if (names.get(folder.label)! > 1) folder.label = folder.path;
  const rank = new Map(projectOrder.map((path, index) => [projectPathKey(path), index]));
  const priority = new Set(pinnedProjects);
  folders.sort((a, b) => {
    const left = projectPathKey(a.path), right = projectPathKey(b.path);
    return Number(priority.has(right)) - Number(priority.has(left))
      || (rank.get(left) ?? rank.size) - (rank.get(right) ?? rank.size);
  });

  // Collapsed projects keep their fork trees. Only ordinary slots follow manual ordering.
  const ordinaryIds = new Set(ordinary.map(thread => thread.id));
  let slot = 0;
  const recent = unpinned.map(thread => ordinaryIds.has(thread.id) ? ordinary[slot++] : thread);
  return { folders, pinned, ordinary, ordinaryIds, recent };
}
