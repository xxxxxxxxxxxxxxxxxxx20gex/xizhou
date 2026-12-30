import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadProjectUpdatedNotification } from "../../generated/app-server/v2/ThreadProjectUpdatedNotification";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import type { ThreadReadStateChangedNotification } from "../../generated/app-server/v2/ThreadReadStateChangedNotification";
import type { ThreadSectionChangedNotification } from "../../generated/app-server/v2/ThreadSectionChangedNotification";
import type { ThreadStatus } from "../../generated/app-server/v2/ThreadStatus";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "./appServerClient";
import { readSavedThreadForks } from "./threadHistoryClient";
import { isMainConversation } from "./threadSource";
import type { AgentSessionAction } from "./sessionState";

type ThreadPatch = Partial<Pick<Thread, "projectId" | "section" | "sectionEnteredAt" | "name" | "status" | "forkedFromId">>;

interface PendingPage {
  fields: Map<string, ThreadPatch>;
  receipts: Map<string, { notification: ThreadReadState } | { expected: Set<string | undefined> }>;
  removed: Set<string>;
}

interface Props {
  codexHome?: string;
  ensureConnected: () => Promise<AppServerClient>;
  dispatch: Dispatch<AgentSessionAction>;
  currentThreadId: () => string | null;
  onRuntimeLog?: (message: string) => void;
  enabled?: boolean;
}

function mergeThread(threads: Thread[], thread: Thread) {
  return [thread, ...threads.filter((item) => item.id !== thread.id)];
}

function appendPage(current: Thread[], page: Map<string, Thread>) {
  const rows = new Map(current.map(thread => [thread.id, thread]));
  page.forEach((thread, id) => rows.set(id, thread));
  return [...rows.values()];
}

function retainBranchAncestors(listedThreads: Thread[], currentThreads: Thread[]) {
  const currentById = new Map(currentThreads.map((thread) => [thread.id, thread]));
  const retained = new Map(listedThreads.map((thread) => [thread.id, thread]));
  for (const thread of listedThreads) {
    let parentId = thread.forkedFromId;
    while (parentId && !retained.has(parentId)) {
      const parent = currentById.get(parentId);
      if (!parent) break;
      retained.set(parent.id, parent);
      parentId = parent.forkedFromId;
    }
  }
  return [...retained.values()];
}

// Core 0.177.4 omits fork origins from its list index. A confirmed root (null)
// differs from a thread whose session metadata has not been read yet.
function rememberOrigin(origins: Map<string, string | null>, id: string, parent: string | null) {
  origins.set(id, parent);
  if (origins.size > 1024) origins.delete(origins.keys().next().value!);
}

function withOrigin(thread: Thread, origins: Map<string, string | null>) {
  if (thread.forkedFromId) {
    rememberOrigin(origins, thread.id, thread.forkedFromId);
    return thread;
  }
  const parent = origins.get(thread.id);
  return parent ? { ...thread, forkedFromId: parent } : thread;
}

export function useThreadHistory({ codexHome, ensureConnected, dispatch, currentThreadId, onRuntimeLog, enabled = true }: Props) {
  const initialLoadStartedRef = useRef(false);
  const pendingPage = useRef<PendingPage | null>(null);
  const origins = useRef(new Map<string, string | null>());
  const [{ threads, readStates }, setHistory] = useState<{ threads: Thread[]; readStates: ReadonlyMap<string, ThreadReadState> }>(
    () => ({ threads: [], readStates: new Map() }),
  );
  const pendingWrites = useRef(new Map<string, { revision: string }>());
  const sectionRequests = useRef(new Map<string, symbol>());
  const nextCursorRef = useRef<string | null>(null);
  const archivedRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  // Browsing the archive must not replace live rows or their read receipts.
  const [archiveRows, setArchiveRows] = useState<Thread[] | null>(null);

  const load = useCallback(async (append: boolean, archivedView: boolean) => {
    initialLoadStartedRef.current = true;
    const page: PendingPage = { fields: new Map(), receipts: new Map(), removed: new Set() };
    pendingPage.current = page;
    setLoading(true);
    setError("");
    try {
      const client = await ensureConnected();
      if (pendingPage.current !== page) return;
      const response = await client.listThreads({
        cursor: append ? nextCursorRef.current : null,
        limit: 30,
        sortKey: "recency_at",
        sortDirection: "desc",
        archived: archivedView,
      });
      if (pendingPage.current !== page) return;
      const main = response.data.filter(isMainConversation);
      const missing = main.filter(t => t.path && !t.forkedFromId && !origins.current.has(t.id) && !page.removed.has(t.id));
      if (missing.length) {
        try {
          const saved = await readSavedThreadForks(missing.map(t => t.id));
          if (pendingPage.current !== page) return;
          for (const [id, parent] of Object.entries(saved)) {
            if (!page.removed.has(id) && !origins.current.has(id)) rememberOrigin(origins.current, id, parent);
          }
        } catch {
          if (pendingPage.current !== page) return;
          onRuntimeLog?.("未能读取历史分支来源，已保留可用的会话列表。");
        }
      }
      const listedThreads = main.filter(thread => !page.removed.has(thread.id)).map(thread => {
        const row = withOrigin(thread, origins.current);
        const fields = page.fields.get(thread.id);
        return fields ? { ...row, ...fields } : row;
      });
      const listed = new Map(listedThreads.map(thread => [thread.id, thread]));
      nextCursorRef.current = response.nextCursor;
      setHasMore(response.nextCursor !== null);
      if (archivedView) {
        setArchiveRows(current => append && current ? appendPage(current, listed) : listedThreads);
        return true;
      }
      const activeId = currentThreadId();
      const active = activeId ? listed.get(activeId) : undefined;
      if (active) dispatch({ type: "updateThread", thread: active });
      setHistory(current => {
        let rows = listedThreads;
        if (append) {
          rows = appendPage(current.threads, listed);
        } else {
          const retainedActive = !active && current.threads.find(thread => thread.id === activeId);
          if (retainedActive) rows = [retainedActive, ...rows];
          // Completion refreshes only page one. Never infer a removal from a partial list.
          if (response.nextCursor !== null) {
            const pending = current.threads.filter(thread => thread.id !== activeId && !listed.has(thread.id)
              && (thread.status.type === "active" || current.readStates.get(thread.id)?.firstUnread));
            rows = [...rows, ...pending.slice(0, 128)];
          }
          rows = retainBranchAncestors(rows, current.threads);
        }
        const receipts = new Map<string, ThreadReadState>();
        for (const { id } of rows) {
          const live = current.readStates.get(id);
          const change = page.receipts.get(id);
          let receipt = listed.has(id) ? response.readStates?.[id] : live;
          // History has already applied the revision check. Only a notification
          // can supply a live state for a row that was not loaded yet.
          if (change && "notification" in change) receipt = live ?? change.notification;
          else if (change && (!receipt || change.expected.has(receipt.revision))) receipt = live;
          if (receipt) receipts.set(id, receipt);
        }
        return { threads: rows, readStates: receipts };
      });
      return true;
    } catch (loadError) {
      if (pendingPage.current === page) setError(errorMessage(loadError));
      return false;
    } finally {
      if (pendingPage.current === page) {
        pendingPage.current = null;
        setLoading(false);
      }
    }
  }, [currentThreadId, dispatch, ensureConnected, onRuntimeLog]);

  const refresh = useCallback((append = false) => (
    load(append, archivedRef.current)
  ), [load]);

  const loadMore = useCallback(() => refresh(true), [refresh]);

  const onReadStateChanged = useCallback(({ threadId, readState }: ThreadReadStateChangedNotification,
    previous?: ThreadReadState | null) => {
    const receipts = pendingPage.current?.receipts;
    if (previous === undefined) receipts?.set(threadId, { notification: readState });
    else if (receipts) {
      const change = receipts.get(threadId);
      if (!change) receipts.set(threadId, { expected: new Set([previous?.revision]) });
      else if ("expected" in change) change.expected.add(previous?.revision);
    }
    setHistory(current => {
      const existing = current.readStates.get(threadId);
      if (previous !== undefined && existing?.revision !== previous?.revision) return current;
      if (!existing && !current.threads.some(thread => thread.id === threadId)) return current;
      return { ...current, readStates: new Map(current.readStates).set(threadId, readState) };
    });
  }, []);

  const markRead = useCallback(async (threadId: string, receipt: ThreadReadState, read: boolean) => {
    if (pendingWrites.current.get(threadId)?.revision === receipt.revision || read === (receipt.firstUnread === null)) return;
    // A newly displayed revision supersedes an earlier write for this thread.
    const token = { revision: receipt.revision };
    pendingWrites.current.set(threadId, token);
    setError(current => current.startsWith("更新会话已读状态失败：") ? "" : current);
    try {
      const client = await ensureConnected();
      if (pendingWrites.current.get(threadId) !== token) return;
      const { readState } = await client.updateReadState({
        threadId, operation: { type: read ? "read" : "unread" }, expectedRevision: receipt.revision,
      });
      if (pendingWrites.current.get(threadId) !== token) return;
      onReadStateChanged({ threadId, readState }, receipt);
    } catch (cause) {
      if (pendingWrites.current.get(threadId) !== token) return;
      const updated = await refresh();
      if (updated && pendingWrites.current.get(threadId) === token) setError(`更新会话已读状态失败：${errorMessage(cause)}`);
    } finally {
      if (pendingWrites.current.get(threadId) === token) pendingWrites.current.delete(threadId);
    }
  }, [ensureConnected, onReadStateChanged, refresh]);

  const clearReceipts = useCallback(() => {
    pendingPage.current = null;
    setLoading(false);
    pendingWrites.current.clear();
    sectionRequests.current.clear();
    setHistory(current => ({ ...current, readStates: new Map() }));
  }, []);

  const switchList = useCallback((archived: boolean) => {
    pendingPage.current = null;
    sectionRequests.current.clear();
    archivedRef.current = archived;
    nextCursorRef.current = null;
    setError("");
    setArchiveRows(archived ? [] : null);
    setHasMore(false);
  }, []);

  const resetHistory = useCallback(() => {
    clearReceipts();
    origins.current.clear();
    initialLoadStartedRef.current = false;
    switchList(false);
    setHistory({ threads: [], readStates: new Map() });
  }, [clearReceipts, switchList]);

  useEffect(() => {
    // A directory switched offline needs its first page on the next connection.
    if (enabled && !initialLoadStartedRef.current) void refresh();
  }, [codexHome, enabled, refresh]);

  const showArchived = useCallback((nextArchived: boolean) => {
    if (nextArchived === archivedRef.current) return;
    switchList(nextArchived);
    void load(false, nextArchived);
  }, [switchList, load]);

  const upsert = useCallback((thread: Thread) => {
    const row = withOrigin(thread, origins.current);
    setHistory(current => ({ ...current, threads: mergeThread(current.threads, row) }));
  }, []);

  const patchThread = useCallback((threadId: string, patch: ThreadPatch) => {
    const fields = pendingPage.current?.fields;
    fields?.set(threadId, { ...fields.get(threadId), ...patch });
    const update = (rows: Thread[]) => {
      const index = rows.findIndex(thread => thread.id === threadId);
      if (index === -1) return rows;
      const next = rows.slice();
      next[index] = { ...rows[index], ...patch };
      return next;
    };
    setHistory(current => {
      const threads = update(current.threads);
      return threads === current.threads ? current : { ...current, threads };
    });
    if (archivedRef.current) setArchiveRows(current => current && update(current));
  }, []);

  const onThreadOpened = useCallback(({ id, forkedFromId }: Thread) => {
    if (forkedFromId && origins.current.get(id) !== forkedFromId) {
      rememberOrigin(origins.current, id, forkedFromId);
      patchThread(id, { forkedFromId });
    }
  }, [patchThread]);

  const onThreadProjectUpdated = useCallback(({ threadId, projectId }: ThreadProjectUpdatedNotification) => {
    patchThread(threadId, { projectId });
    dispatch({ type: "threadProjectUpdated", threadId, projectId });
  }, [dispatch, patchThread]);

  const onSectionChanged = useCallback(async ({ threadId }: ThreadSectionChangedNotification) => {
    const token = Symbol();
    sectionRequests.current.set(threadId, token);
    try {
      const client = await ensureConnected();
      if (sectionRequests.current.get(threadId) !== token) return;
      const { data } = await client.listThreads({ includedThreadIds: [threadId], archived: archivedRef.current, limit: 1 });
      if (sectionRequests.current.get(threadId) !== token || data[0]?.id !== threadId) return;
      const { section, sectionEnteredAt } = data[0];
      patchThread(threadId, { section, sectionEnteredAt });
      dispatch({ type: "threadSectionChanged", threadId, section, sectionEnteredAt });
    } catch (cause) {
      if (sectionRequests.current.get(threadId) === token) setError(`同步会话分组失败：${errorMessage(cause)}`);
    } finally {
      if (sectionRequests.current.get(threadId) === token) sectionRequests.current.delete(threadId);
    }
  }, [dispatch, ensureConnected, patchThread]);

  const rename = useCallback((threadId: string, name: string | null) => {
    patchThread(threadId, { name });
  }, [patchThread]);

  const updateStatus = useCallback((threadId: string, status: ThreadStatus) => {
    patchThread(threadId, { status });
  }, [patchThread]);

  const remove = useCallback((threadId: string) => {
    pendingPage.current?.removed.add(threadId);
    origins.current.delete(threadId);
    sectionRequests.current.delete(threadId);
    pendingWrites.current.delete(threadId);
    if (archivedRef.current) setArchiveRows(current => current && current.filter(thread => thread.id !== threadId));
    setHistory(current => {
      const next = new Map(current.readStates);
      next.delete(threadId);
      return { threads: current.threads.filter(thread => thread.id !== threadId), readStates: next };
    });
  }, []);

  const showActiveWith = useCallback((thread: Thread) => {
    switchList(false);
    setLoading(false);
    upsert(thread);
  }, [switchList, upsert]);

  const search = useMemo(() => ({
    async titles(searchTerm: string, archived: boolean, cursor: string | null) {
      return (await ensureConnected()).listThreads({ searchTerm, archived, cursor, limit: 20, sortKey: "recency_at" });
    },
    async body(searchTerm: string, archived: boolean, cursor: string | null) {
      return (await ensureConnected()).searchThreads({ searchTerm, archived, cursor, limit: 20 });
    },
    async matches(threadId: string, searchTerm: string, cursor: string | null) {
      return (await ensureConnected()).searchOccurrences({ threadId, searchTerm, cursor, limit: 32 });
    },
    async read(threadId: string, cursor?: string) {
      const result = await (await ensureConnected()).listThreadTurns({ threadId, cursor, limit: 1, itemsView: "summary", sortDirection: "desc" });
      return result.data[0];
    },
  }), [ensureConnected]);

  return {
    search,
    threads: archiveRows ?? threads,
    activeThreads: threads,
    readStates,
    markRead,
    onReadStateChanged,
    clearReceipts,
    resetHistory,
    archived: archiveRows !== null,
    loading,
    error,
    hasMore,
    refresh,
    loadMore,
    showArchived,
    upsert,
    onThreadOpened,
    onSectionChanged, onThreadProjectUpdated,
    rename,
    updateStatus,
    remove,
    showActiveWith,
  };
}
