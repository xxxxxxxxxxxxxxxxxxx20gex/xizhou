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
  setMainView: (view: "conversation") => void;
}

export function WorkspaceHistory({ session, projects, defaultProjectRoots, indicator, positions, setMainView }: Props) {
  const { codexHome, historyReadStates, markThreadRead, openThread, historyWindow: { hasPosition } } = session;
  const open = useCallback(async (threadId: string) => {
    setMainView("conversation");
    const receipt = historyReadStates.get(threadId);
    if (await openThread(threadId) && receipt?.firstUnread && !hasPosition(threadId)
      && !positions.has(JSON.stringify([codexHome, threadId]))) void markThreadRead(threadId, receipt, true);
  }, [codexHome, hasPosition, historyReadStates, markThreadRead, openThread, positions, setMainView]);

  const openResult = useCallback(async (id: string, hit?: HistoryAnchor) => {
    if (!await openThread(id, hit)) return false;
    setMainView("conversation");
    return true;
  }, [openThread, setMainView]);

  return <ThreadHistoryList
    projects={projects}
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
    disabled={session.submitting || session.openingThreadId !== null || session.threadActionId !== null}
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
