import type { Project } from "../../generated/app-server/v2/Project";
import { projectKey, projectPath, projectPathKey } from "../../shared/projectPath";

export interface LocalProject { id?: string; name: string; folders: string[] }
export type ProjectIndex = ReadonlyMap<string, LocalProject>;

export function folderName(path: string) {
  return projectPath(path).split("/").pop() || path;
}

export function keyOf(project: LocalProject) {
  return projectKey(project.folders[0], project.id);
}

export function projectChoices(index: ProjectIndex, path: string, includeFolder = false) {
  const key = projectPathKey(path);
  const matches = [...new Set(index.values())].filter(project =>
    project.folders.some(folder => projectPathKey(folder) === key));
  const choices = matches.map(project => ({
    key: keyOf(project), path: project.folders[0], label: project.name || folderName(project.folders[0]),
  }));
  if (includeFolder) choices.push({ key, path, label: folderName(path) });
  distinguishProjects(choices);
  return choices;
}

// Keep duplicate names distinguishable even if their primary directories also match.
export function distinguishProjects(items: { key: string; path: string; label: string }[]) {
  const names = new Map<string, number>();
  for (const { label } of items) names.set(label, (names.get(label) ?? 0) + 1);
  const duplicates = new Map<string, typeof items>();
  for (const item of items) {
    if (names.get(item.label) === 1) continue;
    const key = projectPathKey(item.path);
    const group = duplicates.get(key);
    if (group) group.push(item);
    else duplicates.set(key, [item]);
  }
  for (const group of duplicates.values()) {
    group.sort((left, right) => left.key.localeCompare(right.key));
    group.forEach((item, index) => {
      item.label = group.length === 1 ? item.path : `${item.label} (${index + 1})`;
    });
  }
}

export function uniqueFolders(folders: string[]) {
  const sources = new Map<string, string>();
  for (const folder of folders) {
    const key = projectPathKey(folder);
    if (!sources.has(key)) sources.set(key, folder);
  }
  return [...sources.values()];
}

// Only the folders owned before promotion can match old, unassigned history.
// Reusing a folder as a new source never makes it a claim on that history.
export const LEGACY_ROOTS = "xizhou.legacyRoots";

function legacyRoots(project: Project): string[] {
  const raw = project.metadata[LEGACY_ROOTS];
  if (!raw) return [];
  try {
    const roots: unknown = JSON.parse(raw);
    if (Array.isArray(roots) && roots.every(path => typeof path === "string")) return roots;
  } catch {
    // Metadata from another client is optional. Keep the native project available by ID.
  }
  return [];
}

export function indexProjects(configured: LocalProject[], native: Project[]) {
  const index = new Map<string, LocalProject>();
  const ambiguous = new Set<string>();
  function claimLegacyPath(key: string, project: LocalProject) {
    if (ambiguous.has(key)) return;
    if (index.has(key)) {
      ambiguous.add(key);
      index.delete(key);
    } else index.set(key, project);
  }
  for (const project of configured) {
    for (const path of project.folders) claimLegacyPath(projectPathKey(path), project);
  }
  for (const project of native) {
    const folders = uniqueFolders(project.roots.map(root => root.path));
    if (!folders.length) continue;
    const local = { id: project.id, name: project.name, folders };
    index.set(keyOf(local), local);
    const previous = new Set(legacyRoots(project).map(projectPathKey));
    for (const folder of folders) {
      const key = projectPathKey(folder);
      if (previous.has(key)) claimLegacyPath(key, local);
    }
  }
  return index;
}

export function projectFolders(index: ProjectIndex, cwd: string, id?: string | null) {
  const key = projectPathKey(cwd);
  const project = index.get(projectKey(cwd, id));
  if (!project) return;
  // The thread keeps its ID after a root is removed. Its old cwd must stay isolated.
  if (id && !project.folders.some(path => projectPathKey(path) === key)) return;
  return project.folders;
}
