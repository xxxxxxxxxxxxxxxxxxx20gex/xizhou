import { joinProjectPath } from "../../shared/projectPath";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";

/** The product-owned fallback project directory used for new threads. */
export interface DefaultProjectDirectory {
  rootPath: string;
  path: string | null;
  error: string | null;
  custom: boolean;
  rootPaths: string[];
}

export function projectName(path: string | null) {
  if (!path) return "未选择项目";
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

export function isDefaultProjectPath(path: string, rootPath: string) {
  const normalizedPath = path.replace(/[\\/]+$/, "");
  const normalizedRoot = rootPath.replace(/[\\/]+$/, "");
  if (normalizedPath.toLowerCase() === normalizedRoot.toLowerCase()) return true;
  return normalizedPath.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}\\`)
    || normalizedPath.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}/`);
}

export function projectRelativePath(root: string, path: string) {
  const normalizedRoot = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedPath = path.replace(/\\/g, "/");
  if (normalizedPath.toLowerCase() === normalizedRoot.toLowerCase()) return projectName(root);
  if (normalizedPath.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}/`)) {
    const relative = normalizedPath.slice(normalizedRoot.length + 1);
    return root.includes("\\") ? relative.replace(/\//g, "\\") : relative;
  }
  return path;
}

const activeMention = /(?<=^|[\s\p{Script=Han}，。！？、：（【「“])@([^\s@]*)$/u;

export function activeFileMentionQuery(text: string) {
  return activeMention.exec(text)?.[1] ?? null;
}

export function replaceActiveMention(text: string, replacement: string) {
  return text.replace(activeMention, () => replacement);
}

export function resolveFileSearchPath(result: FuzzyFileSearchResult) {
  if (/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(result.path)) return result.path;
  return joinProjectPath(result.root, result.path);
}

export function selectFileMention(draft: string, result: FuzzyFileSearchResult, multiRoot: boolean) {
  const directory = result.match_type === "directory";
  if (directory && !(multiRoot && activeFileMentionQuery(draft))) {
    const folder = result.path.replace(/\\/g, "/").replace(/\/$/, "");
    return { text: replaceActiveMention(draft, `@${folder}/`) };
  }
  const mention = { name: result.file_name, path: resolveFileSearchPath(result), ...(directory && { directory }) };
  return { mention, text: replaceActiveMention(draft, directory ? "" : "@" + result.file_name + " ") };
}
