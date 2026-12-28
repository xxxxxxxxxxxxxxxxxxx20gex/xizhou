import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import {
  ChevronDown, ChevronRight, File, FileCode2, FileImage, FileJson2, FileText,
  Folder, FolderOpen, FolderRoot, Search, X,
} from "lucide-react";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import { joinProjectPath, projectPathKey } from "../../shared/projectPath";
import type { useWorkspaceTree } from "./useWorkspaceTree";
import { projectName, resolveFileSearchPath } from "./workspaceState";

export function FileIcon({ name }: { name: string }) {
  if (/\.(md|markdown|txt|pdf)$/i.test(name)) return <FileText aria-hidden="true" className="file-text" />;
  if (/\.(tsx?|jsx?|mjs|css|html|rs|py|go)$/i.test(name)) return <FileCode2 aria-hidden="true" className="file-code" />;
  if (/\.(json|toml|ya?ml)$/i.test(name)) return <FileJson2 aria-hidden="true" className="file-config" />;
  if (/\.(png|svg|gif|webp|jpeg|jpg)$/i.test(name)) return <FileImage aria-hidden="true" className="file-image" />;
  return <File aria-hidden="true" />;
}

interface Props {
  roots: string[];
  tree: ReturnType<typeof useWorkspaceTree>;
  selected?: string;
  menuPath?: string;
  input: RefObject<HTMLInputElement | null>;
  query: string;
  onQuery: (query: string) => void;
  searchFiles?: (query: string, scope: "explorer") => Promise<FuzzyFileSearchResult[]>;
  onChoose: (path: string, directory: boolean) => void;
  onToggle: (path: string) => void;
  contextHandlers: (path: string, directory: boolean) => ComponentProps<"button">;
}

export function WorkspaceFileTree({ roots, tree, selected, menuPath, input, query, onQuery, searchFiles,
  onChoose, onToggle, contextHandlers }: Props) {
  const [results, setResults] = useState<FuzzyFileSearchResult[]>([]);
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const { directories, expand } = tree;
  const rootKeys = new Set(roots.map(projectPathKey));
  const filter = query.trim();
  const searching = !!(searchFiles && filter);
  useEffect(() => {
    if (!searchFiles || !filter) return;
    let cancelled = false;
    setPending(true);
    setFailure("");
    const timer = setTimeout(() => {
      void searchFiles(filter, "explorer").then(files => {
        if (cancelled) return;
        const unique = new Map(files.map(file => [projectPathKey(resolveFileSearchPath(file)), file]));
        setResults([...unique.values()]);
      }).catch(error => {
        if (!cancelled) setFailure(errorMessage(error));
      }).finally(() => {
        if (!cancelled) setPending(false);
      });
    }, 180);
    return () => { clearTimeout(timer); cancelled = true; };
  }, [filter, searchFiles]);

  const revealed = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (revealed.current !== selected || searching) revealed.current = undefined;
    if (!selected || searching || revealed.current) return;
    const row = scroll.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    revealed.current = selected;
  }, [directories, selected, searching]);

  function renderFolder(path: string, depth = 0): React.ReactNode {
    const key = projectPathKey(path);
    const state = directories[key];
    const current = selected === key;
    return <div key={key}>
      <button {...contextHandlers(path, true)} aria-current={current ? "page" : undefined}
        aria-expanded={!!state} className={`explorer-tree-row directory${depth ? "" : " explorer-root"}`}
        data-selected={current || menuPath === path} style={{ paddingLeft: 6 + depth * 14 }}
        title={path} onClick={() => onToggle(path)}>
        {state ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        {!depth ? <FolderRoot aria-hidden="true" /> : state ? <FolderOpen aria-hidden="true" /> : <Folder aria-hidden="true" />}
        <span>{projectName(path)}</span>
      </button>
      {state?.error ? <button className="explorer-tree-error" onClick={() => void expand(path, true)}>
        {state.error} · 重试</button>
        : state && !state.entries ? <p className="explorer-tree-note">读取中…</p>
        : state?.entries?.map(entry => {
          const child = joinProjectPath(path, entry.fileName);
          if (entry.isDirectory) return rootKeys.has(projectPathKey(child)) ? null : renderFolder(child, depth + 1);
          if (!entry.isFile || (filter && !entry.fileName.toLowerCase().includes(filter.toLowerCase()))) return null;
          const active = selected === projectPathKey(child);
          return <button {...contextHandlers(child, false)} key={child}
            className={`explorer-tree-row file${active ? " current-file" : ""}`} data-selected={menuPath === child}
            aria-current={active ? "page" : undefined} style={{ paddingLeft: 38 + depth * 14 }}
            onClick={() => onChoose(child, false)} title={child}>
            <FileIcon name={entry.fileName} /><span>{entry.fileName}</span>
          </button>;
        })}
      {state?.entries?.length === 0 && <p className="explorer-tree-note">空文件夹</p>}
    </div>;
  }

  return <aside className="explorer-tree-pane" aria-label="文件树">
    <div className="explorer-filter">
      <Search aria-hidden="true" />
      <input ref={input} value={query} onChange={event => onQuery(event.target.value)}
        aria-label={searchFiles ? "搜索项目文件" : "筛选已展开文件"}
        placeholder={searchFiles ? "搜索文件或文件夹" : "筛选已展开文件…"}
        onKeyDown={event => {
          if (event.key === "Escape" && query) { event.preventDefault(); onQuery(""); }
          if (event.key === "Enter" && !event.nativeEvent.isComposing && searching && results.length && !pending && !failure) {
            onChoose(resolveFileSearchPath(results[0]), results[0].match_type === "directory");
          }
        }} />
      {query && <CompactIconButton label="清空搜索" icon={<X />} className="inline-remove"
        onClick={() => { onQuery(""); input.current?.focus(); }} />}
    </div>
    <div ref={scroll} className="explorer-tree-scroll">
      {!searching ? roots.map(root => renderFolder(root))
        : pending ? <p className="explorer-tree-note" role="status">搜索中…</p>
        : failure ? <p className="explorer-tree-error" role="alert">{failure}</p>
        : !results.length ? <p className="explorer-tree-note">没有匹配的文件</p>
        : results.map(result => {
          const path = resolveFileSearchPath(result);
          const directory = result.match_type === "directory";
          return <button key={path} className="explorer-tree-row file match" title={path}
            onClick={() => onChoose(path, directory)}>
            {directory ? <Folder aria-hidden="true" /> : <FileIcon name={path} />}
            <span>{result.file_name}<small>{roots.length > 1 && projectName(result.root) + " / "}{result.path}</small></span>
          </button>;
        })}
    </div>
  </aside>;
}
