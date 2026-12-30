import { useCallback } from "react";
import type { AgentSession } from "../runtime/useAgentSession";
import type { HistoryAnchor } from "../runtime/sessionState";
import { ThreadHistoryList } from "../threads/ThreadHistoryList";
import type { useThreadIndicator } from "../threads/ThreadIndicator";
import type { useSidebarProjects } from "../threads/useSidebarProjects";

interface Props {
  session: AgentSession;
  projects: ReturnType<typeof useSidebarProjects>;
  defaultProjectRoots?: readonly string[];
  indicator: ReturnType<typeof useThreadIndicator>;
  positions: ReadonlyMap<string, unknown>;
  openLatest: (threadId: string, options: { markAsRead: boolean }) => Promise<boolean>;
  setMainView: (view: "conversation") => void;
  onNewProjectChat?: (path: string, key: string) => void;
}

export function WorkspaceHistory({ session, projects, defaultProjectRoots, indicator, positions, openLatest, setMainView, onNewProjectChat }: Props) {
  const { codexHome, historyReadStates, markThreadRead, openThread, historyWindow: { hasPosition } } = session;
  const activeId = session.thread?.id;
  const open = useCallback(async (threadId: string) => {
    const receipt = historyReadStates.get(threadId);
    if (receipt?.firstUnread && (threadId === activeId || hasPosition(threadId)
      || positions.has(JSON.stringify([codexHome, threadId])))) {
      await openLatest(threadId, { markAsRead: true });
      return;
    }
    setMainView("conversation");
    await openThread(threadId, undefined, { markAsRead: !!receipt?.firstUnread });
  }, [activeId, codexHome, hasPosition, historyReadStates, openLatest, openThread, positions, setMainView]);

  const openResult = useCallback(async (id: string, hit?: HistoryAnchor) => {
    if (!await openThread(id, hit)) return false;
    setMainView("conversation");
    return true;
  }, [openThread, setMainView]);

  return <ThreadHistoryList
    projects={projects}
    onNewProjectChat={onNewProjectChat}
    prepareProjectArchive={session.prepareProjectArchive}
    orderScope={codexHome}
    defaultProjectRoots={defaultProjectRoots}
    threads={session.history}
    search={session.historySearch}
    onSearchOpen={openResult}
    readStates={historyReadStates}
    onMarkRead={markThreadRead}
    archived={session.historyArchived}
    activeThreadId={session.thread?.id ?? null}
    openingThreadId={session.openingThreadId}
    loading={session.historyLoading}
    error={session.historyError}
    disabled={session.submitting || session.threadActionId !== null}
    actionThreadId={session.threadActionId}
    runningThreadIds={session.runningTurns}
    indicator={indicator}
    hasMore={session.historyHasMore}
    onOpen={open}
    onRename={session.renameThread}
    onTogglePin={session.toggleThreadPin}
    onArchive={session.archiveThread}
    onUnarchive={session.unarchiveThread}
    onDelete={session.deleteThread}
    onShowArchived={session.showArchivedHistory}
    onLoadMore={session.loadMoreHistory}
  />;
}
