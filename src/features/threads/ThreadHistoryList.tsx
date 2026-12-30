import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  Copy,
  ChevronRight,
  Plus,
  Ellipsis,
  SquarePen,
  FilePenLine,
  Mail,
  MailOpen,
  FolderPlus,
  Folder,
  FolderOpen,
  History,
  Pin,
  Trash2,
} from "lucide-react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import { threadButtonState } from "../../shared/threadButtonState";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { ContextMenu, type ContextMenuAction } from "../../shared/ContextMenu";
import { writeClipboardText } from "../../shared/clipboard";
import { SessionActionConfirmDialog } from "./SessionActionConfirmDialog";
import { ProjectMenu, type ProjectSelection } from "./ProjectMenu";
import type { AgentSession } from "../runtime/useAgentSession";
import { ThreadIndicator, type Indicator } from "./ThreadIndicator";
import { HistorySearch, type SearchProps } from "./HistorySearch";
import { useHistoryOrder } from "./useHistoryOrder";
import { useHistoryDrag } from "./useHistoryDrag";
import { projectKey, projectPathKey } from "../../shared/projectPath";
import { isThreadPinned } from "../runtime/threadSection";
import { historyGroupKey, historyGroups, primaryKey } from "./historyGroups";
import type { useSidebarProjects } from "./useSidebarProjects";
import {
  threadReference,
  threadReferenceKind,
  threadTitle,
  threadFullTitle,
  threadBranchIndent,
} from "./threadPresentation";

interface Props {
  search?: SearchProps["api"];
  onSearchOpen?: SearchProps["onOpen"];
  projects: ReturnType<typeof useSidebarProjects>;
  onNewProjectChat?: (path: string, key: string) => void;
  prepareProjectArchive?: AgentSession["prepareProjectArchive"];
  orderScope?: string;
  defaultProjectRoots?: readonly string[];
  threads: Thread[];
  readStates?: ReadonlyMap<string, ThreadReadState>;
  onMarkRead?: (threadId: string, receipt: ThreadReadState, read: boolean) => Promise<void>;
  archived: boolean;
  activeThreadId: string | null;
  openingThreadId?: string | null;
  loading: boolean;
  error: string;
  disabled: boolean;
  actionThreadId: string | null;
  runningThreadIds: Pick<ReadonlySet<string>, "has">;
  indicator?: (thread: Thread) => Indicator | undefined;
  hasMore: boolean;
  onOpen: (threadId: string) => void;
  onRename: (threadId: string, name: string) => void;
  onTogglePin: (thread: Thread) => void;
  onArchive: (threadId: string) => void;
  onUnarchive: (threadId: string) => void;
  onDelete: (threadId: string) => void;
  onShowArchived: (archived: boolean) => void;
  onLoadMore: () => void;
}

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

interface ThreadMenuState {
  threadId: string;
  x: number;
  y: number;
  anchor: HTMLElement;
}

function useProjectDisclosure(scope: string, folders: ReturnType<typeof historyGroups>["folders"], props: Props) {
  const [state, setState] = useState({ scope, expanded: true, open: new Map<string, boolean>() });
  // Only newly mounted folders take their default. A session switch must not
  // undo the user's disclosure choices or keep removed projects in memory.
  if (scope !== state.scope || folders.length !== state.open.size || folders.some(group => !state.open.has(group.key))) {
    const open = new Map<string, boolean>();
    for (const group of folders) {
      const key = group.key;
      const previous = scope === state.scope ? state.open.get(key) : undefined;
      open.set(key, previous ?? (props.archived || folders.length === 1 || !group.threads.length || group.threads.some(t => t.id === props.activeThreadId)));
    }
    setState({ scope, expanded: scope !== state.scope || !folders.length || state.expanded, open });
  }
  function toggle(path: string, expanded: boolean) {
    setState(current => current.open.get(path) === expanded ? current
      : { ...current, open: new Map(current.open).set(path, expanded) });
  }
  return { ...state, toggle, setExpanded: (expanded: boolean) => setState(current =>
    current.scope === scope ? { ...current, expanded } : current) };
}

function ProjectSection({ projects, archived, disclosure, children, threads }: {
  projects: Props["projects"]; threads: Thread[]; archived: boolean; disclosure: ReturnType<typeof useProjectDisclosure>; children: ReactNode;
}) {
  const { expanded, setExpanded } = disclosure;
  if (archived) return children;
  return <section className="history-projects" aria-label="项目">
    <div className="history-projects-header">
      <button type="button" className="history-section-title" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        项目<ChevronRight aria-hidden="true" />
      </button>
      <CompactIconButton label="添加项目" icon={<Plus aria-hidden="true" />} disabled={projects.choosing}
        onClick={async () => { if (await projects.add(threads)) setExpanded(true); }} />
    </div>
    {children}
  </section>;
}

function OpeningStatus() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? <small role="status" className="thread-opening">打开中</small> : null;
}

export const ThreadHistoryList = memo(function ThreadHistoryList(props: Props) {
  const projects = props.projects;
  const viewToggle = useRef<HTMLButtonElement>(null);
  const defaultRoots = useMemo(() => new Set(props.defaultProjectRoots?.map(projectPathKey)), [props.defaultProjectRoots]);
  const order = useHistoryOrder(props.threads, props.orderScope ?? "default", props.archived, defaultRoots, projects.index);
  const { folders: projectGroups, pinned, ordinary, ordinaryIds, recent, visibleThreads, dragItems } = useMemo(() => {
    const hidden = new Set(projects.removed);
    const visible = (thread: Thread) => !hidden.has(projectKey(thread.cwd, thread.projectId));
    const visibleThreads = props.threads.filter(visible);
    const groups = historyGroups(order.ordered.filter(visible), visibleThreads, defaultRoots,
      props.archived ? [] : projects.added, projects.order, projects.pinned, projects.index);
    const dragItems = visibleThreads.map(thread => ({ id: thread.id, group: historyGroupKey(thread, defaultRoots, projects.index) }));
    return { ...groups, visibleThreads, dragItems };
  }, [defaultRoots, order.ordered, projects, props.archived, props.threads]);
  const isPinnedProject = (key: string) => projects.pinned.includes(key);
  const switching = props.openingThreadId != null;
  const canReorder = !props.archived && !props.disabled && !switching && !props.loading && !props.actionThreadId;
  const dragScope = `${props.orderScope ?? "default"}:${props.archived}:${JSON.stringify(props.defaultProjectRoots)}`;
  const disclosure = useProjectDisclosure(dragScope, projectGroups, props);
  const visibleRecent = disclosure.expanded ? recent.filter(thread => !disclosure.open.get(primaryKey(thread.cwd, projects.index, thread.projectId))) : recent;
  const drag = useHistoryDrag(dragItems, canReorder, order.move, "data-history-thread", dragScope);
  function moveProject(source: string, target: string, after: boolean) {
    if (!canReorder) return;
    projects.move(source, target, after, projectGroups.map(group => group.key));
  }
  const projectDrag = useHistoryDrag(projectGroups.map(group => ({ id: group.key, group: isPinnedProject(group.key) ? "pinned-projects" : "projects" })), canReorder, moveProject, "data-history-project", dragScope);
  const [projectMenu, setProjectMenu] = useState<ProjectSelection | null>(null);
  const menuKey = projectMenu ? projectMenu.key : "";
  if (projectMenu && (projectMenu.scope !== dragScope || !disclosure.open.has(menuKey))) setProjectMenu(null);
  const closeProjectMenu = useCallback(() => setProjectMenu(null), []);
  const [copyFeedback, setCopyFeedback] = useState<{ threadId: string; label: string } | null>(null);
  const [menu, setMenu] = useState<ThreadMenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Thread | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!copyFeedback) return;
    const timeout = window.setTimeout(() => setCopyFeedback(null), 1_800);
    return () => window.clearTimeout(timeout);
  }, [copyFeedback]);

  function rename(thread: Thread) {
    const previous = threadFullTitle(thread);
    const name = window.prompt("重命名会话", previous);
    if (name?.trim() && name.trim() !== previous) props.onRename(thread.id, name);
  }

  function confirmPendingDelete() {
    if (!pendingDelete) return;
    setPendingDelete(null);
    props.onDelete(pendingDelete.id);
  }

  async function copyReference(thread: Thread) {
    const kind = threadReferenceKind(thread);
    try {
      await writeClipboardText(threadReference(thread));
      setCopyFeedback({ threadId: thread.id, label: `已复制 Session ${kind}` });
    } catch {
      setCopyFeedback({ threadId: thread.id, label: "复制失败" });
    }
  }

  function openMenu(event: MouseEvent<HTMLDivElement>, threadId: string) {
    setProjectMenu(null);
    event.preventDefault();
    const row = event.currentTarget;
    // The ContextMenu key and Shift+F10 can report 0,0; anchor those menus to the row instead.
    const bounds = row.getBoundingClientRect();
    const fromKeyboard = event.clientX === 0 && event.clientY === 0;
    const focused = document.activeElement instanceof HTMLElement && row.contains(document.activeElement) ? document.activeElement : null;
    setMenu({
      threadId,
      x: fromKeyboard ? bounds.right - 8 : event.clientX,
      y: fromKeyboard ? bounds.bottom - 4 : event.clientY,
      anchor: focused ?? row.querySelector<HTMLElement>("button:not(:disabled)") ?? row,
    });
  }

  function menuActions(thread: Thread): ContextMenuAction[] {
    const busy = switching || props.disabled || props.actionThreadId === thread.id;
    const running = props.runningThreadIds.has(thread.id);
    const receipt = props.readStates?.get(thread.id);
    const markRead = props.onMarkRead;
    return [
      { label: threadReferenceKind(thread) === "路径" ? "复制 Session 路径" : "复制 Session ID", icon: <Copy aria-hidden="true" />, run: () => copyReference(thread) },
      ...(!props.archived && receipt && markRead ? [{
        label: receipt.firstUnread ? "标为已读" : "标为未读",
        icon: receipt.firstUnread ? <MailOpen aria-hidden="true" /> : <Mail aria-hidden="true" />,
        disabled: busy,
        run: () => markRead(thread.id, receipt, !!receipt.firstUnread),
      }] : []),
      props.archived
        ? { label: "恢复 Session", icon: <ArchiveRestore aria-hidden="true" />, disabled: busy, run: () => props.onUnarchive(thread.id) }
        : { label: "重命名", icon: <FilePenLine aria-hidden="true" />, disabled: busy, run: () => rename(thread) },
      { label: "永久删除", icon: <Trash2 aria-hidden="true" />, disabled: busy || running, run: () => setPendingDelete(thread) },
    ];
  }

  const menuThread = menu ? visibleThreads.find((thread) => thread.id === menu.threadId) : undefined;

  function removeProject(path: string) {
    if (projects.remove(path)) {
      if (projectMenu?.dialog) requestAnimationFrame(() => viewToggle.current?.focus());
      else viewToggle.current?.focus();
    }
  }

  function openProjectMenu(event: MouseEvent<HTMLElement>, group: { key: string; path: string; label: string }, fromButton = false) {
    event.preventDefault();
    event.stopPropagation();
    setMenu(null);
    const anchor = event.currentTarget;
    if (fromButton && projectMenu?.anchor === anchor) return closeProjectMenu();
    const rect = anchor.getBoundingClientRect();
    const atPointer = !fromButton && (event.clientX !== 0 || event.clientY !== 0);
    setProjectMenu({ key: group.key, path: group.path, label: group.label, scope: dragScope, anchor,
      x: atPointer ? event.clientX : fromButton ? rect.left : rect.right - 64,
      y: atPointer ? event.clientY : rect.bottom + 2 });
  }

  function renderThreads(threads: Thread[], inRecent = false) {
    const members = inRecent ? ordinary : threads;
    const byId = new Map(threads.map(thread => [thread.id, thread]));
    return threads.map((thread) => {
      const shortcut = inRecent && !ordinaryIds.has(thread.id);
      const sortable = !shortcut && canReorder;
      const depth = threadBranchIndent(thread, byId);
      const busy = props.disabled || props.actionThreadId === thread.id;
      const running = props.runningThreadIds.has(thread.id);
      const menuOpen = menu?.threadId === thread.id;
      const state: Indicator | undefined = props.archived ? undefined : props.indicator?.(thread)
        ?? (running ? { kind: "running" } : props.readStates?.get(thread.id)?.firstUnread ? { kind: "unread" } : undefined);
      const opening = thread.id === props.openingThreadId;
      const feedback = copyFeedback?.threadId === thread.id ? copyFeedback.label : null;
      return (
        <div className={`thread-row ${thread.id === props.activeThreadId ? "active" : ""} ${running ? "running" : ""} ${depth ? "branched" : ""} ${menuOpen ? "action-open" : ""}`} style={{ "--thread-depth": depth } as CSSProperties} key={thread.id} onContextMenu={(event) => openMenu(event, thread.id)}
          data-history-thread={shortcut ? undefined : thread.id} data-recent-thread={shortcut ? thread.id : undefined} aria-busy={opening || undefined}
        >
          {sortable && drag.target?.id === thread.id && <span aria-hidden="true" className={`thread-drop-marker ${drag.target.after ? "after" : "before"}`} />}
          <button
            className="thread-main"
            onPointerDown={sortable ? (event) => drag.pointerDown(event, thread.id) : undefined}
            onPointerMove={drag.pointerMove}
            onPointerUp={drag.pointerUp}
            onPointerCancel={drag.cancel}
            onLostPointerCapture={drag.cancel}
            onDragStart={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (!sortable || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
              event.preventDefault();
              const target = members[members.indexOf(thread) + (event.key === "ArrowUp" ? -1 : 1)];
              if (target) order.move(thread.id, target.id, event.key === "ArrowDown");
            }}
            aria-keyshortcuts={sortable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
            aria-current={thread.id === props.activeThreadId ? "page" : undefined}
            disabled={busy || props.archived}
            aria-disabled={switching || undefined}
            onClick={() => { if (!switching && (shortcut || !drag.consumeClick())) props.onOpen(thread.id); }}
            title={props.archived
              ? `${threadFullTitle(thread)}\n${dateFormatter.format(new Date(thread.updatedAt * 1000))}\n恢复 Session 后可打开`
              : `${threadFullTitle(thread)}\n${thread.cwd}\n${dateFormatter.format(new Date(thread.updatedAt * 1000))}${sortable ? "\n在组内拖动调整顺序，或按 Alt+↑ / Alt+↓" : ""}`}
          >
            <span className="thread-copy">
              <span className="thread-title"><span className="thread-title-text">{threadTitle(thread)}</span></span>
              {feedback && <small role="status" className="thread-feedback">{feedback}</small>}
            </span>
            <ThreadIndicator state={state} />
          </button>
          <div className={`thread-actions ${menuOpen ? "menu-open" : ""}`}>
            {opening && <OpeningStatus />}
            {props.archived ? (
              <CompactIconButton className="thread-action-button" disabled={busy} onClick={() => props.onUnarchive(thread.id)} label="恢复 Session" icon={<ArchiveRestore aria-hidden="true" />} />
            ) : <>
              <CompactIconButton className="thread-action-button" {...threadButtonState(switching, busy)} onClick={() => props.onTogglePin(thread)} label={isThreadPinned(thread) ? "取消置顶" : "置顶"} icon={<Pin aria-hidden="true" fill={isThreadPinned(thread) ? "currentColor" : "none"} />} />
              <CompactIconButton className="thread-action-button" {...threadButtonState(switching, busy || running)} onClick={() => props.onArchive(thread.id)} label={running ? "运行中无法归档" : "归档"} icon={<Archive aria-hidden="true" />} />
            </>}
          </div>
        </div>
      );
    });
  }

  return (
    <>
      <div className="history-toolbar">
        <CompactIconButton
          ref={viewToggle}
          className={props.archived ? "history-archive-active" : undefined}
          label={props.archived ? "返回会话列表" : "查看归档会话"}
          icon={props.archived ? <Archive aria-hidden="true" /> : <History aria-hidden="true" />}
          onClick={() => props.onShowArchived(!props.archived)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const archived = event.key === "ArrowRight";
            if (archived !== props.archived) props.onShowArchived(archived);
          }}
        />
        {props.search && props.onSearchOpen && <HistorySearch key={String(props.archived)} api={props.search} onOpen={props.onSearchOpen}
          disabled={switching || props.disabled} archived={props.archived} hidden={projects.removed} />}
        {(props.archived || !projectGroups.length) && <CompactIconButton label="添加项目" icon={<FolderPlus aria-hidden="true" />} disabled={projects.choosing} onClick={() => void projects.add(props.threads)} />}
      </div>
      <nav className="thread-list" aria-label={props.archived ? "已归档会话" : "本地历史会话"}>
        {order.error && <p className="sidebar-error" role="alert">{order.error}</p>}
        {projects.error && <p className="sidebar-error" role="alert">{projects.error}</p>}
        {props.error && <p className="sidebar-error">{props.error}</p>}
        {!props.error && !props.loading && !projectGroups.length && !visibleThreads.length && (
          <p className="sidebar-empty">{props.archived ? "暂无归档会话" : "暂无会话"}</p>
        )}
        {pinned.length > 0 && <details className="history-pinned" open aria-label="置顶" key={dragScope + ":pinned"}>
          <summary className="history-section-title">置顶<ChevronRight aria-hidden="true" /></summary>
          {renderThreads(pinned)}
        </details>}
        {projectGroups.length > 0 && <ProjectSection key={dragScope} projects={projects} threads={props.threads} archived={props.archived} disclosure={disclosure}>
          {disclosure.expanded && projectGroups.map(group => {
            const key = group.key;
            const open = disclosure.open.get(key);
            const menuOpen = key === menuKey;
            return <details key={key} className="history-project project" aria-label={group.label} data-history-project={key}
              open={open} onToggle={event => disclosure.toggle(key, event.currentTarget.open)}>
              <summary className="history-project-heading" title={canReorder ? `${group.path}\n拖动调整项目顺序，或按 Alt+↑ / Alt+↓` : group.path}
                onContextMenu={event => openProjectMenu(event, group)}
                data-menu-open={menuOpen || undefined}
                aria-keyshortcuts={canReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
                onPointerDown={event => {
                  projectDrag.pointerDown(event, key);
                }}
                onPointerMove={projectDrag.pointerMove}
                onPointerUp={projectDrag.pointerUp}
                onPointerCancel={projectDrag.cancel}
                onLostPointerCapture={projectDrag.cancel}
                onDragStart={event => event.preventDefault()}
                onClick={event => { if (projectDrag.consumeClick()) event.preventDefault(); }}
                onKeyDown={event => {
                  if (event.target !== event.currentTarget || !canReorder || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                  event.preventDefault();
                  const peers = projectGroups.filter(item => isPinnedProject(item.key) === isPinnedProject(group.key));
                  const target = peers[peers.indexOf(group) + (event.key === "ArrowUp" ? -1 : 1)];
                  if (target) moveProject(group.key, target.key, event.key === "ArrowDown");
                }}
              >
                <Folder className="history-folder-closed" aria-hidden="true" />
                <FolderOpen className="history-folder-open" aria-hidden="true" />
                <span className="history-project-name">{group.label}</span>
                {projectDrag.target?.id === key && <span aria-hidden="true" className={`project-drop-marker ${projectDrag.target.after ? "after" : "before"}`} />}
                {isPinnedProject(group.key) && <Pin className="project-pin" aria-label="已置顶项目" />}
                <span className="project-actions" onPointerDown={event => event.stopPropagation()}
                  onClick={event => { event.stopPropagation(); event.preventDefault(); }}>
                  <CompactIconButton label={`${group.label} 的更多操作`} title="更多操作" icon={<Ellipsis />}
                    aria-haspopup="menu" aria-expanded={menuOpen && !projectMenu?.dialog}
                    onClick={event => openProjectMenu(event, group, true)} />
                  {props.onNewProjectChat && <CompactIconButton label={`在 ${group.label} 中新建对话`} title="新建对话"
                    icon={<SquarePen />} {...threadButtonState(switching, props.disabled)}
                    onClick={() => props.onNewProjectChat?.(group.path, group.key)} />}
                </span>
              </summary>
              {open && (group.threads.length ? renderThreads(group.threads) : <p className="sidebar-empty">暂无会话</p>)}
            </details>;
          })}
        </ProjectSection>}
        {props.archived ? renderThreads(ordinary) : visibleRecent.length > 0 && <section className="history-recent" aria-label="最近">
          <h3 className="history-section-title">最近</h3>
          {renderThreads(visibleRecent, true)}
        </section>}
        {props.hasMore && <button className="load-more" disabled={props.loading} onClick={props.onLoadMore}>{props.loading ? "加载中…" : "加载更多"}</button>}
      </nav>
      {menu && menuThread && <ContextMenu label="会话操作" x={menu.x} y={menu.y} anchor={menu.anchor} actions={menuActions(menuThread)} onClose={closeMenu} onError={() => setCopyFeedback({ threadId: menu.threadId, label: "操作失败" })} />}
      {projectMenu && <ProjectMenu item={projectMenu} projects={projects} defaultRoots={defaultRoots} canReorder={canReorder}
        prepareArchive={props.archived ? undefined : props.prepareProjectArchive} busy={switching || props.disabled}
        onClose={closeProjectMenu} onSelect={setProjectMenu} onRemove={removeProject} />}
      {pendingDelete && (
        <SessionActionConfirmDialog
          thread={pendingDelete}
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmPendingDelete}
        />
      )}
    </>
  );
});
