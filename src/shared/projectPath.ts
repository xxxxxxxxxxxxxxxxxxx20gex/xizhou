export function projectPath(cwd: string) {
  const path = cwd.replace(/^\\\\\?\\UNC\\/i, "//").replace(/^\\\\\?\\/, "").replace(/\\/g, "/");
  return path.replace(/\/+$/, "") || "/";
}

export function projectPathKey(cwd: string) {
  const path = projectPath(cwd);
  return /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
}

/** A native project owns its identity even when its cwd is also a source elsewhere. */
export function projectKey(cwd: string, projectId?: string | null) {
  return projectId ? `id:${projectId}` : projectPathKey(cwd);
}

export function joinProjectPath(directory: string, name: string) {
  const separator = directory.includes("\\") ? "\\" : "/";
  return `${directory.replace(/[\\/]+$/, "")}${separator}${name.replace(/^[\\/]+/, "")}`;
}

export function resolveProjectRelativePath(root: string, relativePath: string) {
  const normalized = relativePath.replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-zA-Z]:\//.test(normalized)) return null;
  const parts = normalized.split("/").filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === "..")) return null;
  return parts.reduce(joinProjectPath, root);
}

function isAbsoluteLocalPath(path: string) {
  return /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(path);
}

function hasParentTraversal(path: string) {
  return path.split(/[\\/]/).some((part) => part === "..");
}

export function isPathWithinRoot(root: string, path: string) {
  const normalizedRoot = root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const normalizedPath = path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`);
}

export function resolveLinkedProjectPath(root: string, path: string) {
  if (isAbsoluteLocalPath(path)) return hasParentTraversal(path) ? null : path;
  if (!root) return null;
  if (path === "." || path === "./") return root;
  return resolveProjectRelativePath(root, path);
}

/** Normalize a document or clipboard link. Callers decide which roots may be opened. */
export function resolveAbsoluteLinkedPath(root: string, path: string) {
  const candidate = isAbsoluteLocalPath(path)
    ? path
    : `${root.replace(/[\\/]+$/, "")}/${path}`;
  const normalized = candidate.replace(/\\/g, "/");
  const drive = /^([a-zA-Z]:)\/(.*)$/.exec(normalized);
  const unc = /^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/.exec(normalized);
  if (!drive && !unc) return null;
  const segments = (drive ? drive[2] : unc?.[3] ?? "").split("/");
  const resolved: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (resolved.length === 0) return null;
      resolved.pop();
    } else {
      resolved.push(segment);
    }
  }
  if (drive) {
    const separator = candidate.includes("\\") ? "\\" : "/";
    return `${drive[1]}${separator}${resolved.join(separator)}`;
  }
  return `\\\\${unc![1]}\\${unc![2]}${resolved.length ? `\\${resolved.join("\\")}` : ""}`;
}
