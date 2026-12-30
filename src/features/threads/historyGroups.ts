import type { Thread } from "../../generated/app-server/v2/Thread";
import { isMainConversation } from "../runtime/threadSource";
import { projectKey, projectPath, projectPathKey } from "../../shared/projectPath";
import { isThreadPinned } from "../runtime/threadSection";
import { orderThreadsByBranch } from "./threadPresentation";
import { distinguishProjects, type ProjectIndex } from "./projectIndex";

export function primaryKey(cwd: string, index?: ProjectIndex, id?: string | null) {
  const key = projectKey(cwd, id);
  if (id) return key;
  const project = index?.get(key);
  return project ? projectKey(project.folders[0], project.id) : key;
}

export function visibleMainThread(thread: Thread, hidden: readonly string[]) {
  return isMainConversation(thread) && !hidden.includes(projectKey(thread.cwd, thread.projectId));
}

export function historyGroupKey(thread: Thread, defaultRoots?: ReadonlySet<string>, index?: ProjectIndex) {
  if (isThreadPinned(thread)) return "pinned";
  return projectGroupKey(thread.cwd, defaultRoots, index, thread.projectId);
}

export function isDailyFolder(cwd: string, defaultRoots?: ReadonlySet<string>) {
  const path = projectPathKey(cwd);
  return defaultRoots?.has(path.slice(0, path.lastIndexOf("/"))) && /\/\d{4}-\d{2}-\d{2}$/.test(path);
}

function projectGroupKey(cwd: string, defaultRoots?: ReadonlySet<string>, index?: ProjectIndex, id?: string | null) {
  if (!id && isDailyFolder(cwd, defaultRoots)) return "ordinary";
  return `project:${primaryKey(cwd, index, id)}`;
}

type ProjectGroup = { key: string; path: string; label: string; threads: Thread[] };

export function historyGroups(
  ordered: Thread[], visible: Thread[], defaultRoots?: ReadonlySet<string>,
  added: string[] = [], projectOrder: string[] = [], pinnedProjects: string[] = [],
  index?: ProjectIndex,
) {
  const projects = new Map<string, ProjectGroup>();
  function register(path: string, id?: string | null) {
    const key = projectGroupKey(path, defaultRoots, index, id);
    if (key !== "ordinary" && !projects.has(key)) {
      const project = index?.get(projectKey(path, id));
      const normalized = projectPath(project?.folders[0] ?? path);
      const label = project?.name || normalized.split("/").pop() || normalized;
      projects.set(key, { key: primaryKey(path, index, id), path: /^[a-z]:$/i.test(normalized) ? normalized + "/" : normalized, label, threads: [] });
    }
  }
  const unpinned = orderThreadsByBranch(visible).filter(thread => !isThreadPinned(thread));
  for (const thread of unpinned) register(thread.cwd, thread.projectId);
  for (const key of added) {
    const project = index?.get(key);
    register(project?.folders[0] ?? key, project?.id);
  }

  const pinned: Thread[] = [];
  const ordinary: Thread[] = [];
  for (const thread of ordered) {
    const key = historyGroupKey(thread, defaultRoots, index);
    if (key === "pinned") pinned.push(thread);
    else if (key === "ordinary") ordinary.push(thread);
    else projects.get(key)!.threads.push(thread);
  }

  const folders = [...projects.values()];
  distinguishProjects(folders);
  const rank = new Map(projectOrder.map((path, index) => [projectPathKey(path), index]));
  const priority = new Set(pinnedProjects);
  folders.sort((a, b) => {
    const left = a.key, right = b.key;
    return Number(priority.has(right)) - Number(priority.has(left))
      || (rank.get(left) ?? rank.size) - (rank.get(right) ?? rank.size);
  });

  // Collapsed projects keep their fork trees. Only ordinary slots follow manual ordering.
  const ordinaryIds = new Set(ordinary.map(thread => thread.id));
  let slot = 0;
  const recent = unpinned.map(thread => ordinaryIds.has(thread.id) ? ordinary[slot++] : thread);
  return { folders, pinned, ordinary, ordinaryIds, recent };
}
