import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FsReadDirectoryEntry } from "../../generated/app-server/v2/FsReadDirectoryEntry";
import { errorMessage } from "../../shared/errors";
import { isPathWithinRoot, projectPathKey } from "../../shared/projectPath";
import type { WatchWorkspacePath } from "../runtime/useWorkspaceFiles";
import { useWorkspaceDirectoryWatches } from "./useWorkspaceDirectoryWatches";

interface Directory {
  path: string;
  entries?: FsReadDirectoryEntry[];
  error?: string;
}

interface Listing {
  result: Promise<FsReadDirectoryEntry[] | undefined>;
  loading: boolean;
  dirty: boolean;
}

export function useWorkspaceTree(
  root: string, visible: boolean, readDirectory: (path: string) => Promise<FsReadDirectoryEntry[]>,
  watchPath: WatchWorkspacePath, onChanged: (paths: string[]) => void,
) {
  const [directories, setDirectories] = useState<Record<string, Directory>>({});
  const [watchError, setWatchError] = useState("");
  const listings = useRef(new Map<string, Listing>());

  // Navigation reuses an expanded folder, including its pending read. Only a watch event
  // or an explicit refresh can invalidate that read.
  const expand = useCallback((path: string, refresh = false) => {
    const key = projectPathKey(path);
    const current = listings.current;
    const cached = current.get(key);
    if (cached && (!refresh || cached.loading)) {
      if (refresh) cached.dirty = true;
      return cached.result;
    }
    setDirectories(previous => ({ ...previous, [key]: { path, entries: previous[key]?.entries } }));
    async function read() {
      try {
        let entries;
        do {
          request.dirty = false;
          entries = await readDirectory(path);
          if (current.get(key) !== request) return;
        } while (request.dirty);
        entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.fileName.localeCompare(b.fileName));
        setDirectories(previous => ({ ...previous, [key]: { path, entries } }));
        return entries;
      } catch (error) {
        if (current.get(key) !== request) return;
        setDirectories(previous => ({ ...previous, [key]: { path, error: errorMessage(error) } }));
      } finally {
        request.loading = false;
      }
    }
    const request: Listing = { loading: true, dirty: false, result: Promise.resolve(undefined) };
    current.set(key, request);
    request.result = read();
    return request.result;
  }, [readDirectory]);

  function collapse(path: string, rootOf: (path: string) => string | undefined) {
    const owner = rootOf(path);
    const keys = Array.from(listings.current.keys()).filter(key => isPathWithinRoot(path, key) && rootOf(key) === owner);
    keys.forEach(key => listings.current.delete(key));
    setDirectories(previous => {
      const next = { ...previous };
      keys.forEach(key => delete next[key]);
      return next;
    });
  }

  const expanded = useMemo(() => new Set(Object.values(directories).map(dir => dir.path)), [directories]);
  const watched = useMemo(() => visible ? expanded : new Set<string>(), [expanded, visible]);
  const refresh = useCallback((path: string, changed: string[]) => {
    void expand(path, true);
    onChanged(changed);
  }, [expand, onChanged]);
  const report = useCallback((error: unknown) => setWatchError(errorMessage(error)), []);
  useWorkspaceDirectoryWatches({ directories: watched, watchPath, onChanged: refresh, onError: report });

  useEffect(() => {
    const current = listings.current;
    void expand(root);
    return () => current.clear();
  }, [expand, root]);

  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current) {
      setWatchError("");
      expanded.forEach(path => void expand(path, true));
    }
    wasVisible.current = visible;
  }, [visible, expanded, expand]);

  return { directories, expand, collapse, watchError };
}
