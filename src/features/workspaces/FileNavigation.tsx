import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { BookOpen, Check, CodeXml, Copy, Ellipsis, FolderOpen, PanelRight, Plus, X } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { writeClipboardText } from "../../shared/clipboard";
import { errorMessage } from "../../shared/errors";
import { formatFileSize, isMarkdownFile } from "../../shared/filePreview";
import type { useFileTabs } from "./useFileTabs";
import { FileIcon } from "./WorkspaceFileTree";
import { projectName, projectRelativePath } from "./workspaceState";

type Files = ReturnType<typeof useFileTabs>;

export function FileTabs({ files, onSelect, onClose, onFind }: {
  files: Files;
  onSelect: (path: string) => void;
  onClose: (key: string) => void;
  onFind: () => void;
}) {
  const { tabs, active } = files;
  const strip = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  useLayoutEffect(() => {
    const el = strip.current!;
    const showActive = () => {
      const tab = el.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!tab) return;
      const item = tab.parentElement!;
      const left = item.offsetLeft;
      if (left < el.scrollLeft) el.scrollLeft = left;
      else if (left + item.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = left + item.offsetWidth - el.clientWidth;
      if (refocus.current) { tab.focus({ preventScroll: true }); refocus.current = false; }
    };
    showActive();
    const observer = new ResizeObserver(showActive);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active?.key, tabs.length]);

  function navigate(event: KeyboardEvent, index: number) {
    const { key } = event;
    if (key === "Delete") {
      event.preventDefault();
      refocus.current = true;
      onClose(tabs[index].key);
      return;
    }
    let next;
    switch (key) {
      case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    onSelect(tabs[next].path);
    strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus({ preventScroll: true });
  }

  return <>
    <div ref={strip} className="explorer-tabs" role="tablist" aria-label="打开的文件"
      onWheel={event => {
        const el = event.currentTarget;
        if (!event.deltaX && el.scrollWidth > el.clientWidth) el.scrollLeft += event.deltaY;
      }}>
      {tabs.map(({ path, key }, index) => {
        const name = projectName(path);
        const selected = key === active?.key;
        return <div key={key} role="presentation" className="explorer-tab">
          <button type="button" role="tab" aria-selected={selected} title={path}
            tabIndex={selected ? 0 : -1} onClick={() => onSelect(path)} onKeyDown={event => navigate(event, index)}>
            <FileIcon name={name} /><span>{name}</span>
          </button>
          <CompactIconButton className="inline-remove" label={`关闭 ${name}`} icon={<X />}
            onClick={() => { refocus.current = true; onClose(key); }} tabIndex={selected ? 0 : -1} />
        </div>;
      })}
    </div>
    <CompactIconButton label="打开其他文件" icon={<Plus />} onClick={onFind} />
  </>;
}

interface BarProps {
  files: Files;
  root?: string;
  treeShown: boolean;
  menuOpen: boolean;
  onToggleTree: () => void;
  onMenu: (event: MouseEvent<HTMLButtonElement>) => void;
  onError: (message: string) => void;
  onReveal?: (path: string) => Promise<void>;
}

export function FileToolbar({ files, root, treeShown, menuOpen, onToggleTree, onMenu, onError, onReveal }: BarProps) {
  const { active, preview } = files;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!active) return null;
  const { path, source } = active;
  const relative = root ? projectRelativePath(root, path) : path;
  const trail = (root ? projectName(root) + "/" : "") + relative.replace(/\\/g, "/");
  const text = preview?.kind === "text" ? preview : null;
  return <div className="explorer-preview-bar">
    <span className="explorer-breadcrumb" title={path} dir="rtl"><bdi dir="ltr">{trail.split("/").join(" / ")}</bdi></span>
    {preview && <small>{formatFileSize(preview.byteSize)}</small>}
    {text && isMarkdownFile(path) && <button type="button" className="explorer-mode"
      aria-label={source ? "阅读文档" : "查看源码"} title={source ? "阅读文档" : "查看源码"} onClick={files.toggleSource}>
      {source ? <BookOpen /> : <CodeXml />}<span>{source ? "阅读" : "源码"}</span>
    </button>}
    {text && <CompactIconButton label={copied ? "已复制" : text.truncated ? "复制预览部分" : "复制原文"}
      icon={copied ? <Check /> : <Copy />} onClick={() => {
        void writeClipboardText(text.content).then(() => setCopied(true)).catch(error => onError(errorMessage(error)));
      }} />}
    {onReveal && <CompactIconButton className="explorer-reveal" label="在资源管理器中显示" icon={<FolderOpen />}
      onClick={() => void onReveal(path).catch(error => onError(errorMessage(error)))} />}
    <CompactIconButton label="文件操作" aria-haspopup="menu" aria-expanded={menuOpen} icon={<Ellipsis />} onClick={onMenu} />
    <CompactIconButton label={treeShown ? "收起文件树" : "显示文件树"} aria-expanded={treeShown}
      icon={<PanelRight />} className="explorer-tree-toggle" onClick={onToggleTree} />
  </div>;
}
