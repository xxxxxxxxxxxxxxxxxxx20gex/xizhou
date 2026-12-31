import {
  useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type ComponentProps, type Ref,
} from "react";
import {
  ChevronRight, CircleAlert, Copy, Eye, FolderOpen, MessageCircle, Paperclip, X,
} from "lucide-react";
import type { FsReadDirectoryEntry } from "../../generated/app-server/v2/FsReadDirectoryEntry";
import { PanelExpandIcon } from "../../shared/PanelIcons";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu, type ContextMenuAction } from "../../shared/ContextMenu";
import { writeClipboardText } from "../../shared/clipboard";
import { isMarkdownFile } from "../../shared/filePreview";
import { errorMessage } from "../../shared/errors";
import { isPathWithinRoot, joinProjectPath, projectPathKey } from "../../shared/projectPath";
import { AttachmentPreviewDialog } from "../attachments/AttachmentGallery";
import type { WatchWorkspacePath } from "../runtime/useWorkspaceFiles";
import type { LinkActions } from "../threads/conversationLinks";
import { projectName, projectRelativePath } from "./workspaceState";
import { useWorkspaceTree } from "./useWorkspaceTree";
import { useFileTabs } from "./useFileTabs";
import { WorkspaceFileTree } from "./WorkspaceFileTree";
import { FileReader } from "./FileReader";
import { FileTabs, FileToolbar } from "./FileNavigation";
import "./WorkspaceExplorer.css";

interface Props extends Pick<LinkActions, "onOpenThread" | "onOpenPath"> {
  rootPath: string;
  projectFolders?: string[];
  visible?: boolean;
  initialFile?: { path: string; anchor?: string } | null;
  conversationTitle?: string;
  onClose: () => void;
  onReturnToConversation?: () => void;
  readDirectory: (path: string) => Promise<FsReadDirectoryEntry[]>;
  readFile: (path: string) => Promise<string>;
  watchPath: WatchWorkspacePath;
  maximized: boolean;
  onToggleMaximize: () => void;
  onAddToConversation?: (path: string) => void;
  onRevealPath?: (path: string, directory: boolean) => Promise<void>;
  searchFiles?: ComponentProps<typeof WorkspaceFileTree>["searchFiles"];
}

type MenuState = { path: string; directory: boolean; x: number; y: number; anchor: HTMLElement; toolbar?: boolean };
type OpenLink = (path: string, anchor?: string) => void;

export function WorkspaceExplorer({ initialFile, ...props }: Props) {
  const { rootPath, projectFolders } = props;
  const roots = useMemo(() => [rootPath, ...(projectFolders ?? []).filter(path =>
    projectPathKey(path) !== projectPathKey(rootPath))], [rootPath, projectFolders]);
  // A source change resets the reader, but only a new conversation link should navigate.
  const openLink = useRef<OpenLink>(null);
  useEffect(() => {
    if (initialFile) openLink.current?.(initialFile.path, initialFile.anchor);
  }, [initialFile]);
  return <ProjectFiles key={JSON.stringify(roots.map(projectPathKey))} {...props} roots={roots} openLink={openLink} />;
}

function ProjectFiles({
  roots, rootPath, openLink, conversationTitle, onClose, onReturnToConversation, readDirectory, readFile,
  watchPath, maximized, onToggleMaximize, onAddToConversation, onRevealPath, searchFiles, visible = true,
  onOpenPath, onOpenThread,
}: Omit<Props, "initialFile"> & { roots: string[]; openLink: Ref<OpenLink> }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [actionError, setActionError] = useState("");
  const [annotationPath, setAnnotationPath] = useState<string | null>(null);
  const [folder, setFolder] = useState<string>();
  const [query, setQuery] = useState("");
  const [width, setWidth] = useState(760);
  const [treeWidth, setTreeWidth] = useState(224);
  const [splitTree, setSplitTree] = useState(true);
  const [browsing, setBrowsing] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const treeInput = useRef<HTMLInputElement>(null);
  const navigation = useRef(0);
  const files = useFileTabs(readFile, visible);
  const { open, active } = files;
  const tree = useWorkspaceTree(rootPath, visible, readDirectory, watchPath, files.refresh);
  const { expand, directories } = tree;
  const compact = width < 600;
  const showTree = !active || (compact ? browsing : splitTree);
  const showReader = !!active && !(compact && browsing);
  const split = showReader && showTree;
  const maximum = Math.min(380, width - 364);
  const actualWidth = Math.min(treeWidth, maximum);
  const closeMenu = useCallback(() => setMenu(null), []);
  const orderedRoots = useMemo(() => [...roots].sort((a, b) => b.length - a.length), [roots]);
  const rootOf = useCallback((path: string) => orderedRoots.find(root => isPathWithinRoot(root, path)), [orderedRoots]);

  useLayoutEffect(() => {
    const element = layer.current!;
    function measure() { if (element.clientWidth) setWidth(element.clientWidth); }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const showFolder = useCallback((path: string) => {
    setFolder(projectPathKey(path));
    setSplitTree(true);
    setBrowsing(true);
    void expand(path);
  }, [expand]);

  // A linked path may name a folder. Share its parent listing with the tree.
  // Explicit locations and file search results already identify a file.
  const navigate = useCallback((path: string, anchor?: string, directory?: boolean) => {
    const request = ++navigation.current;
    setQuery("");
    setMenu(null);
    setActionError("");
    const root = rootOf(path);
    function select() {
      open(path, anchor);
      setFolder(undefined);
      setBrowsing(false);
    }
    if (!root) {
      if (isMarkdownFile(path)) select();
      else setActionError("文件不在当前项目中");
      return;
    }
    if (projectPathKey(path) === projectPathKey(root)) return showFolder(root);
    const parts = projectRelativePath(root, path).split(/[\\/]/).filter(Boolean);
    const name = parts.pop()!;
    let parent = root;
    void expand(root);
    for (const part of parts) {
      parent = joinProjectPath(parent, part);
      void expand(parent);
    }
    if (directory) return showFolder(path);
    if (anchor || directory === false) return select();
    void expand(parent).then(entries => {
      if (navigation.current !== request) return;
      const folder = entries?.find(entry => entry.isDirectory && entry.fileName.toLowerCase() === name.toLowerCase());
      if (folder) showFolder(joinProjectPath(parent, folder.fileName));
      else select();
    });
  }, [open, rootOf, showFolder, expand]);

  useImperativeHandle(openLink, () => navigate, [navigate]);

  useEffect(() => {
    if (!visible) { setMenu(null); return; }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented ||
        document.querySelector(".attachment-preview-layer, .explorer-context-menu")) return;
      if (actionError) setActionError("");
      else if (compact && browsing && active) setBrowsing(false);
      else onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [actionError, active, browsing, compact, onClose, visible]);

  function toggleDirectory(path: string) {
    navigation.current++;
    if (directories[projectPathKey(path)]) tree.collapse(path, rootOf);
    else void expand(path);
  }

  function contextHandlers(path: string, directory: boolean): ComponentProps<"button"> {
    function show(anchor: HTMLElement, x: number, y: number) {
      navigation.current++;
      setActionError("");
      if (!directory) { open(path); setFolder(undefined); setBrowsing(compact); }
      setMenu({ path, directory, x, y, anchor });
    }
    return {
      onContextMenu: event => {
        event.preventDefault();
        show(event.currentTarget, event.clientX, event.clientY);
      },
      onKeyDown: event => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        show(event.currentTarget, bounds.left, bounds.bottom);
      },
    };
  }

  const actions: ContextMenuAction[] = [];
  if (menu) {
    const { path, directory } = menu;
    const root = rootOf(path);
    if (directory) actions.push({
      label: directories[projectPathKey(path)] ? "折叠文件夹" : "展开文件夹",
      icon: <FolderOpen />, run: () => toggleDirectory(path),
    });
    else {
      if (files.preview?.kind === "image") actions.push({
        label: "预览与批注", icon: <Eye />, run: () => setAnnotationPath(path),
      });
      else if (!menu.toolbar && !showReader && files.preview && files.preview.kind !== "binary") actions.push({
        label: "在栖舟中预览", icon: <Eye />, run: () => navigate(path, undefined, false),
      });
      if (onAddToConversation) actions.push({
        label: "添加到当前对话", icon: <Paperclip />, run: () => onAddToConversation(path),
      });
    }
    if (onRevealPath) actions.push({
      label: directory ? "在资源管理器中打开" : "在资源管理器中显示",
      icon: <FolderOpen />, run: () => onRevealPath(path, directory),
    });
    actions.push({ label: "复制完整路径", separatorBefore: !!actions.length, icon: <Copy />, run: () => writeClipboardText(path) });
    if (root) actions.push({ label: "复制相对路径", icon: <Copy />, run: () =>
      writeClipboardText(projectPathKey(path) === projectPathKey(root) ? "." : projectRelativePath(root, path)) });
    actions.push({ label: "复制文件名", icon: <Copy />, run: () => writeClipboardText(projectName(path)) });
  }

  function findFile() {
    navigation.current++;
    setSplitTree(true);
    setBrowsing(true);
    requestAnimationFrame(() => { treeInput.current?.focus(); treeInput.current?.select(); });
  }

  const openDocumentPath = useCallback((path: string, anchor?: string) => {
    if (!rootOf(path) && onOpenPath) return onOpenPath(path, anchor);
    navigate(path, anchor);
  }, [rootOf, navigate, onOpenPath]);

  function resize(value: number) {
    setTreeWidth(Math.max(184, Math.min(maximum, value)));
  }

  return <div ref={layer} className="workspace-explorer-layer" hidden={!visible} role="region" aria-label="项目文件浏览器">
    <header className="explorer-header">
      {maximized && onReturnToConversation &&
        <button className="explorer-return" onClick={onReturnToConversation} aria-label="返回对话" title={conversationTitle}>
          <MessageCircle aria-hidden="true" /><span>{conversationTitle || "新对话"}</span><ChevronRight aria-hidden="true" />
        </button>}
      {active ? <FileTabs files={files} onSelect={path => navigate(path, undefined, false)}
        onClose={key => {
          navigation.current++;
          files.close(key);
          setActionError("");
          setFolder(undefined);
          if (files.tabs.length === 1) requestAnimationFrame(() => treeInput.current?.focus());
        }} onFind={findFile} />
        : <strong className="explorer-title">项目文件</strong>}
      <div className="explorer-actions">
        {tree.watchError && <span role="img" aria-label="自动刷新不可用" title={tree.watchError}><CircleAlert /></span>}
        <CompactIconButton onClick={onToggleMaximize} label={maximized ? "恢复右侧功能区宽度" : "扩大右侧功能区"}
          icon={<PanelExpandIcon expanded={maximized} />} />
        <CompactIconButton onClick={onClose} label="关闭文件浏览器" title="关闭" icon={<X />} />
      </div>
    </header>
    {active && <FileToolbar key={active.key} files={files} root={rootOf(active.path)} treeShown={showTree}
      menuOpen={!!menu?.toolbar} onToggleTree={() => {
        if (compact) setBrowsing(!browsing);
        else { setSplitTree(!splitTree); setBrowsing(false); }
      }}
      onMenu={event => {
        if (menu?.toolbar) return closeMenu();
        const anchor = event.currentTarget;
        const { left, bottom } = anchor.getBoundingClientRect();
        setActionError("");
        setMenu({ path: active.path, directory: false, x: left, y: bottom, anchor, toolbar: true });
      }} onError={setActionError} onReveal={onRevealPath && (path => onRevealPath(path, false))} />}
    <div className="explorer-body" style={split ? { gridTemplateColumns: `minmax(0, 1fr) 0 ${actualWidth}px` } : undefined}>
      {active && <section className="explorer-preview-pane" inert={!showReader}>
        <FileReader key={active.key} path={active.path} source={active.source} top={active.top}
          preview={files.preview} error={files.error} scroll={files.scroll} selection={files.selection} onRetry={files.retry}
          onAnnotate={() => setAnnotationPath(active.path)} onOpenPath={openDocumentPath}
          onOpenThread={onOpenThread} onOpenError={setActionError} />
      </section>}
      {split && <div className="explorer-resizer" role="separator" aria-label="调整文件树宽度" aria-orientation="vertical"
        tabIndex={0} aria-valuemin={184} aria-valuemax={maximum} aria-valuenow={actualWidth}
        onKeyDown={event => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          event.preventDefault();
          resize(actualWidth + (event.key === "ArrowLeft" ? 16 : -16));
        }}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            resize(layer.current!.getBoundingClientRect().right - event.clientX);
          }
        }} />}
      {visible && showTree && <WorkspaceFileTree roots={roots} tree={tree} selected={folder ?? active?.key} menuPath={menu?.path}
        input={treeInput} query={query} onQuery={setQuery} searchFiles={searchFiles}
        onChoose={(path, directory) => navigate(path, undefined, directory)}
        onToggle={toggleDirectory} contextHandlers={contextHandlers} />}
    </div>
    {actionError && <div className="explorer-action-error" role="alert">{actionError}
      <CompactIconButton label="关闭提示" icon={<X />} onClick={() => setActionError("")} /></div>}
    {menu && <ContextMenu label="文件操作" x={menu.x} y={menu.y} anchor={menu.anchor} actions={actions} onClose={closeMenu}
      onError={error => setActionError(errorMessage(error))} />}
    {annotationPath && <AttachmentPreviewDialog key={annotationPath}
      target={{ kind: "image", name: projectName(annotationPath), path: annotationPath }}
      readFile={readFile} onClose={() => setAnnotationPath(null)} />}
  </div>;
}
