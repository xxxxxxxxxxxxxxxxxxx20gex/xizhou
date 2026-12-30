import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadSettingsUpdateParams } from "../../generated/app-server/v2/ThreadSettingsUpdateParams";
import { errorMessage } from "../../shared/errors";
import { projectPathKey } from "../../shared/projectPath";
import { workspaceParams, type ProjectFolders } from "./projectWorkspace";
import { threadPermissions } from "../approvals/permissionModes";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction } from "./sessionState";
import { isThreadPinned, PINNED_THREAD_SECTION_ID } from "./threadSection";
import { isMainConversation } from "./threadSource";

interface Props {
  activeThreadRef: MutableRefObject<Thread | null | undefined>;
  getProjectFolders?: ProjectFolders;
  onThreadDeleted?: (threadId: string) => void;
  threadIdRef: MutableRefObject<string | null>;
  threadOperationRef: MutableRefObject<symbol | null>;
  subscribedThreadIdsRef: MutableRefObject<Set<string>>;
  ensureConnected: () => Promise<AppServerClient>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  isThreadRunning: (threadId: string) => boolean;
  hasPendingWork: (threadId: string) => boolean;
  setError: Dispatch<SetStateAction<string>>;
  dispatch: Dispatch<AgentSessionAction>;
  applyThreadRuntimeState: (thread: Thread) => void;
  clearActiveThread: () => void;
  clearQueuedThread: (threadId: string) => void;
  removeFromHistory: (threadId: string) => void;
  renameInHistory: (threadId: string, name: string | null) => void;
  showActiveWith: (thread: Thread) => void;
  unsubscribeIfIdle: (threadId: string | null) => Promise<void>;
}

export function useThreadActions({
  activeThreadRef, getProjectFolders,
  onThreadDeleted,
  threadIdRef,
  threadOperationRef,
  subscribedThreadIdsRef,
  ensureConnected,
  ensureActiveThread,
  isThreadRunning,
  hasPendingWork,
  setError,
  dispatch,
  applyThreadRuntimeState,
  clearActiveThread,
  clearQueuedThread,
  removeFromHistory,
  renameInHistory,
  showActiveWith,
  unsubscribeIfIdle,
}: Props) {
  const [threadActionId, setThreadActionId] = useState<string | null>(null);

  const beginAction = useCallback((threadId: string) => {
    if (threadOperationRef.current) return null;
    const token = Symbol();
    threadOperationRef.current = token;
    setThreadActionId(threadId);
    return token;
  }, [threadOperationRef]);

  const isCurrent = useCallback((token: symbol) => threadOperationRef.current === token, [threadOperationRef]);

  const finishAction = useCallback((token: symbol) => {
    if (threadOperationRef.current !== token) return;
    threadOperationRef.current = null;
    setThreadActionId(null);
  }, [threadOperationRef]);

  const invalidateActions = useCallback(() => setThreadActionId(null), []);

  const changePermissions = useCallback(async (params: Pick<ThreadSettingsUpdateParams, "permissions" | "approvalPolicy" | "approvalsReviewer">) => {
    const threadId = threadIdRef.current;
    if (!threadId) return;
    const token = beginAction(threadId);
    if (!token) return setError("会话正在处理其他操作，请稍后再修改权限。");
    try {
      const { client } = await ensureActiveThread();
      if (!isCurrent(token)) return;
      // The acknowledgement is empty. Only thread/settings/updated changes the displayed selection.
      await client.updateThreadSettings({ ...params, threadId });
    } catch (error) {
      if (isCurrent(token)) setError(`权限设置未能同步：${errorMessage(error)}`);
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureActiveThread, finishAction, isCurrent, setError, threadIdRef]);

  const renameThread = useCallback(async (threadId: string, name: string) => {
    const normalizedName = name.trim();
    if (!normalizedName) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await client.setThreadName({ threadId, name: normalizedName });
      if (!isCurrent(token)) return false;
      renameInHistory(threadId, normalizedName);
      dispatch({ type: "renameThread", threadId, name: normalizedName });
      return true;
    } catch (renameError) {
      if (isCurrent(token)) setError(errorMessage(renameError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, dispatch, ensureConnected, finishAction, isCurrent, renameInHistory, setError]);

  const toggleThreadPin = useCallback(async (thread: Thread) => {
    const token = beginAction(thread.id);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      const pinned = !isThreadPinned(thread);
      await client.moveThreadToSection({
        threadId: thread.id,
        sectionId: pinned ? PINNED_THREAD_SECTION_ID : null,
      });
      // The section change notification supplies the authoritative update path.
      return isCurrent(token);
    } catch (pinError) {
      if (isCurrent(token)) setError(errorMessage(pinError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureConnected, finishAction, isCurrent, setError]);

  const removeThreadFromServer = useCallback(async (
    threadId: string,
    remove: (client: AppServerClient, threadId: string) => Promise<unknown>,
    onRemoved?: (id: string) => void,
    onFailure: (message: string) => void = setError,
  ) => {
    if (isThreadRunning(threadId)) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await remove(client, threadId);
      if (!isCurrent(token)) return false;
      onRemoved?.(threadId);
      clearQueuedThread(threadId);
      if (threadId === threadIdRef.current) clearActiveThread();
      removeFromHistory(threadId);
      return true;
    } catch (removeError) {
      if (isCurrent(token)) onFailure(errorMessage(removeError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, clearActiveThread, clearQueuedThread, ensureConnected, finishAction, isCurrent, isThreadRunning, removeFromHistory, setError, threadIdRef]);

  const archiveThread = useCallback(
    (threadId: string, onFailure?: (message: string) => void) =>
      removeThreadFromServer(threadId, (client, id) => client.archiveThread({ threadId: id }), undefined, onFailure),
    [removeThreadFromServer],
  );

  // Snapshot IDs before moving any rows. Archiving while paging invalidates the list cursor.
  const prepareProjectArchive = useCallback(async (cwd: string[], signal: AbortSignal, projectId?: string) => {
    const client = await ensureConnected();
    const sources = new Set(cwd.map(projectPathKey));
    const ids = new Set<string>();
    // A project can keep threads whose cwd is no longer a source. Only the
    // unassigned legacy portion is safe to query by exact directory.
    let native = !!projectId;
    let cursor: string | null = null;
    let more = false;
    for (let page = 0; page < 10; page++) {
      signal.throwIfAborted();
      const filter = native ? { projectId } : { projectId: null, cwd };
      const result = await client.listThreads({ ...filter, archived: false, cursor, limit: 100 });
      for (const thread of result.data) {
        const belongs = native ? thread.projectId === projectId : !thread.projectId && sources.has(projectPathKey(thread.cwd));
        if (belongs && isMainConversation(thread) && !isThreadPinned(thread)
          && thread.status.type !== "active" && !hasPendingWork(thread.id)) ids.add(thread.id);
      }
      cursor = result.nextCursor;
      more = !!cursor || (native && cwd.length > 0);
      if (!more || ids.size >= 100) break;
      if (!cursor) native = false;
    }
    const batch = [...ids].slice(0, 100);
    return {
      count: batch.length,
      more: more || ids.size > batch.length,
      async run(progress: (count: number) => void) {
        let done = 0;
        let error = "";
        for (const id of batch) {
          if (signal.aborted) break;
          if (hasPendingWork(id)) continue;
          if (!await archiveThread(id, message => { error = message; })) break;
          progress(++done);
        }
        return { done, error };
      },
    };
  }, [archiveThread, ensureConnected, hasPendingWork]);

  const unarchiveThread = useCallback(async (threadId: string) => {
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      await client.unarchiveThread({ threadId });
      if (!isCurrent(token)) return false;
      removeFromHistory(threadId);
      return true;
    } catch (unarchiveError) {
      if (isCurrent(token)) setError(errorMessage(unarchiveError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [beginAction, ensureConnected, finishAction, isCurrent, removeFromHistory, setError]);

  const deleteThread = useCallback(
    (threadId: string) => removeThreadFromServer(threadId, (client, id) => client.deleteThread({ threadId: id }), onThreadDeleted),
    [onThreadDeleted, removeThreadFromServer],
  );

  const forkThread = useCallback(async (threadId: string, lastTurnId?: string) => {
    if (!lastTurnId && isThreadRunning(threadId)) return false;
    const token = beginAction(threadId);
    if (!token) return false;
    setError("");
    try {
      const client = await ensureConnected();
      if (!isCurrent(token)) return false;
      const source = activeThreadRef.current;
      const response = await client.forkThread({
        threadId, lastTurnId, ephemeral: false, excludeTurns: true,
        ...workspaceParams(source?.id === threadId ? source.cwd : null, getProjectFolders, "existing", source?.projectId),
      });
      if (!isCurrent(token)) return false;
      const { thread, history } = await client.hydrateThreadHistory(response.thread, undefined);
      if (!isCurrent(token)) return false;
      await unsubscribeIfIdle(threadIdRef.current);
      if (!isCurrent(token)) return false;
      threadIdRef.current = thread.id;
      subscribedThreadIdsRef.current.add(thread.id);
      applyThreadRuntimeState(thread);
      dispatch({ type: "loadThread", thread, history, permissions: threadPermissions(response) });
      showActiveWith(thread);
      return true;
    } catch (forkError) {
      if (isCurrent(token)) setError(errorMessage(forkError));
      return false;
    } finally {
      finishAction(token);
    }
  }, [activeThreadRef, getProjectFolders, applyThreadRuntimeState, beginAction, dispatch, ensureConnected, finishAction, isCurrent,
    isThreadRunning, setError, showActiveWith, subscribedThreadIdsRef, threadIdRef, unsubscribeIfIdle]);

  return {
    threadActionId,
    changePermissions,
    invalidateActions,
    renameThread,
    toggleThreadPin,
    archiveThread,
    prepareProjectArchive,
    unarchiveThread,
    deleteThread,
    forkThread,
  };
}
