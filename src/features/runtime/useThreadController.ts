import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadNameUpdatedNotification } from "../../generated/app-server/v2/ThreadNameUpdatedNotification";
import type { ThreadStartedNotification } from "../../generated/app-server/v2/ThreadStartedNotification";
import type { ThreadStatusChangedNotification } from "../../generated/app-server/v2/ThreadStatusChangedNotification";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { TurnStartedNotification } from "../../generated/app-server/v2/TurnStartedNotification";
import { errorMessage } from "../../shared/errors";
import type { ApprovalReviewerMode, PermissionMode } from "../approvals/permissionModes";
import { readSavedThreadSummary, resumeWithHistory } from "./threadHistoryClient";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionAction, HistoryAnchor } from "./sessionState";
import { turnCollaboration, turnModelParams, type FileMention, type ImageAttachment, type ExtensionMention } from "./sessionInput";
import type { ThreadQueueChangedNotification } from "../../generated/app-server/v2/ThreadQueueChangedNotification";
import { useNativeQueue } from "./useNativeQueue";
import { useThreadRevert } from "./useThreadRevert";
import { isMainConversation } from "./threadSource";
import type { RunningTurn, RunningTurnKind } from "./useRunningTurns";
import { useThreadActions } from "./useThreadActions";
import { useThreadHistory } from "./useThreadHistory";
import { useThreadReview } from "./useThreadReview";
import { LiveTurns } from "./liveTurns";
import type { ProjectFolders } from "./projectWorkspace";
import { useThreadSubscriptions } from "./useThreadSubscriptions";
import { useTurnExecution } from "./useTurnExecution";

type EnsureConnected = () => Promise<AppServerClient>;

interface Props {
  titles?: import("./firstTurnTitles").FirstTurnTitles;
  codexHome?: string;
  onRuntimeLog: (line: string) => void;
  onThreadCreated?: (threadId: string) => void;
  onThreadDeleted?: (threadId: string) => void;
  onNewTask?: () => void;
  clientRef: MutableRefObject<AppServerClient | null>;
  ensureConnected: EnsureConnected;
  settings: ModelSettings;
  modelError?: string;
  modelPending?: boolean;
  originalUnavailable?: boolean;
  onModelAccepted?: (threadId: string, model: ModelSettings) => void;
  personalization?: PersonalizationSettings;
  permissionMode: PermissionMode;
  approvalReviewer: ApprovalReviewerMode;
  projectCwd: string | null;
  projectId?: string;
  getProjectFolders?: ProjectFolders;
  activeThread?: Thread | null;
  settingsReady?: boolean;
  dispatch: Dispatch<AgentSessionAction>;
  submitting: boolean;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  markThreadStopped: (threadId: string) => void;
  markThreadStatus: (threadId: string, status: Thread["status"]) => void;
  getRunningTurn: (threadId: string) => RunningTurn | undefined;
  isThreadRunning: (threadId: string) => boolean;
}

function activeTurn(thread: Thread) {
  return [...thread.turns].reverse().find((turn) => turn.status === "inProgress");
}

export function useThreadController(props: Props) {
  const {
    approvalReviewer,
    onRuntimeLog, onThreadCreated, onThreadDeleted, onNewTask,
    clientRef,
    dispatch,
    ensureConnected,
    getRunningTurn,
    isThreadRunning,
    markThreadRunning,
    markThreadStatus,
    markThreadStopped,
    permissionMode,
    projectCwd, projectId, getProjectFolders,
    settingsReady = true,
    setError,
    setSubmitting,
    settings,
    personalization,
    submitting,
  } = props;
  const [liveTurns] = useState(() => new LiveTurns());
  const threadIdRef = useRef<string | null>(null);
  const activeThreadRef = useRef(props.activeThread);
  useLayoutEffect(() => { activeThreadRef.current = props.activeThread; }, [props.activeThread]);
  const completedTurnIdRef = useRef<string | null>(null);
  // Only the operation that acquired the slot can release it after an async boundary.
  const threadOperationRef = useRef<symbol | null>(null);
  const openingRef = useRef<string | null>(null);
  const [openingThreadId, setOpeningThreadId] = useState<string | null>(null);
  // Event handlers need the latest membership immediately. React consumes
  // the same immutable snapshot even when only a background goal changes.
  const [activeGoalIds, setActiveGoalIds] = useState<ReadonlySet<string>>(() => new Set());
  const activeGoals = useRef(activeGoalIds);
  const updateActiveGoal = useCallback((id: string, active: boolean) => {
    if (activeGoals.current.has(id) === active) return false;
    const next = new Set(activeGoals.current);
    if (active) next.add(id);
    else next.delete(id);
    activeGoals.current = next;
    setActiveGoalIds(next);
    return true;
  }, []);
  const hasActiveGoal = useCallback((id: string) => activeGoals.current.has(id), []);
  const currentThreadId = useCallback(() => threadIdRef.current, []);
  const threadHistory = useThreadHistory({
    codexHome: props.codexHome,
    onRuntimeLog,
    ensureConnected: ensureConnected,
    dispatch: dispatch,
    currentThreadId,
    enabled: settingsReady,
  });
  const {
    activeThreads: activeHistory,
    readStates: historyReadStates,
    markRead,
    onReadStateChanged,
    archived: historyArchived,
    error: historyError,
    hasMore: historyHasMore,
    loadMore: loadMoreHistory,
    loading: historyLoading,
    refresh: refreshHistory,
    remove: removeFromHistory,
    rename: renameInHistory,
    showActiveWith,
    showArchived: showArchivedHistory,
    threads: history,
    clearReceipts,
    updateStatus: updateHistoryStatus,
    upsert: upsertHistory,
    onThreadOpened,
  } = threadHistory;

  const applyThreadRuntimeState = useCallback((thread: Thread) => {
    const runningTurn = activeTurn(thread);
    if (thread.status.type === "active") markThreadStatus(thread.id, thread.status);
    if (runningTurn && (thread.status.type === "active" || getRunningTurn(thread.id)?.turnId === runningTurn.id)) {
      markThreadRunning(thread.id, runningTurn.id, "unknown");
    } else if (thread.status.type !== "active") markThreadStatus(thread.id, thread.status);
  }, [getRunningTurn, markThreadRunning, markThreadStatus]);

  const {
    subscribedThreadIdsRef, detaching, hasMainThread, ensureActiveThread, unsubscribeIfIdle, resetSubscriptions,
  } = useThreadSubscriptions({
    activeThreadRef, getProjectFolders,
    threadIdRef, ensureConnected, isThreadRunning, hasActiveGoal, onRuntimeLog, dispatch, applyThreadRuntimeState,
  });

  // These Core operations take only a thread ID. Set the selected model on the idle
  // thread before starting one. Previously queued submissions keep the original route.
  const { modelError, modelPending, originalUnavailable, onModelAccepted } = props;
  const ensureModelThread = useCallback(async () => {
    if (modelError) throw new Error(modelError);
    const active = await ensureActiveThread();
    const { client, threadId } = active;
    if (modelPending) {
      if (isThreadRunning(threadId)) throw new Error("请等待当前回合完成。");
      await client.updateThreadSettings({
        threadId, ...turnModelParams(settings), collaborationMode: turnCollaboration(settings, "default", modelPending),
        serviceTier: settings.serviceTier === "default" ? null : settings.serviceTier,
      });
      if (threadId !== threadIdRef.current) throw new Error("当前会话已切换");
      onModelAccepted?.(threadId, settings);
    }
    return active;
  }, [modelError, ensureActiveThread, modelPending, isThreadRunning, settings, onModelAccepted]);

  const reportQueueError = useCallback((threadId: string, message: string) => {
    if (threadIdRef.current === threadId) setError(message);
    else onRuntimeLog("后台会话队列操作失败，请返回对应会话核对队列。");
  }, [onRuntimeLog, setError]);
  const {
    modify, unsupported, queuedTurns: queuedTurnsByThread, get: getQueued,
    clearThread: clearQueuedThread, clear: clearQueued, add: addQueued,
    remove: removeNativeQueued, start: startQueued, sync: syncQueue,
  } = useNativeQueue({ codexHome: props.codexHome, ensureConnected, ensureActiveThread, reportError: reportQueueError });

  const hasFollowUp = useCallback((id: string) =>
    isThreadRunning(id) || getQueued(id).some(item => !item.addFailure), [isThreadRunning, getQueued]);
  const hasPendingWork = useCallback((id: string) =>
    isThreadRunning(id) || hasActiveGoal(id) || getQueued(id).length > 0, [isThreadRunning, hasActiveGoal, getQueued]);
  const trackGoal = useCallback((id: string, active: boolean) => {
    if (active) {
      if (hasMainThread(id)) updateActiveGoal(id, true);
    } else if (updateActiveGoal(id, false) && threadIdRef.current !== id && openingRef.current !== id && !hasFollowUp(id)) {
      void unsubscribeIfIdle(id);
    }
  }, [hasFollowUp, hasMainThread, unsubscribeIfIdle, updateActiveGoal]);

  const { send, steer, interrupt } = useTurnExecution({
    titles: props.titles,
    completedTurnIdRef,
    onThreadCreated,
    clientRef: clientRef,
    threadIdRef,
    threadOperationRef,
    subscribedThreadIdsRef,
    ensureConnected: ensureConnected,
    ensureActiveThread,
    settings, modelError, modelPending, onModelAccepted,
    personalization,
    permissionMode: permissionMode,
    approvalReviewer: approvalReviewer,
    projectCwd, projectId, getProjectFolders,
    submitting: submitting,
    setSubmitting: setSubmitting,
    setError: setError,
    dispatch: dispatch,
    getRunningTurn: getRunningTurn,
    isThreadRunning: isThreadRunning,
    markThreadRunning: markThreadRunning,
    showActiveWith,
  });

  const queue = useCallback((
    text: string,
    mentions: FileMention[] = [],
    skills: ExtensionMention[] = [],
    collaborationMode: ModeKind = "default",
    images: ImageAttachment[] = [],
  ) => {
    const message = text.trim();
    const threadId = threadIdRef.current;
    if ((!message && mentions.length === 0 && images.length === 0)
      || !threadId || (threadOperationRef.current && !submitting) || (!submitting && !isThreadRunning(threadId))) return false;
    return addQueued(threadId, {
      text: message, mentions: [...mentions], skills: [...skills], images: [...images],
      collaborationMode,
    });
  }, [addQueued, isThreadRunning, submitting]);

  const { revertLastMessage, onThreadReverted, invalidate: invalidateRevert, reset: resetRevert } = useThreadRevert({
    threadIdRef, threadOperationRef, ensureActiveThread, ensureConnected, isThreadRunning,
    dispatch, setSubmitting, setError, refreshHistory,
  });

  const clearActiveThread = useCallback(() => {
    onNewTask?.();
    const previousThreadId = threadIdRef.current;
    invalidateRevert();
    threadIdRef.current = null;
    setSubmitting(false);
    setError("");
    dispatch({ type: "clear" });
    showArchivedHistory(false);
    void unsubscribeIfIdle(previousThreadId);
  }, [dispatch, invalidateRevert, onNewTask, setError, setSubmitting, showArchivedHistory, unsubscribeIfIdle]);

  const {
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
  } = useThreadActions({
    activeThreadRef, getProjectFolders,
    ensureActiveThread,
    onThreadDeleted,
    threadIdRef,
    threadOperationRef,
    subscribedThreadIdsRef,
    ensureConnected,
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
  });

  const openThread = useCallback(async (threadId: string, focus?: HistoryAnchor, options?: {
    allow?: (thread: Thread) => boolean;
    onReady?: () => void;
    markAsRead?: boolean;
  }) => {
    if (threadOperationRef.current) return false;
    const { allow, onReady, markAsRead } = options ?? {};
    let receipt = historyReadStates.get(threadId);
    const ready = () => {
      onReady?.();
      if (markAsRead && receipt?.firstUnread) void markRead(threadId, receipt, true);
      return true;
    };
    if (!allow && threadId === threadIdRef.current) {
      if (focus) dispatch({ type: "focusHistory", focus });
      return ready();
    }
    const token = Symbol();
    threadOperationRef.current = token;
    invalidateRevert();
    openingRef.current = threadId;
    setOpeningThreadId(threadId);
    setError("");
    const previousThreadId = threadIdRef.current;
    const subscriptions = subscribedThreadIdsRef.current;
    const isCurrent = () => subscriptions === subscribedThreadIdsRef.current;
    try {
      const client = await ensureConnected();
      // Switching away needn't wait for the old subscription to close. Switching
      // straight back to that same thread must not race its pending unsubscribe.
      const closing = detaching.current.get(threadId);
      if (closing) await closing;
      if (!isCurrent()) return false;
      const attached = subscriptions.has(threadId) || isThreadRunning(threadId);
      let local: Thread | undefined;
      let mode: Thread["historyMode"] | undefined;
      if (allow || !attached) {
        const { thread, readState } = await client.readThread({ threadId, includeTurns: false });
        if (!isCurrent()) return false;
        if (thread.id !== threadId || !isMainConversation(thread)) throw new Error("返回的会话与所选主对话不匹配，请刷新历史后重试。");
        if (allow && !allow(thread)) return false;
        if (readState && readState.revision !== receipt?.revision) {
          onReadStateChanged({ threadId, readState }, receipt ?? null);
          receipt = readState;
        }
        if (previousThreadId === threadId) return ready();
        mode = thread.historyMode;
        if (!attached && thread.status.type === "notLoaded") local = thread;
      } else {
        mode = activeHistory.find(row => row.id === threadId)?.historyMode;
      }
      // Reading a dormant thread must not launch an agent or its MCP servers.
      let saved = local && readSavedThreadSummary(threadId, onRuntimeLog, getProjectFolders?.(local.cwd, local.projectId));
      const { thread: openedThread, permissions, history } = local
        ? { ...await client.hydrateThreadHistory(local, undefined), permissions: undefined }
        : await resumeWithHistory(client, threadId, mode);
      if (!isCurrent()) return false;
      if ((!local && (openedThread.id !== threadId || !isMainConversation(openedThread))) || (allow && !allow(openedThread))) {
        // Never detach an already open conversation or a side chat owned by another controller.
        if (!local && isMainConversation(openedThread) && !subscriptions.has(openedThread.id)) {
          subscriptions.add(openedThread.id);
          await unsubscribeIfIdle(openedThread.id);
        }
        if (!allow) setError("返回的会话与所选主对话不匹配，请刷新历史后重试。");
        return false;
      }
      if (!local) subscriptions.add(openedThread.id);
      threadIdRef.current = openedThread.id;
      onThreadOpened(openedThread);
      const live = liveTurns.restore(openedThread, isThreadRunning(threadId));
      applyThreadRuntimeState(openedThread);
      if (activeTurn(openedThread) && !isThreadRunning(threadId)) setError("仅恢复了历史，任务状态待核对。请检查最近回复后再操作。");
      setSubmitting(false);
      // Resuming an already loaded thread doesn't replay its last usage notification.
      if (!saved && !openedThread.ephemeral && !live?.tokenUsage) {
        saved = readSavedThreadSummary(threadId, onRuntimeLog, getProjectFolders?.(openedThread.cwd, openedThread.projectId));
      }
      dispatch({ type: "loadThread", thread: openedThread, permissions, live, summaryRequest: saved && token,
        history: focus ? { older: history?.older ?? null, focus } : history });
      void saved?.then(summary => {
        if (summary && isCurrent()) dispatch({ type: "savedThreadSummary", request: token, summary });
      });
      syncQueue(openedThread.id);
      void unsubscribeIfIdle(previousThreadId);
      return isCurrent() && ready();
    } catch (readError) {
      if (isCurrent()) {
        setError(errorMessage(readError));
        await unsubscribeIfIdle(threadId);
      }
      return false;
    } finally {
      if (threadOperationRef.current === token) {
        threadOperationRef.current = null;
        openingRef.current = null;
        setOpeningThreadId(null);
      }
    }
  }, [
    activeHistory,
    historyReadStates, getProjectFolders,
    markRead,
    onThreadOpened,
    onReadStateChanged,
    applyThreadRuntimeState,
    detaching,
    onRuntimeLog,
    subscribedThreadIdsRef,
    dispatch,
    ensureConnected,
    setError,
    setSubmitting,
    invalidateRevert,
    syncQueue,
    isThreadRunning, liveTurns,
    unsubscribeIfIdle,
  ]);

  const startNewTask = useCallback(() => {
    if (threadOperationRef.current) return;
    clearActiveThread();
  }, [clearActiveThread]);

  const startReview = useThreadReview({
    threadIdRef,
    completedTurnIdRef,
    threadOperationRef,
    ensureActiveThread: ensureModelThread,
    dispatch,
    markThreadRunning,
    setError,
  });

  const onTurnStarted = useCallback((notification: TurnStartedNotification) => {
    if (!liveTurns.start(notification.threadId, notification.turn)) return;
    if (notification.threadId === threadIdRef.current) invalidateRevert();
    markThreadRunning(notification.threadId, notification.turn.id, "unknown");
    if (notification.threadId === threadIdRef.current) {
      setSubmitting(false);
      dispatch({
        type: "turnStarted",
        turn: notification.turn,
        startedAt: Date.now() / 1_000,
      });
    }
  }, [dispatch, invalidateRevert, liveTurns, markThreadRunning, setSubmitting]);

  const onTurnCompleted = useCallback((notification: TurnCompletedNotification) => {
    liveTurns.finish(notification.threadId, notification.turn);
    const running = getRunningTurn(notification.threadId);
    if (!running?.turnId || running.turnId === notification.turn.id) markThreadStopped(notification.threadId);
    if (notification.threadId === threadIdRef.current) {
      completedTurnIdRef.current = notification.turn.id;
      setSubmitting(false);
      dispatch({
        type: "turnCompleted",
        notification,
        completedAt: Date.now() / 1_000,
      });
      const completedError = notification.turn.error?.message;
      if (completedError) {
        setError((current) => current === completedError ? "" : current);
      }
    } else if (openingRef.current !== notification.threadId && (notification.turn.status !== "completed" || !getQueued(notification.threadId).some(item => !item.addFailure))) {
      void unsubscribeIfIdle(notification.threadId);
    }
    void refreshHistory();
  }, [dispatch, getRunningTurn, liveTurns, markThreadStopped, setError, setSubmitting, getQueued, refreshHistory, unsubscribeIfIdle]);

  const onThreadQueueChanged = useCallback((notification: ThreadQueueChangedNotification) => {
    syncQueue(notification.threadId);
  }, [syncQueue]);

  const onThreadName = useCallback((notification: ThreadNameUpdatedNotification) => {
    renameInHistory(notification.threadId, notification.threadName ?? null);
    dispatch({
      type: "renameThread",
      threadId: notification.threadId,
      name: notification.threadName ?? null,
    });
  }, [dispatch, renameInHistory]);

  const onThreadStarted = useCallback((notification: ThreadStartedNotification) => {
    // Side chats and plugin turns release their own subscriptions.
    const main = isMainConversation(notification.thread);
    if (main) subscribedThreadIdsRef.current.add(notification.thread.id);
    applyThreadRuntimeState(notification.thread);
    if (main) upsertHistory(notification.thread);
  }, [applyThreadRuntimeState, subscribedThreadIdsRef, upsertHistory]);

  const onThreadStatus = useCallback((notification: ThreadStatusChangedNotification) => {
    markThreadStatus(notification.threadId, notification.status);
    updateHistoryStatus(notification.threadId, notification.status);
    dispatch({
      type: "threadStatusChanged",
      threadId: notification.threadId,
      status: notification.status,
    });
  }, [dispatch, markThreadStatus, updateHistoryStatus]);

  const removeThread = useCallback((threadId: string) => {
    liveTurns.forget(threadId);
    subscribedThreadIdsRef.current.delete(threadId);
    updateActiveGoal(threadId, false);
    markThreadStopped(threadId);
    clearQueuedThread(threadId);
    removeFromHistory(threadId);
    if (threadId === threadIdRef.current) startNewTask();
  }, [liveTurns, markThreadStopped, clearQueuedThread, removeFromHistory, startNewTask, subscribedThreadIdsRef, updateActiveGoal]);

  const onThreadUnarchived = useCallback((threadId: string) => {
    if (historyArchived) removeFromHistory(threadId);
  }, [historyArchived, removeFromHistory]);

  const onThreadClosed = useCallback((threadId: string) => {
    liveTurns.close(threadId);
    subscribedThreadIdsRef.current.delete(threadId);
    updateActiveGoal(threadId, false);
    markThreadStopped(threadId);
    clearQueuedThread(threadId, true);
    const status = { type: "notLoaded" } as const;
    updateHistoryStatus(threadId, status);
    dispatch({ type: "threadStatusChanged", threadId, status });
  }, [liveTurns, dispatch, markThreadStopped, clearQueuedThread, subscribedThreadIdsRef, updateHistoryStatus, updateActiveGoal]);

  const reset = useCallback(() => {
    liveTurns.reset();
    if (activeGoals.current.size) {
      activeGoals.current = new Set();
      setActiveGoalIds(activeGoals.current);
    }
    completedTurnIdRef.current = null;
    clearReceipts();
    invalidateActions();
    threadIdRef.current = null;
    resetSubscriptions();
    openingRef.current = null;
    setOpeningThreadId(null);
    resetRevert();
    threadOperationRef.current = null;
    clearQueued(true);
    setSubmitting(false);
    dispatch({ type: "clear" });
  }, [clearQueued, clearReceipts, liveTurns, dispatch, invalidateActions, resetRevert, resetSubscriptions, setSubmitting]);

  const removeQueued = useCallback(async (queuedTurnId: string) => {
    const threadId = threadIdRef.current;
    if (!threadId || threadOperationRef.current) throw new Error("会话正在处理其他操作，请稍后重试。");
    const token = Symbol();
    threadOperationRef.current = token;
    setSubmitting(true);
    try { await removeNativeQueued(threadId, queuedTurnId); }
    finally {
      if (threadOperationRef.current === token) {
        threadOperationRef.current = null;
        setSubmitting(false);
      }
    }
  }, [removeNativeQueued, setSubmitting]);

  const resumeQueued = useCallback(async () => {
    const threadId = threadIdRef.current;
    if (!threadId || threadOperationRef.current || submitting || isThreadRunning(threadId)) return false;
    if (originalUnavailable) {
      setError("原渠道不可用，请取回排队消息后重新选择模型发送。");
      return false;
    }
    return startQueued(threadId);
  }, [isThreadRunning, originalUnavailable, setError, startQueued, submitting]);

  return {
    liveTurns,
    hasMainThread, hasFollowUp, hasActiveGoal, activeGoalIds, trackGoal,
    currentThreadId,
    revertLastMessage,
    onThreadReverted,
    ensureActiveThread,
    history,
    activeHistory,
    historyArchived,
    historyLoading,
    historyError,
    historyHasMore,
    historyReadStates,
    historySearch: threadHistory.search,
    resetHistory: threadHistory.resetHistory,
    markThreadRead: markRead,
    onReadStateChanged,
    onSectionChanged: threadHistory.onSectionChanged,
    onThreadProjectUpdated: threadHistory.onThreadProjectUpdated,
    openingThreadId,
    threadActionId,
    refreshHistory,
    showArchivedHistory,
    loadMoreHistory,
    send,
    queue,
    queuedTurnsByThread,
    hasQueuedTurns: queuedTurnsByThread.size > 0,
    queuedTurns: threadIdRef.current ? queuedTurnsByThread.get(threadIdRef.current) ?? [] : [],
    removeQueued,
    modifyQueue: modify, queueUnsupported: unsupported,
    resumeQueued,
    steer,
    interrupt,
    changePermissions,
    ensureModelThread,
    openThread,
    startNewTask,
    renameThread,
    toggleThreadPin,
    archiveThread,
    prepareProjectArchive,
    unarchiveThread,
    deleteThread,
    forkThread,
    startReview,
    onTurnStarted,
    onTurnCompleted,
    onThreadName,
    onThreadStarted,
    onThreadStatus,
    removeThread,
    onThreadUnarchived,
    onThreadClosed,
    onThreadQueueChanged,
    reset,
  };
}
