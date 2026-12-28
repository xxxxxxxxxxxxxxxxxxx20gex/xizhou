import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorMessage } from "../../shared/errors";
import { decodeFilePreview, isMarkdownFile, type FilePreview } from "../../shared/filePreview";
import { isPathWithinRoot, projectPathKey } from "../../shared/projectPath";

const TAB_LIMIT = 12;

interface Tab {
  key: string;
  path: string;
  source: boolean;
  top: number;
  alternateTop: number;
}

interface Selection {
  key: string;
  anchor?: string;
}

export function useFileTabs(readFile: (path: string) => Promise<string>, visible: boolean) {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const active = tabs.find(tab => tab.key === selection?.key);
  const scroll = useRef<HTMLDivElement>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ path: string; preview?: FilePreview; error?: string } | null>(null);
  const path = active?.path;
  const current = useRef(path);
  useLayoutEffect(() => { current.current = path; }, [path]);

  const refresh = useCallback((paths: string[]) => {
    const file = current.current;
    if (file && paths.some(changed => isPathWithinRoot(changed, file))) setRevision(value => value + 1);
  }, []);

  useEffect(() => {
    if (!path) { setResult(null); return; }
    if (!visible) return;
    let cancelled = false;
    setResult(previous => previous?.path === path ? previous : null);
    void readFile(path).then(data => {
      if (!cancelled) setResult({ path, preview: decodeFilePreview(path, data) });
    }).catch(error => {
      if (!cancelled) setResult({ path, error: errorMessage(error) });
    });
    return () => { cancelled = true; };
  }, [path, readFile, revision, visible]);

  const open = useCallback((target: string, anchor?: string) => {
    const key = projectPathKey(target);
    const previous = current.current;
    const top = scroll.current?.scrollTop;
    setTabs(items => {
      const next = items.map(tab => {
        const saved = tab.path === previous && top !== undefined ? { ...tab, top } : tab;
        if (tab.key !== key || !anchor || tab.source) return saved;
        return { ...saved, source: true, alternateTop: saved.top, top: 0 };
      });
      if (!next.some(tab => tab.key === key)) {
        next.push({ key, path: target, source: !!anchor || !isMarkdownFile(target), top: 0, alternateTop: 0 });
      }
      return next.slice(-TAB_LIMIT);
    });
    setSelection({ key, anchor });
  }, []);

  function close(key: string) {
    const index = tabs.findIndex(tab => tab.key === key);
    const next = tabs.filter(tab => tab.key !== key);
    setTabs(next);
    if (key === selection?.key) {
      const neighbor = next[index] ?? next[index - 1];
      setSelection(neighbor ? { key: neighbor.key } : null);
    }
  }

  function toggleSource() {
    const top = scroll.current?.scrollTop ?? 0;
    setTabs(items => items.map(tab => tab.key === selection?.key
      ? { ...tab, source: !tab.source, top: tab.alternateTop, alternateTop: top } : tab));
    if (active) setSelection({ key: active.key });
  }

  const loaded = result?.path === path ? result : null;
  return {
    tabs, active, selection, scroll, open, close, toggleSource, refresh,
    preview: loaded?.preview, error: loaded?.error, retry: () => setRevision(value => value + 1),
  };
}
