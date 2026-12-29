import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { WindowsSandboxReadiness } from "../../generated/app-server/v2/WindowsSandboxReadiness";
import type { WindowsSandboxSetupMode } from "../../generated/app-server/v2/WindowsSandboxSetupMode";
import type { ThreadProjectUpdatedNotification } from "../../generated/app-server/v2/ThreadProjectUpdatedNotification";
import { errorMessage } from "../../shared/errors";
import type { PluginAgent } from "@xizhou/plugin-api";
import { hasPluginTask, ownsPluginThread, runPluginAgent } from "./pluginAgent";
import type { ServerInteractionStore } from "../interactions/serverInteractionStore";
import { declineResult, ServerInteractionStore as InteractionStore } from "../interactions/serverInteractionStore";
import type { ModelDirectory } from "../models/modelDirectory";
import { useConversationModel } from "./useConversationModel";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import { permissionParams, type ApprovalReviewerMode, type PermissionMode } from "../approvals/permissionModes";
import { inheritPermissions, type SidePermissions } from "./sideChatPermissions";
import { AppServerClient } from "./appServerClient";
import { TaskReminders } from "./taskReminders";
import { FirstTurnTitles } from "./firstTurnTitles";
import { changeStorage, type StorageChange } from "./changeStorage";
import { RuntimeLogStore } from "./runtimeLogStore";
import { RuntimeNoticeStore } from "./runtimeNoticeStore";
import { sandboxSetupFailure, windowsSandboxSetupMessage, type SandboxSetup } from "./windowsSandbox";
import { useHistoryWindow } from "./useHistoryWindow";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";
import { subscribeToSessionEvents } from "./sessionSubscriptions";
import { useAgentCommands } from "./useAgentCommands";
import { useExtensions } from "../extensions/useExtensions";
import { canSteerRunningTurn, runningTurnLabel, useRunningTurns } from "./useRunningTurns";
import { useThreadController } from "./useThreadController";
import type { ProjectFolders } from "./projectWorkspace";
import { useWorkspaceFiles } from "./useWorkspaceFiles";
import { useSideChat } from "./useSideChat";
import { useExecutionActivity } from "../../plugins/workspaceActivity";

export interface RetryingError {
  threadId: string;
  message: string;
}

export type RetryingErrorChange =
  | { type: "retrying"; threadId: string; message: string }
  | { type: "settled"; threadId: string }
  | { type: "clear" };

export function updateRetryingError(
  current: RetryingError | null,
  change: RetryingErrorChange,
): RetryingError | null {
  if (change.type === "clear") return null;
  if (change.type === "settled") return current?.threadId === change.threadId ? null : current;
  return { threadId: change.threadId, message: change.message };
}

export function visibleRetryingMessage(
  retryingError: RetryingError | null,
  activeThreadId: string | null,
) {
  return retryingError?.threadId === activeThreadId ? retryingError.message : "";
}

/** Core already recovered by using default model capabilities. */
export function isModelMetadataFallbackWarning(message: string) {
  return /^Model metadata for ([`'"])[^`'"\r\n]+\1 not found\. Defaulting to fallback metadata(?:[;:] this can degrade performance and cause issues)?\.?$/i.test(message.trim());
}

export function isOmittedServiceTierWarning(message: string, modelId: string) {
  const match = message.match(/^Configured service tier [`'"](?:priority|flex)[`'"] is not advertised as supported for model [`'"]([^`'"]+)[`'"] and will be omitted from requests\.?$/i);
  return Boolean(match && match[1].trim().toLowerCase() === modelId.trim().toLowerCase());
}

/** Core announces explicitly enabled development flags on every connection. */
export function isExpectedDevelopmentFeatureWarning(message: string) {
  return /^Under-development features enabled:\s*background_paginated_rollout_migration\.?/i.test(message.trim());
}

function clearSandboxNotices(store: RuntimeNoticeStore) {
  store.dismissWhere((notice) => notice.destination === "runtime" && notice.title.startsWith("Windows Sandbox"));
}

function useStableStore<T>(create: () => T) {
  const storeRef = useRef<T | null>(null);
  storeRef.current ??= create();
  return storeRef.current;
}

export function useAgentSession(
  initialModel: ModelSettings,
  permissionMode: PermissionMode,
  approvalReviewer: ApprovalReviewerMode,
  projectCwd: string | null,
  personalization?: PersonalizationSettings,
  settingsReady = true,
  onCreated?: (threadId: string) => void,
  directory?: ModelDirectory,
  getProjectFolders?: ProjectFolders,
) {
  const clientRef = useRef<AppServerClient | null>(null);
  clientRef.current ??= new AppServerClient();
  const [sessionState, dispatch] = useReducer(agentSessionReducer, initialAgentSessionState);
  const selection = useConversationModel(initialModel, directory, sessionState, dispatch);
  const { settings, missing: modelError, accepted: acceptModel } = selection;
  const historyWindow = useHistoryWindow(clientRef.current, sessionState);
  const goalRevision = useRef(0);
  const [codexHome, setCodexHome] = useState("");
  const [skillsRevision, skillsChanged] = useReducer((value: number) => value + 1, 0);
  const [mcpRevision, mcpChanged] = useReducer((value: number) => value + 1, 0);
  const extensionsChanged = useCallback(() => {
    skillsChanged();
    mcpChanged();
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [retryingError, dispatchRetryingError] = useReducer(updateRetryingError, null);
  const [windowsSandboxReadiness, setWindowsSandboxReadiness] = useState<WindowsSandboxReadiness | null>(null);
  const [sandboxSetup, setSandboxSetup] = useState<SandboxSetup>({ pending: false, error: "" });
  const sandboxAttempt = useRef<symbol | null>(null);
  const currentModelIdRef = useRef(settings.modelId);
  currentModelIdRef.current = settings.modelId;
  const runtimeLogStore = useStableStore(() => new RuntimeLogStore());
  const titles = useStableStore(() => new FirstTurnTitles(runtimeLogStore.enqueue));
  const runtimeNoticeStore = useStableStore(() => new RuntimeNoticeStore());
  const interactionStore: ServerInteractionStore = useStableStore(() => new InteractionStore());
  const sandboxCheck = useRef<symbol | null>(null);
  const changingHome = useRef(false);
  const restartThreadRef = useRef<string | null>(null);
  const {
    runningTurns,
    hasRunningTurns,
    markThreadRunning,
    markThreadStopped,
    markThreadStatus,
    clearRunningTurns,
    getRunningTurn,
    isThreadRunning,
  } = useRunningTurns();

  const readSandboxReadiness = useCallback(async (client: AppServerClient) => {
    if (sandboxCheck.current) return;
    const check = Symbol();
    sandboxCheck.current = check;
    try {
      const response = await client.readWindowsSandboxReadiness();
      if (sandboxCheck.current !== check) return;
      setWindowsSandboxReadiness(response.status);
      if (!sandboxAttempt.current) setSandboxSetup({ pending: false, error: "" });
      clearSandboxNotices(runtimeNoticeStore);
      if (response.status !== "ready") {
        runtimeNoticeStore.push({
          kind: "security",
          destination: "runtime",
          title: "Windows Sandbox 尚未就绪",
          message: windowsSandboxSetupMessage(response.status),
        });
      }
    } catch (reason) {
      if (sandboxCheck.current !== check) return;
      sandboxCheck.current = null;
      if (!sandboxAttempt.current) setSandboxSetup({ pending: false, error: "无法确认沙箱状态，请重新连接运行环境。", detail: errorMessage(reason) });
    }
  }, [runtimeNoticeStore]);

  const ensureConnected = useCallback(async () => {
    const client = clientRef.current;
    if (!client) throw new Error("app-server 客户端尚未初始化");
    if (client.connectionStatus !== "ready") await client.start();
    setCodexHome(client.serverInfo?.codexHome ?? "");
    void readSandboxReadiness(client);
    return client;
  }, [readSandboxReadiness]);

  const sideChat = useSideChat({
    clientRef, codexHome, skillsRevision, mcpRevision,
    ensureConnected,
    mainThread: sessionState.thread, getPermissions: sidePermissions,
    mainModelId: selection.persisted,
    mainTurns: sessionState.turns,
    olderCursor: sessionState.history?.older,
    projectCwd, getProjectFolders,
    settings, directory,
    personalization,
    markThreadRunning,
    markThreadStopped,
  });
  const { discardDraft } = selection;
  const discardSideChat = sideChat.discardDraft;
  const resetDraft = useCallback(() => {
    discardDraft();
    discardSideChat();
  }, [discardDraft, discardSideChat]);
  const closeSideChatForParent = sideChat.closeForParent;
  const closeDeletedSideChat = useCallback((id: string) => { void closeSideChatForParent(id); }, [closeSideChatForParent]);
  const threads = useThreadController({
    titles,
    onRuntimeLog: runtimeLogStore.enqueue,
    codexHome,
    onThreadCreated: id => { sideChat.adoptDraft(id); onCreated?.(id); },
    onThreadDeleted: closeDeletedSideChat,
    onNewTask: resetDraft,
    clientRef,
    ensureConnected,
    settings, modelError, modelPending: selection.pending, originalUnavailable: selection.originalUnavailable, onModelAccepted: acceptModel,
    personalization,
    permissionMode,
    approvalReviewer,
    projectCwd, getProjectFolders, activeThread: sessionState.thread,
    settingsReady,
    dispatch,
    submitting,
    setSubmitting,
    setError,
    markThreadRunning,
    markThreadStopped,
    markThreadStatus,
    getRunningTurn,
    isThreadRunning,
  });
  // A dormant thread only has a display hint. Share the normal on-demand
  // resume with the main composer instead of using the new-chat default.
  async function sidePermissions(): Promise<SidePermissions> {
    if (!sessionState.thread) return permissionParams(permissionMode, approvalReviewer);
    if (sessionState.threadSettings) return inheritPermissions(sessionState.threadSettings);
    if (threads.currentThreadId() !== sessionState.thread.id) throw new Error("当前会话已切换");
    const { permissions } = await threads.ensureActiveThread();
    if (!permissions) throw new Error("未获取到主对话权限，请重新打开主对话。");
    return inheritPermissions(permissions);
  }

  const { hasMainThread, hasFollowUp, hasActiveGoal, trackGoal } = threads;
  const reminders = useStableStore(() => new TaskReminders(hasFollowUp, hasActiveGoal));
  const updateGoal = useCallback((id: string, active: boolean) => {
    trackGoal(id, active);
    if (!active) reminders.goalSettled(id);
  }, [reminders, trackGoal]);
  useEffect(() => {
    reminders.configure(personalization?.taskNotifications !== false);
  }, [personalization?.taskNotifications, reminders]);
  useEffect(() => {
    const goal = sessionState.threadGoal;
    if (goal) updateGoal(goal.threadId, goal.status === "active");
  }, [updateGoal, sessionState.threadGoal]);
  const sideChatSubscriptionHandlers = sideChat.subscriptionHandlers;
  const resetSideChat = sideChat.reset;
  const {
    currentThreadId,
    liveTurns,
    ensureActiveThread,
    onTurnStarted,
    onTurnCompleted,
    onThreadName,
    onReadStateChanged,
    onSectionChanged,
    onThreadStarted,
    onThreadStatus,
    removeThread,
    onThreadUnarchived,
    onThreadClosed,
    onThreadQueueChanged,
    onThreadReverted,
    refreshHistory,
    openThread,
    reset: resetThreads,
  } = threads;

  useEffect(() => {
    const client = clientRef.current;
    if (!client) return;
    return subscribeToSessionEvents(client, {
      currentThreadId,
      onSkillsChanged: skillsChanged,
      observeTurn: (id, action) => {
        liveTurns.observe(id, action);
        if (action.type !== "itemCompleted" || !hasMainThread(id)) return;
        const { item, turnId } = action.notification;
        if (item.type === "agentMessage" && item.questions?.length) {
          liveTurns.mark(id, "question");
          reminders.question(id, turnId, item.id);
        }
      },
      sideChat: sideChatSubscriptionHandlers,
      dispatch,
      onTurnStarted: (notification) => {
        reminders.started(notification.threadId);
        titles.started(notification.threadId, notification.turn.id);
        if (!ownsPluginThread(client, notification.threadId) && !sideChatSubscriptionHandlers.ownsThread(notification.threadId)) onTurnStarted(notification);
      },
      onTurnCompleted: (notification) => {
        if (hasMainThread(notification.threadId)) reminders.completed(notification.threadId, notification.turn);
        void titles.complete(client, notification);
        runtimeNoticeStore.dismissWhere((notice) => notice.category === "modelBuffering"
          && notice.threadId === notification.threadId && notice.turnId === notification.turn.id);
        // Ephemeral turns have no history row to refresh.
        if (ownsPluginThread(client, notification.threadId)) markThreadStopped(notification.threadId);
        else if (!sideChatSubscriptionHandlers.ownsThread(notification.threadId)) onTurnCompleted(notification);
        dispatchRetryingError({ type: "settled", threadId: notification.threadId });
      },
      onError: (notification) => {
        if (notification.threadId === currentThreadId()) {
          if (notification.willRetry) {
            dispatchRetryingError({
              type: "retrying",
              threadId: notification.threadId,
              message: notification.error.message,
            });
          } else {
            setError(notification.error.message);
          }
        }
        if (!notification.willRetry) {
          if (hasMainThread(notification.threadId)) {
            liveTurns.mark(notification.threadId, "failed");
            reminders.finish(notification.threadId, notification.turnId, "failed");
          }
          titles.cancel(notification.threadId);
          runtimeNoticeStore.dismissWhere((notice) => notice.category === "modelBuffering"
            && notice.threadId === notification.threadId && notice.turnId === notification.turnId);
          dispatchRetryingError({ type: "settled", threadId: notification.threadId });
          markThreadStopped(notification.threadId);
          if (notification.threadId === currentThreadId()) setSubmitting(false);
        }
      },
      onThreadName: (notification) => {
        titles.cancel(notification.threadId);
        onThreadName(notification);
      },
      onReadStateChanged,
      onSectionChanged,
      onThreadSettings: notification => {
        const action = { type: "threadSettingsUpdated", notification } as const;
        if (notification.threadId === currentThreadId()) dispatch(action);
        else sideChatSubscriptionHandlers.dispatch(notification.threadId, action);
      },
      onThreadGoalUpdated: (notification) => {
        updateGoal(notification.threadId, notification.goal.status === "active");
        if (notification.threadId === currentThreadId()) goalRevision.current++;
        dispatch({ type: "threadGoalUpdated", notification });
      },
      onThreadGoalCleared: (notification) => {
        updateGoal(notification.threadId, false);
        if (notification.threadId === currentThreadId()) goalRevision.current++;
        dispatch({ type: "threadGoalCleared", threadId: notification.threadId });
      },
      onThreadStarted,
      onThreadStatus,
      onThreadArchived: (notification) => {
        titles.cancel(notification.threadId);
        reminders.forget(notification.threadId);
        removeThread(notification.threadId);
      },
      onThreadDeleted: (notification) => {
        titles.cancel(notification.threadId);
        closeDeletedSideChat(notification.threadId);
        reminders.forget(notification.threadId);
        removeThread(notification.threadId);
      },
      onThreadUnarchived: (notification) => onThreadUnarchived(notification.threadId),
      onThreadClosed: (notification) => {
        titles.closed(notification.threadId);
        for (const request of interactionStore.getSnapshot()) {
          if (request.params.threadId === notification.threadId) interactionStore.dismiss(request.requestId);
        }
        runtimeNoticeStore.dismissWhere((notice) => notice.category === "modelBuffering" && notice.threadId === notification.threadId);
        onThreadClosed(notification.threadId);
      },
      onThreadProjectUpdated: (notification: ThreadProjectUpdatedNotification) => {
        if (notification.threadId !== currentThreadId()) {
          void refreshHistory();
          return;
        }
        const client = clientRef.current;
        if (!client) return;
        void client.readThread({ threadId: notification.threadId, includeTurns: false })
          .then(({ thread }) => dispatch({ type: "updateThread", thread }))
          .catch((readError) => setError(`项目目录同步失败：${errorMessage(readError)}`));
      },
      onThreadReverted: (notification) => {
        titles.cancel(notification.threadId);
        liveTurns.forget(notification.threadId);
        onThreadReverted(notification);
      },
      onThreadQueueChanged,
      onServerRequestResolved: (notification) => interactionStore.dismiss(notification.requestId),
      onWarning: (notification) => {
        if (isModelMetadataFallbackWarning(notification.message)
          || isOmittedServiceTierWarning(notification.message, currentModelIdRef.current)
          || isExpectedDevelopmentFeatureWarning(notification.message)) return;
        runtimeNoticeStore.push({
          kind: "warning",
          destination: "diagnostics",
          title: "app-server 提示",
          message: notification.message,
        });
      },
      onGuardianWarning: (notification) => runtimeNoticeStore.push({
        kind: "security",
        destination: "diagnostics",
        title: "Guardian 安全提示",
        message: notification.message,
      }),
      onConfigWarning: (notification) => runtimeNoticeStore.push({
        kind: "warning",
        destination: "diagnostics",
        title: notification.summary,
        message: notification.details ?? "配置没有完全生效，请检查对应文件。",
        path: notification.path,
      }),
      onDeprecation: (notification) => runtimeNoticeStore.push({
        kind: "deprecation",
        destination: "diagnostics",
        title: notification.summary,
        message: notification.details ?? "当前能力将在未来版本中移除。",
      }),
      onWorldWritableWarning: (notification) => runtimeNoticeStore.push({
        kind: "security",
        destination: "diagnostics",
        title: "检测到世界可写目录",
        message: notification.failedScan
          ? "app-server 未能完成目录安全扫描。"
          : `${notification.samplePaths.join("、")}${notification.extraCount > 0 ? `，另有 ${notification.extraCount} 项` : ""}`,
      }),
      onSandboxSetupCompleted: (notification) => {
        sandboxAttempt.current = null;
        sandboxCheck.current = Symbol(); // A pending readiness reply predates this result.
        const setup = notification.success ? { pending: false, error: "" } : sandboxSetupFailure(notification.error);
        setSandboxSetup(setup);
        if (notification.success) setWindowsSandboxReadiness("ready");
        clearSandboxNotices(runtimeNoticeStore);
        runtimeNoticeStore.push({
          kind: notification.success ? "info" : "security",
          destination: "runtime",
          title: notification.success ? "Windows Sandbox 已就绪" : "Windows Sandbox 设置失败",
          message: notification.success ? "沙箱已可用。" : setup.error,
        });
      },
      onModelRerouted: (notification) => runtimeNoticeStore.push({
        threadId: notification.threadId,
        turnId: notification.turnId,
        kind: "warning",
        destination: "diagnostics",
        title: "模型已被重新路由",
        message: `${notification.fromModel} → ${notification.toModel}（${notification.reason}）`,
      }),
      onModelVerification: (notification) => runtimeNoticeStore.push({
        threadId: notification.threadId,
        turnId: notification.turnId,
        kind: "warning",
        destination: "diagnostics",
        title: "模型需要额外验证",
        message: `当前请求需要：${notification.verifications.join("、")}`,
      }),
      onModelSafetyBuffering: (notification) => {
        runtimeNoticeStore.dismissWhere((notice) => notice.category === "modelBuffering"
          && notice.threadId === notification.threadId && notice.turnId === notification.turnId);
        if (!notification.showBufferingUi) return;
        runtimeNoticeStore.push({
          category: "modelBuffering",
          threadId: notification.threadId,
          turnId: notification.turnId,
          kind: "warning",
          destination: "diagnostics",
          title: "模型响应正在安全缓冲",
          message: notification.fasterModel
            ? `可改用 ${notification.fasterModel} 以更快响应。`
            : "app-server 正在等待安全检查完成。",
        });
      },
      onMcpOauthLoginCompleted: (notification) => {
        mcpChanged();
        runtimeNoticeStore.push({
          kind: notification.success ? "info" : "warning",
          destination: "diagnostics",
          title: notification.success ? `MCP ${notification.name} 登录成功` : `MCP ${notification.name} 登录失败`,
          message: notification.error ?? (notification.success ? "app-server 已完成 OAuth 登录。" : "请重新发起 OAuth 登录。"),
        });
      },
      onMcpServerStatusUpdated: runtimeNoticeStore.updateMcpStartup,
      onStopped: () => {
        if (!changingHome.current && currentThreadId() && !restartThreadRef.current) {
          restartThreadRef.current = currentThreadId();
          setError("连接已断开，任务与发送结果待核对。重新连接后请确认进度，不会自动重发。");
        }
        titles.clear();
        reminders.clear();
        runtimeNoticeStore.dismissWhere((notice) => Boolean(notice.threadId) || notice.category === "mcpStartup");
        dispatchRetryingError({ type: "clear" });
        setCodexHome("");
        sandboxAttempt.current = null;
        setSandboxSetup(previous => ({ pending: false, error: previous.pending ? "运行环境已停止，配置结果未确认。" : "" }));
        setWindowsSandboxReadiness(null);
        sandboxCheck.current = null;
        clearSandboxNotices(runtimeNoticeStore);
        clearRunningTurns();
        interactionStore.clear();
        resetThreads();
        resetSideChat();
      },
      onRuntimeLog: runtimeLogStore.enqueue,
      onProtocolError: (protocolError) => setError(protocolError.message),
      requestInteraction: (id, payload) => {
        if (ownsPluginThread(client, payload.params.threadId)) return Promise.resolve(declineResult(payload));
        if (hasMainThread(payload.params.threadId)) reminders.request(id, payload);
        return interactionStore.request(id, payload);
      },
    });
  }, [
    clearRunningTurns,
    closeDeletedSideChat,
    hasMainThread, reminders, updateGoal,
    liveTurns,
    currentThreadId,
    interactionStore,
    markThreadStopped,
    onThreadClosed,
    onThreadQueueChanged,
    onThreadReverted,
    onThreadName,
    onReadStateChanged,
    onSectionChanged,
    onThreadStarted,
    onThreadStatus,
    onThreadUnarchived,
    onTurnCompleted,
    onTurnStarted,
    removeThread,
    resetThreads,
    refreshHistory,
    runtimeLogStore,
    runtimeNoticeStore,
    resetSideChat,
    sideChatSubscriptionHandlers,
    titles,
  ]);

  useEffect(() => () => {
    titles.clear();
    runtimeLogStore.dispose();
    runtimeNoticeStore.dispose();
    interactionStore.dispose();
    reminders.clear();
  }, [reminders, interactionStore, runtimeLogStore, runtimeNoticeStore, titles]);

  const activeProjectCwd = sessionState.thread?.cwd
    ? String(sessionState.thread.cwd)
    : projectCwd;
  const { searchFiles, readWorkspaceDirectory, readWorkspaceFile, pathExists, watchWorkspacePath } = useWorkspaceFiles(
    ensureConnected,
    activeProjectCwd, getProjectFolders,
  );
  const agentCommands = useAgentCommands(
    ensureConnected,
    ensureActiveThread,
    currentThreadId,
    activeProjectCwd,
    markThreadRunning,
    markThreadStopped,
    threads.ensureModelThread,
  );
  const extensions = useExtensions(ensureConnected, activeProjectCwd);
  const {
    getThreadGoal: readThreadGoal,
    setThreadGoal: writeThreadGoal,
    clearThreadGoal: removeThreadGoal,
  } = agentCommands;
  const getThreadGoal = useCallback(async () => {
    const threadId = currentThreadId();
    const revision = ++goalRevision.current;
    const goal = await readThreadGoal();
    if (threadId && revision === goalRevision.current) {
      updateGoal(threadId, goal?.status === "active");
      dispatch(goal
        ? { type: "threadGoalUpdated", notification: { threadId, goal } }
        : { type: "threadGoalCleared", threadId });
    }
    return goal;
  }, [currentThreadId, readThreadGoal, updateGoal]);
  const setThreadGoal = useCallback(async (change: Parameters<typeof writeThreadGoal>[0]) => {
    goalRevision.current++;
    if (change.status === "active" && modelError) throw new Error(modelError);
    const goal = await writeThreadGoal(change, settings);
    if (change.status === "active") acceptModel(goal.threadId, settings);
    dispatch({ type: "threadGoalUpdated", notification: { threadId: goal.threadId, goal } });
    return goal;
  }, [writeThreadGoal, modelError, acceptModel, settings]);
  const clearThreadGoal = useCallback(async () => {
    const threadId = currentThreadId();
    goalRevision.current++;
    const cleared = await removeThreadGoal();
    if (cleared && threadId) { updateGoal(threadId, false); dispatch({ type: "threadGoalCleared", threadId }); }
    return cleared;
  }, [currentThreadId, removeThreadGoal, updateGoal]);

  const setupWindowsSandbox = useCallback(async (mode: WindowsSandboxSetupMode) => {
    if (sandboxAttempt.current || windowsSandboxReadiness === "ready") return false;
    const attempt = Symbol();
    sandboxAttempt.current = attempt;
    setSandboxSetup({ pending: true, error: "" });
    try {
      const client = await ensureConnected();
      if (sandboxAttempt.current !== attempt) return false;
      const { started } = await client.startWindowsSandboxSetup({ mode, cwd: activeProjectCwd });
      if (!started) throw new Error("运行环境未启动沙箱配置，请重试。");
      return true;
    } catch (setupError) {
      if (sandboxAttempt.current === attempt) {
        sandboxAttempt.current = null;
        setSandboxSetup(sandboxSetupFailure(errorMessage(setupError)));
      }
      return false;
    }
  }, [activeProjectCwd, ensureConnected, windowsSandboxReadiness]);

  const reconnect = useCallback(async () => {
    const client = clientRef.current;
    if (!client) throw new Error("app-server 客户端尚未初始化");
    await client.start("switch");
    if (await refreshHistory() === false) throw new Error("重启后历史列表读取失败");
  }, [refreshHistory]);

  const restart = useCallback(async (connect = true) => {
    const threadIdToRestore = currentThreadId() ?? restartThreadRef.current;
    restartThreadRef.current = threadIdToRestore;
    dispatchRetryingError({ type: "clear" });
    setSubmitting(false);
    clearRunningTurns();
    interactionStore.clear();
    sandboxCheck.current = null;
    sandboxAttempt.current = null;
    setSandboxSetup({ pending: false, error: "" });
    setWindowsSandboxReadiness(null);
    try {
      await clientRef.current?.stop();
      if (!connect) return true;
      await reconnect();
      if (threadIdToRestore && await openThread(threadIdToRestore) === false) throw new Error("重启后恢复 Session 失败");
      restartThreadRef.current = null;
      return true;
    } catch (restartError) {
      setError(errorMessage(restartError));
      return false;
    }
  }, [clearRunningTurns, currentThreadId, interactionStore, openThread, reconnect]);

  const currentRunningTurn = sessionState.thread
    ? runningTurns.get(sessionState.thread.id)
    : undefined;
  useExecutionActivity(currentRunningTurn?.turnId ?? null, !currentRunningTurn ? "idle"
    : currentRunningTurn.activeFlags.includes("waitingOnApproval") ? "waitingOnApproval"
    : currentRunningTurn.activeFlags.includes("waitingOnUserInput") ? "waitingOnUserInput" : "working");
  const running = submitting || Boolean(currentRunningTurn);
  const canSteer = canSteerRunningTurn(currentRunningTurn);
  const canInterrupt = Boolean(currentRunningTurn?.turnId);
  const activityLabel = submitting && !currentRunningTurn
    ? "正在提交"
    : runningTurnLabel(currentRunningTurn);
  const rename = threads.renameThread;
  const renameThread = useCallback((threadId: string, name: string) => {
    titles.cancel(threadId);
    return rename(threadId, name);
  }, [rename, titles]);

  return {
    conversation: settings,
    selectModel: selection.choose,
    modelProtocol: selection.protocol,
    modelNotice: !settingsReady ? "" : selection.notice || (selection.pending && running && !modelError
      ? "下次手动发送时生效" : ""),
    modelPending: selection.pending,
    askPluginAgent: async (request: Parameters<PluginAgent>[0], model: ModelSettings) => {
      const selected = directory ? directory.current(model) : model;
      if (!settingsReady || !selected?.modelId) throw Error("请重新选择可用模型。");
      return runPluginAgent(await ensureConnected(), selected, request);
    },
    acquireRuntimeChange: () => {
      if (hasRunningTurns() || submitting || sideChat.anySubmitting || hasPluginTask(clientRef.current!)) throw new Error("有任务正在执行或提交，请完成后再试");
      return clientRef.current!.pauseExecution();
    },
    codexHome,
    skillsRevision,
    skillsChanged,
    mcpRevision,
    mcpChanged,
    extensionsChanged,
    running,
    canSteer,
    canInterrupt,
    canRestore: !sessionState.thread && !!restartThreadRef.current,
    activityLabel,
    submitting,
    runningTurns,
    runningThreadCount: runningTurns.size,
    thread: sessionState.thread,
    turns: sessionState.turns,
    historyWindow,
    plansByTurnId: sessionState.plansByTurnId,
    activeItemTurnIds: sessionState.activeItemTurnIds,
    mcpProgressByItemId: sessionState.mcpProgressByItemId,
    tokenUsage: sessionState.tokenUsage,
    threadSettings: sessionState.threadSettings,
    savedPermission: sessionState.savedPermission,
    threadGoal: sessionState.threadGoal,
    processEventsByTurnId: sessionState.processEventsByTurnId,
    error,
    retryingMessage: visibleRetryingMessage(retryingError, sessionState.thread?.id ?? null),
    runtimeLogStore,
    runtimeNoticeStore,
    interactionStore, reminders,
    windowsSandboxReadiness,
    sandboxSetup,
    setupWindowsSandbox,
    searchFiles,
    readWorkspaceDirectory,
    readWorkspaceFile,
    pathExists,
    watchWorkspacePath,
    ...threads,
    renameThread,
    ...agentCommands,
    extensions,
    getThreadGoal,
    setThreadGoal,
    clearThreadGoal,
    restart,
    changeHome: async (change: StorageChange) => {
      if (hasRunningTurns() || submitting || sideChat.anySubmitting || sandboxAttempt.current) {
        throw new Error("请等待任务和沙箱配置完成");
      }
      const client = clientRef.current;
      if (!client || client.connectionStatus === "starting") throw new Error("执行核心正在初始化");
      changingHome.current = true;
      try {
        await changeStorage(client, change, reconnect, threads.resetHistory);
        restartThreadRef.current = null;
      } finally { changingHome.current = false; }
    },
    sideChat,
  };
}

export type AgentSession = ReturnType<typeof useAgentSession>;
