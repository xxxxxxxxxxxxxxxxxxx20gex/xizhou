import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type MutableRefObject } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { TurnStartedNotification } from "../../generated/app-server/v2/TurnStartedNotification";
import type { ErrorNotification } from "../../generated/app-server/v2/ErrorNotification";
import { defaultConversation } from "../models/channels";
import { threadModelParams, type ModelDirectory } from "../models/modelDirectory";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import { buildUserInput, turnCollaboration, turnModelParams, type FileMention, type ImageAttachment, type ExtensionMention } from "./sessionInput";
import type { RunningTurnKind } from "./useRunningTurns";
import type { AppServerClient } from "./appServerClient";
import { agentSessionReducer, initialAgentSessionState, type AgentSessionAction } from "./sessionState";
import { validateReviewTarget } from "./useThreadReview";
import type { ReviewTarget } from "../../generated/app-server/v2/ReviewTarget";
import { useSideChatCatalog } from "./useSideChatCatalog";
import { SideChatTabs, sideChatTitle, emptySideDraft, type SideDraft, type SideChatEntry } from "./sideChatTabs";
import { errorMessage } from "../../shared/errors";
import { projectPathKey } from "../../shared/projectPath";
import { buildHostInstructions } from "./hostInstructions";
import { confirmedPermissions, type SidePermissions } from "./sideChatPermissions";
import { lastForkableTurn, olderForkPoint, sideSelection, needsSideRebind, sideConversationContext } from "./sideChatContext";
import { workspaceChange, workspaceParams, type ProjectFolders } from "./projectWorkspace";
import { SIDE_CHAT_SOURCE } from "./threadSource";

interface Props {
  codexHome?: string;
  skillsRevision?: number;
  mcpRevision?: number;
  clientRef: MutableRefObject<AppServerClient | null>;
  ensureConnected: () => Promise<AppServerClient>;
  mainThread: Thread | null;
  getPermissions: () => Promise<SidePermissions>;
  mainModelId?: string | null;
  mainTurns: Turn[];
  olderCursor?: string | null;
  projectCwd?: string | null;
  projectId?: string | null;
  getProjectFolders?: ProjectFolders;
  settings: ModelSettings;
  directory?: ModelDirectory;
  personalization?: PersonalizationSettings;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  markThreadStopped: (threadId: string) => void;
}

async function releaseSideThread(client: AppServerClient | null, threadId: string, turnId?: string) {
  if (client?.connectionStatus !== "ready") return;
  if (turnId) {
    try { await client.interruptTurn({ threadId, turnId }); }
    catch { /* Completion or shutdown may race with interruption. */ }
  }
  try { await client.unsubscribeThread({ threadId }); }
  catch { /* Cleanup must not restart Runtime or affect the main conversation. */ }
}

const MAX_SIDE_CHATS = 10;

export function useSideChat({
  codexHome = "", skillsRevision = 0, mcpRevision = 0,
  clientRef, ensureConnected, getPermissions, mainThread, mainModelId, mainTurns, olderCursor, projectCwd, projectId, getProjectFolders, settings, directory, personalization,
  markThreadRunning, markThreadStopped,
}: Props) {
  const tabsRef = useRef<SideChatTabs | null>(null);
  if (!tabsRef.current) tabsRef.current = new SideChatTabs();
  const tabs = tabsRef.current;
  // A blank conversation may switch folders before Core assigns a thread ID.
  // Preserve the current group while its directory is being refreshed.
  const draftParent = useRef("");
  if (!mainThread && projectCwd) draftParent.current = "draft:" + JSON.stringify([projectId, projectPathKey(projectCwd)]);
  const parentId = mainThread?.id ?? draftParent.current;
  const visibleParentId = useRef(parentId);
  visibleParentId.current = parentId;
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const [openError, setOpenError] = useState<{ parentId: string; message: string } | null>(null);

  // Entry identity fences off replies from closed/reset chats, while switches
  // keep the same entry alive for background events and pending RPCs.
  const isRetained = useCallback((entry: SideChatEntry) => tabs.all.has(entry), [tabs]);
  const apply = useCallback((entry: SideChatEntry, action: AgentSessionAction) => {
    entry.state = agentSessionReducer(entry.state, action);
    if (entry.parentId === visibleParentId.current && (tabs.active(entry.parentId) === entry
      || action.type === "turnStarted" || action.type === "turnCompleted")) refresh();
  }, [tabs]);

  const release = useCallback(async (entry: SideChatEntry) => {
    const threadId = entry.state.thread?.id;
    if (!threadId) return;
    const turn = [...entry.state.turns].reverse().find((item) => item.status === "inProgress");
    markThreadStopped(threadId);
    await releaseSideThread(entry.client ?? clientRef.current, threadId, turn?.id);
  }, [clientRef, markThreadStopped]);

  const reset = useCallback(() => {
    const previous = [...tabs.all];
    tabs.clear();
    setOpenError(null);
    refresh();
    for (const entry of previous) void release(entry);
  }, [release, tabs]);

  const closeForParent = useCallback(async (id: string) => {
    const siblings = tabs.forParent(id);
    for (const tab of siblings) tabs.remove(tab);
    setOpenError(error => error?.parentId === id ? null : error);
    refresh();
    await Promise.all(siblings.map(release));
  }, [release, tabs]);

  const close = useCallback(async (id?: number) => {
    const entry = id === undefined ? tabs.active(parentId) : tabs.get(parentId, id);
    if (!entry) return;
    tabs.remove(entry);
    setOpenError(error => error?.parentId === parentId ? null : error);
    refresh();
    await release(entry);
  }, [parentId, release, tabs]);

  const selectTab = useCallback((id: number) => {
    tabs.select(parentId, id);
    setOpenError(error => error?.parentId === parentId ? null : error);
    refresh();
  }, [parentId, tabs]);
  const discardDraft = useCallback(() => {
    const id = draftParent.current;
    draftParent.current = "";
    if (tabs.active(id)) void closeForParent(id);
  }, [closeForParent, tabs]);
  const adoptDraft = useCallback((id: string) => {
    tabs.adoptDraft(parentId, id);
    setOpenError(null);
    refresh();
  }, [parentId, tabs]);

  // A newly created main thread adopts its draft before this effect runs.
  useEffect(() => {
    if (mainThread?.id) discardDraft();
  }, [discardDraft, mainThread?.id]);

  const latestCompleted = useMemo(() => mainThread && lastForkableTurn(mainTurns), [mainThread, mainTurns]);
  const parentModel = mainModelId ?? mainThread?.model ?? "";
  const parent = useMemo(() => mainThread && directory?.recorded(parentModel, mainThread.modelProvider),
    [directory, mainThread, parentModel]);
  const openChat = useCallback(async (mode: "open" | "add" | "refresh" | "rebind" = "open") => {
    const current = tabs.active(parentId);
    if (current && mode === "open") return Boolean(current.state.thread);
    if (mode === "add" && current && !current.state.thread) return false;
    const replace = mode === "refresh" || mode === "rebind";
    const existing = replace ? current : undefined;
    if (replace && (!existing?.state.thread || existing.running || existing.submitting)) return false;
    const cwd = mainThread?.cwd ?? projectCwd;
    if (!cwd) {
      setOpenError({ parentId, message: "项目路径尚未准备好，请稍后再试。" });
      return false;
    }
    if (!existing && tabs.all.size >= MAX_SIDE_CHATS) {
      setOpenError({ parentId, message: `最多保留 ${MAX_SIDE_CHATS} 个侧聊，请先关闭一个侧聊。` });
      return false;
    }
    const entry = existing ?? tabs.create(parentId);
    entry.submitting = true;
    entry.error = "";
    setOpenError(null);
    refresh();
    try {
      const client = await ensureConnected();
      let lastTurnId = mode === "rebind" ? null : latestCompleted;
      if (mode !== "rebind" && mainThread && !lastTurnId && olderCursor) {
        lastTurnId = await olderForkPoint(client, mainThread, olderCursor, () => isRetained(entry));
      }
      if (!isRetained(entry)) return false;
      const target = entry.modelOverride ?? settings;
      const protocol = lastTurnId ? parent?.protocol : undefined;
      const model = directory ? directory.current(target, protocol, lastTurnId ? mainThread?.modelProvider : undefined) : target;
      if (!model) throw new Error(lastTurnId ? "请选择与主对话协议相同的可用模型。" : "请先选择可用模型。");
      const access = await getPermissions();
      if (!isRetained(entry)) return false;
      const options = {
        ...access,
        ...threadModelParams(model), serviceTier: model.serviceTier, cwd,
        ...workspaceParams(cwd, getProjectFolders, mainThread && lastTurnId ? "existing" : "new"),
        developerInstructions: buildHostInstructions(personalization?.customInstructions),
        ephemeral: true, threadSource: SIDE_CHAT_SOURCE,
      } as const;
      const response = mainThread && lastTurnId
        ? await client.forkThread({ ...options, threadId: mainThread.id, lastTurnId, excludeTurns: true })
        : await client.startThread({ ...options, projectId: projectId ?? undefined });
      if (!isRetained(entry)) {
        await releaseSideThread(client, response.thread.id);
        return false;
      }
      if (!confirmedPermissions(access, response)) {
        await releaseSideThread(client, response.thread.id);
        throw new Error("侧聊权限与主对话不一致，请确认主对话权限后重试。");
      }
      // Keep the previous side chat usable on failure. Swap only after Core
      // has confirmed the replacement's permissions, retaining draft and model.
      if (existing) {
        void release(existing);
        entry.state = initialAgentSessionState;
        entry.lastPlan = false;
        entry.completedTurnId = null;
        entry.retryingMessage = null;
      }
      entry.client = client;
      entry.forkPoint = lastTurnId;
      // A legacy ID identifies the protocol but does not prove which site owns the history.
      entry.historyModel = lastTurnId
        ? parent?.original ?? (mainThread?.modelProvider.startsWith("xz-") ? model : { ...model, modelId: parentModel, route: undefined })
        : undefined;
      // Inherited parent turns are context, not messages in the side timeline.
      apply(entry, { type: "loadThread", thread: { ...response.thread, turns: [] } });
      return tabs.active(visibleParentId.current) === entry;
    } catch (error) {
      if (existing) {
        if (isRetained(entry)) entry.error = errorMessage(error);
      } else if (tabs.remove(entry, current)) {
        setOpenError({ parentId: entry.parentId, message: errorMessage(error) });
      }
      return false;
    } finally {
      if (isRetained(entry)) entry.submitting = false;
      refresh();
    }
  }, [apply, ensureConnected, getPermissions, isRetained, latestCompleted, parent, parentModel, mainThread, olderCursor, parentId, personalization?.customInstructions, projectCwd, projectId, getProjectFolders, release, settings, directory, tabs]);

  const setModelOverride = useCallback((model: ModelSettings | null) => {
    const entry = tabs.active(parentId);
    if (!entry?.state.thread) return;
    if (entry.historyModel && directory && !directory.current(model ?? settings, entry.historyModel.route?.protocol ?? directory.protocolFor(entry.historyModel.modelId), entry.state.thread.modelProvider)) return;
    entry.modelOverride = model;
    refresh();
  }, [directory, parentId, settings, tabs]);

  const send = useCallback(async (
    text: string, mentions: FileMention[] = [], skills: ExtensionMention[] = [], images: ImageAttachment[] = [], plan = false,
  ) => {
    const entry = tabs.active(parentId);
    let threadId = entry?.state.thread?.id;
    const message = text.trim();
    if (!entry || !threadId || (!message && mentions.length === 0 && images.length === 0) || entry.submitting || entry.running) return false;
    setOpenError(error => error?.parentId === parentId ? null : error);
    const clientId = crypto.randomUUID();
    const { model } = sideSelection(entry, settings, directory);
    if (!model) {
      entry.error = "请重新选择可用模型。";
      refresh();
      return false;
    }
    // A draft has no history to move. Replace only its empty thread
    // when the chosen provider changed before the first submission.
    if (needsSideRebind(entry, model)) {
      if (!await openChat("rebind") || !entry.state.thread) return false;
      threadId = entry.state.thread.id;
    }
    entry.submitting = true;
    entry.error = "";
    entry.retryingMessage = null;
    try {
      const input = buildUserInput(message, mentions, skills, images);
      const previousEffort = entry.state.turns.length ? entry.historyModel?.reasoningEffort : entry.state.thread?.reasoningEffort;
      const submittedAt = Date.now() / 1_000;
      apply(entry, { type: "optimisticTurnSubmitted", clientId, userInput: input, submittedAt });
      const client = await ensureConnected();
      const access = await getPermissions();
      if (!isRetained(entry)) return false;
      const response = await client.startTurn({
        ...access, additionalContext: entry.forkPoint ? sideConversationContext : undefined,
        threadId, input, clientUserMessageId: clientId, ...turnModelParams(model),
        ...workspaceParams(entry.state.thread?.cwd, getProjectFolders, "existing"),
      }, turnCollaboration(model, plan ? "plan" : "default", !!previousEffort, entry.lastPlan));
      if (!isRetained(entry)) {
        await releaseSideThread(client, threadId, response.turn.id);
        return false;
      }
      // Completion can arrive before the start response, even in one batch.
      if (entry.completedTurnId !== response.turn.id && response.turn.status === "inProgress") {
        markThreadRunning(threadId, response.turn.id, "regular");
        entry.running = true;
      }
      entry.historyModel = model;
      entry.lastPlan = plan;
      apply(entry, { type: "turnSubmitted", turn: response.turn, clientId, userInput: input, submittedAt });
      return true;
    } catch (error) {
      if (isRetained(entry)) {
        entry.error = errorMessage(error);
        apply(entry, { type: "turnSubmissionFailed", clientId });
      }
      return false;
    } finally {
      if (isRetained(entry)) { entry.submitting = false; refresh(); }
    }
  }, [apply, ensureConnected, getPermissions, getProjectFolders, isRetained, markThreadRunning, openChat, parentId, settings, directory, tabs]);

  const entry = tabs.active(parentId);
  const draft = entry?.draft ?? emptySideDraft;
  function updateDraft(change: Partial<SideDraft> | ((previous: SideDraft) => Partial<SideDraft>), tab = entry) {
    if (!tab || !isRetained(tab)) return;
    tab.draft = { ...tab.draft, ...(typeof change === "function" ? change(tab.draft) : change) };
    refresh();
  }

  async function sendDraft() {
    if (!entry || tabs.active(parentId) !== entry) return false;
    const current = entry.draft;
    const sent = await send(current.text, current.mentions, current.skills, current.images, current.plan);
    if (sent && isRetained(entry) && current === entry.draft) {
      entry.draft = current.plan ? { ...emptySideDraft, plan: true } : emptySideDraft;
      refresh();
    }
    return sent;
  }

  async function runThreadCommand(target?: ReviewTarget) {
    if (!entry?.state.thread || !entry.client || entry.running || entry.submitting || tabs.active(parentId) !== entry) return false;
    const { model } = sideSelection(entry, settings, directory);
    if (!model) {
      entry.error = "请重新选择可用模型。";
      refresh();
      return false;
    }
    if (needsSideRebind(entry, model) && !await openChat("rebind")) return false;
    const threadId = entry.state.thread.id;
    entry.submitting = true;
    entry.error = "";
    const previous = entry.completedTurnId;
    setOpenError(null);
    refresh();
    try {
      if (target) validateReviewTarget(target);
      // Review and compaction take only a thread ID. Update that tab before starting.
      const access = await getPermissions();
      if (!isRetained(entry)) return false;
      await entry.client.prepareSideChatCommand({
        ...access, ...workspaceChange(entry.state.thread, getProjectFolders),
        threadId, ...turnModelParams(model), serviceTier: model.serviceTier === "default" ? null : model.serviceTier,
        collaborationMode: turnCollaboration(model, "default", true, entry.lastPlan),
      });
      if (!isRetained(entry)) return false;
      entry.lastPlan = false;
      if (target) {
        const { turn } = await entry.client.startReview({ threadId, target });
        entry.historyModel = model;
        if (!isRetained(entry)) {
          await releaseSideThread(entry.client, threadId, turn.id);
          return false;
        }
        if (entry.completedTurnId !== turn.id && turn.status === "inProgress") {
          entry.running = true;
          markThreadRunning(threadId, turn.id, "review");
          apply(entry, { type: "turnStarted", turn, startedAt: Date.now() / 1000 });
        }
      } else {
        await entry.client.compactThread({ threadId });
        entry.historyModel = model;
        if (isRetained(entry) && !entry.running && previous === entry.completedTurnId) {
          entry.running = true;
          markThreadRunning(threadId, null, "compact");
        }
      }
      return true;
    } catch (error) {
      if (isRetained(entry)) entry.error = errorMessage(error);
      return false;
    } finally {
      if (isRetained(entry)) { entry.submitting = false; refresh(); }
    }
  }

  const answerQuestions = useCallback(async (text: string) => {
    const entry = tabs.active(parentId);
    const turn = entry && [...entry.state.turns].reverse().find((item) => item.status === "inProgress");
    if (!turn) return send(text);
    const threadId = entry.state.thread?.id;
    if (!threadId || entry.submitting) return false;
    entry.submitting = true;
    refresh();
    const clientId = crypto.randomUUID();
    try {
      const client = await ensureConnected();
      if (!isRetained(entry)) return false;
      const input = buildUserInput(text, [], [], []);
      apply(entry, { type: "optimisticSteer", threadId, turnId: turn.id, clientId, userInput: input });
      await client.steerTurn({ threadId, expectedTurnId: turn.id, clientUserMessageId: clientId, input });
      return isRetained(entry);
    } catch (error) {
      if (isRetained(entry)) apply(entry, { type: "steerFailed", threadId, clientId });
      throw error;
    } finally {
      if (isRetained(entry)) { entry.submitting = false; refresh(); }
    }
  }, [apply, ensureConnected, isRetained, parentId, send, tabs]);

  const interrupt = useCallback(async () => {
    const entry = tabs.active(parentId);
    const threadId = entry?.state.thread?.id;
    const turn = entry && [...entry.state.turns].reverse().find((item) => item.status === "inProgress");
    if (!entry || !threadId || !turn || !entry.client) return;
    try { await entry.client.interruptTurn({ threadId, turnId: turn.id }); }
    catch (error) { if (isRetained(entry)) { entry.error = errorMessage(error); refresh(); } }
  }, [isRetained, parentId, tabs]);

  const onTurnStarted = useCallback((notification: TurnStartedNotification) => {
    const entry = tabs.findThread(notification.threadId);
    if (!entry) return;
    entry.running = true;
    markThreadRunning(notification.threadId, notification.turn.id, "regular");
    apply(entry, { type: "turnStarted", turn: notification.turn, startedAt: Date.now() / 1_000 });
  }, [apply, markThreadRunning, tabs]);

  const onTurnCompleted = useCallback((notification: TurnCompletedNotification) => {
    const entry = tabs.findThread(notification.threadId);
    if (!entry) return;
    entry.completedTurnId = notification.turn.id;
    entry.retryingMessage = null;
    entry.running = false;
    markThreadStopped(notification.threadId);
    // A completed turn renders its own error in the timeline.
    if (notification.turn.error) entry.error = "";
    apply(entry, { type: "turnCompleted", notification, completedAt: Date.now() / 1_000 });
  }, [apply, markThreadStopped, tabs]);

  const onError = useCallback((notification: ErrorNotification) => {
    const entry = tabs.findThread(notification.threadId);
    if (!entry || entry.completedTurnId === notification.turnId) return;
    if (notification.willRetry) {
      entry.retryingMessage = notification.error.message;
      refresh();
      return;
    }
    entry.retryingMessage = null;
    entry.running = false;
    markThreadStopped(notification.threadId);
    entry.error = notification.error.message;
    refresh();
  }, [markThreadStopped, tabs]);

  const resetRef = useRef(reset);
  resetRef.current = reset;
  useEffect(() => () => resetRef.current(), []);

  const subscriptionHandlers = useMemo(() => ({
    ownsThread: (threadId: string) => Boolean(tabs.findThread(threadId)),
    dispatch: (threadId: string, action: AgentSessionAction) => {
      const entry = tabs.findThread(threadId);
      if (entry) apply(entry, action);
    },
    onTurnStarted, onTurnCompleted, onError,
  }), [apply, onError, onTurnCompleted, onTurnStarted, tabs]);

  const state = entry?.state ?? initialAgentSessionState;
  const catalog = useSideChatCatalog(ensureConnected, state.thread?.cwd ?? null, getProjectFolders);
  const { model, protocol, canFollowMain } = sideSelection(entry, settings, directory);
  const modelSettings = model ?? defaultConversation();
  const destination = modelSettings.route;
  const modelNotice = directory && !destination ? "请重新选择可用模型。"
    : destination && (entry?.forkPoint || state.turns.length) && entry?.historyModel?.route?.channelId !== destination.channelId
      ? "下次发送会将侧聊历史交给新渠道。" : "";
  return {
    thread: state.thread, turns: state.turns,
    modelSettings, modelNotice, protocol, canFollowMain, followsMain: canFollowMain && !entry?.modelOverride, setModelOverride,
    inheritedContext: !!entry?.forkPoint,
    hasNewContext: !!entry?.state.thread && !!latestCompleted && entry.forkPoint !== latestCompleted
      && (!directory || !!model && !!directory.current(model, parent?.protocol, mainThread?.modelProvider)),
    retryingMessage: entry?.retryingMessage ?? null,
    running: entry?.running ?? false, submitting: entry?.submitting ?? false,
    anySubmitting: [...tabs.all].some((item) => item.submitting),
    hasContent: () => [...tabs.all].some(tab => tab.state.turns.length > 0 || tab.draft.text.trim() !== ""
      || tab.draft.mentions.length > 0 || tab.draft.skills.length > 0 || tab.draft.images.length > 0),
    error: openError?.parentId === parentId ? openError.message : entry?.error ?? "",
    draft: draft.text, setDraft: (text: string) => updateDraft({ text }, tabs.active(parentId)), sendDraft,
    mentions: draft.mentions, skills: draft.skills, images: draft.images, plan: draft.plan, updateDraft,
    catalog, codexHome, skillsRevision, mcpRevision, runThreadCommand,
    tokenUsage: state.tokenUsage,
    plansByTurnId: state.plansByTurnId, activeItemTurnIds: state.activeItemTurnIds,
    mcpProgressByItemId: state.mcpProgressByItemId, processEventsByTurnId: state.processEventsByTurnId,
    tabs: tabs.forParent(parentId).map(tab => ({
      id: tab.id, title: sideChatTitle(tab), running: tab.running, error: !!tab.error,
    })),
    approvalSource: (threadId: string) => {
      const tab = tabs.findThread(threadId);
      if (!tab) return;
      const title = sideChatTitle(tab);
      return title ? `侧聊 · ${title}` : "侧边聊天";
    },
    activeTabId: entry?.id, selectTab,
    openChat, addChat: () => openChat("add"), restartChat: () => openChat("refresh"),
    close, closeForParent, adoptDraft, discardDraft, send, answerQuestions, interrupt, reset, subscriptionHandlers,
  };
}

export type SideChat = ReturnType<typeof useSideChat>;
