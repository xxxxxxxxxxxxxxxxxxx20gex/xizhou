import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Archive, Check, Copy, Folder, FolderClosed, FolderPlus, Pin, PinOff, Settings, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu } from "../../shared/ContextMenu";
import { writeClipboardText } from "../../shared/clipboard";
import { errorMessage } from "../../shared/errors";
import { projectPathKey } from "../../shared/projectPath";
import type { AgentSession } from "../runtime/useAgentSession";
import { folderName } from "./projectIndex";
import { isDailyFolder } from "./historyGroups";
import type { useSidebarProjects } from "./useSidebarProjects";
import "./ProjectMenu.css";

type Projects = ReturnType<typeof useSidebarProjects>;
type PrepareArchive = AgentSession["prepareProjectArchive"];
type Plan = Awaited<ReturnType<PrepareArchive>>;
export interface ProjectSelection {
  key: string;
  path: string;
  label: string;
  anchor: HTMLElement;
  scope: string;
  x: number;
  y: number;
  dialog?: "settings" | "archive";
}

export function ProjectMenu({ item, projects, defaultRoots, canReorder, onClose, onSelect, onRemove, prepareArchive, busy }: {
  item: ProjectSelection;
  projects: Projects;
  defaultRoots: ReadonlySet<string>;
  canReorder: boolean;
  busy: boolean;
  onClose: () => void;
  onSelect: (item: ProjectSelection) => void;
  onRemove: (path: string) => void;
  prepareArchive?: PrepareArchive;
}) {
  const { key, path, x, y, anchor, dialog } = item;
  const pinned = projects.pinned.includes(key);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!dialog) return;
    const element = ref.current!;
    element.showModal();
    element.querySelector<HTMLElement>("input, .project-cancel")?.focus();
    return () => element.close();
  }, [dialog]);

  if (!dialog) return <ContextMenu label="项目操作" x={x} y={y} anchor={anchor}
    onClose={onClose} onError={onClose} actions={[
      { label: pinned ? "取消置顶项目" : "置顶项目", shortcut: "P", icon: pinned ? <PinOff /> : <Pin />,
        disabled: !canReorder, run: () => projects.togglePin(key) },
      { label: "本地项目设置", shortcut: "E", icon: <Settings />, run: () => onSelect({ ...item, dialog: "settings" }) },
      ...(prepareArchive ? [{ label: "归档会话", shortcut: "A", icon: <Archive />, separatorBefore: true,
        disabled: busy, run: () => onSelect({ ...item, dialog: "archive" }) }] : []),
      { label: "从侧栏移除", icon: <X />, separatorBefore: true, run: () => onRemove(key) },
    ]} />;

  return <dialog ref={ref} className="project-dialog" aria-labelledby="project-dialog-title"
    onCancel={onClose} onKeyDown={event => event.stopPropagation()}>
    {dialog === "settings" ? <ProjectSettings projectKey={key} path={path} projects={projects} close={onClose} defaultRoots={defaultRoots} onRemove={onRemove} />
      : prepareArchive && <ProjectArchive item={item} projects={projects} prepare={prepareArchive} close={onClose} />}
  </dialog>;
}

function ProjectSettings({ projectKey: key, path, projects, defaultRoots, close, onRemove }: {
  projectKey: string; path: string; projects: Projects; defaultRoots: ReadonlySet<string>; close: () => void; onRemove: (path: string) => void;
}) {
  const project = projects.index.get(key);
  const [name, setName] = useState(project?.name || (folderName(path).length <= 64 ? folderName(path) : ""));
  const [folders, setFolders] = useState(project?.folders ?? [path]);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function addFolder() {
    setChoosing(true);
    setError("");
    try {
      const selected = await open({ directory: true, multiple: true, title: "添加文件夹" });
      if (!selected) return;
      const next = new Map(folders.map(folder => [projectPathKey(folder), folder]));
      for (const folder of selected) {
        const key = projectPathKey(folder);
        if (next.has(key)) continue;
        if (isDailyFolder(folder, defaultRoots)) return setError("普通会话的日期目录不能作为来源文件夹。");
        next.set(key, folder);
      }
      setFolders([...next.values()]);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setChoosing(false);
    }
  }

  const names = new Map<string, number>();
  for (const folder of folders) names.set(folderName(folder), (names.get(folderName(folder)) ?? 0) + 1);
  return <form className="project-settings" onSubmit={async event => {
    event.preventDefault();
    if (saving || choosing) return;
    setSaving(true);
    setError("");
    if (await projects.configure(key, name, folders)) close();
    else setSaving(false);
  }}>
    <header>
      <h2 id="project-dialog-title">项目设置</h2>
      <CompactIconButton label="关闭" icon={<X />} onClick={close} />
    </header>
    <label className="project-name">
      <FolderClosed aria-hidden="true" />
      <input aria-label="项目名称" value={name} maxLength={64} placeholder={folderName(folders[0])} onChange={event => setName(event.target.value)} />
    </label>
    <h3>来源文件夹</h3>
    <div className="project-sources">
      <div className="project-source-list">
        {folders.map((folder, index) => {
          const label = folderName(folder);
          const duplicate = names.get(label)! > 1;
          return <div className="project-source" key={folder}>
            <button type="button" className="project-open" title={folder} aria-label={`在资源管理器中打开 ${label}`}
              onClick={() => void invoke("reveal_path_in_explorer", { path: folder }).catch(reason => setError(errorMessage(reason)))}>
              <Folder aria-hidden="true" /><span dir="auto">{duplicate ? folder : label}</span>
            </button>
            <CompactIconButton className="project-copy" label={copied === folder ? "已复制项目路径" : "复制项目路径"} icon={copied === folder ? <Check /> : <Copy />}
              onClick={async () => {
                try { await writeClipboardText(folder); setCopied(folder); setError(""); }
                catch (reason) { setError(errorMessage(reason)); }
              }} />
            {index === 0 ? <span className="project-primary">主目录</span>
              : <button type="button" className="project-promote" onClick={() => setFolders([folder, ...folders.filter(item => item !== folder)])}>设为主目录</button>}
            {folders.length > 1 && <CompactIconButton label={`移除文件夹 ${label}`} icon={<X />}
              onClick={() => setFolders(folders.filter(item => item !== folder))} />}
          </div>;
        })}
      </div>
      <button type="button" className="project-add-source" onClick={() => void addFolder()} disabled={choosing || saving}>
        <FolderPlus aria-hidden="true" />添加文件夹
      </button>
    </div>
    {folders.length > 1 && <p>AI 可见全部来源路径。「工作区写入」允许修改这 {folders.length} 个文件夹。</p>}
    {(error || projects.error) && <p role="alert">{error || projects.error}</p>}
    <footer>
      <button type="button" className="project-remove" title="只从侧栏移除，保留文件和会话" onClick={() => onRemove(key)}>从侧栏移除</button>
      <button type="button" className="project-cancel" onClick={close}>取消</button>
      <button type="submit" className="primary-button" disabled={choosing || saving}>保存</button>
    </footer>
  </form>;
}

function ProjectArchive({ item, projects, prepare, close }: {
  item: ProjectSelection; projects: Projects; prepare: PrepareArchive; close: () => void;
}) {
  const [plan, setPlan] = useState<Plan>();
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const load = useEffectEvent((signal: AbortSignal) => {
    const project = projects.index.get(item.key);
    const folders = project?.folders.filter(path => projects.index.get(projectPathKey(path)) === project) ?? [item.path];
    const id = item.key.startsWith("id:") ? item.key.slice(3) : undefined;
    return prepare(id && !project ? [] : folders, signal, id);
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal).then(result => { if (!signal.aborted) setPlan(result); })
      .catch(reason => { if (!signal.aborted) setError(errorMessage(reason)); });
    return () => controller.abort();
  }, [attempt]);

  async function archive() {
    if (!plan || completed !== undefined) return;
    // Keep the folder available for new chats when its last history row leaves.
    if (!projects.added.includes(item.key) && !projects.enroll(item.key)) return;
    setCompleted(0);
    const { done, error } = await plan.run(setCompleted);
    if (done === plan.count) close();
    else setError(`已归档 ${done} 个会话，其余会话已保留。${error}`);
  }

  return <>
    <h2 id="project-dialog-title">归档「{item.label}」的会话</h2>
    {error ? <p role="alert">{error}</p> : !plan ? <p role="status">正在查找会话…</p>
      : completed !== undefined ? <p role="status">已归档 {completed} / {plan.count}</p>
      : <p>{plan.count ? `将归档 ${plan.count} 个会话，可从归档列表恢复。` : plan.more ? "前 1,000 条记录中没有可归档的会话。" : "没有可归档的会话。"}
        {plan.more && plan.count > 0 && "本次只处理这一批。"}置顶、运行中和有待发消息的会话会保留。</p>}
    {projects.error && <p role="alert">{projects.error}</p>}
    <footer>
      <button type="button" className="project-cancel" onClick={close}>
        {error || plan?.count === 0 ? "关闭" : completed !== undefined ? "停止" : "取消"}
      </button>
      {error ? <button type="button" className="primary-button" onClick={() => {
        setError(""); setCompleted(undefined); setPlan(undefined); setAttempt(n => n + 1);
      }}>重新检查</button> : plan && plan.count > 0 && completed === undefined &&
        <button type="button" className="primary-button" onClick={() => void archive()}>归档会话</button>}
    </footer>
  </>;
}
