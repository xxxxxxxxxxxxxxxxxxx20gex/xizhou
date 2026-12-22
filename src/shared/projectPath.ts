export function projectPath(cwd: string) {
  const path = cwd.replace(/^\\\\\?\\UNC\\/i, "//").replace(/^\\\\\?\\/, "").replace(/\\/g, "/");
  return path.replace(/\/+$/, "") || "/";
}

export function projectPathKey(cwd: string) {
  const path = projectPath(cwd);
  return /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
}
