import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type MutableRefObject } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { TurnStartedNotification } from "../../generated/app-server/v2/TurnStartedNotification";
import type { ErrorNotification } from "../../generated/app-server/v2/ErrorNotification";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import { buildUserInput, turnModelParams, type FileMention, type ImageAttachment, type ExtensionMention } from "./sessionInput";
import type { AppServerClient } from "./appServerClient";
import { agentSessionReducer, initialAgentSessionState, type AgentSessionAction, type AgentSessionState } from "./sessionState";
import { errorMessage } from "../../shared/errors";
import { buildHostInstructions } from "./hostInstructions";
import { HISTORY_PAGE_SIZE, historyItemsView } from "./threadHistoryClient";
import { SIDE_CHAT_SOURCE } from "./threadSource";

interface Props {
  clientRef: MutableRefObject<AppServerClient | null>;
  ensureConnected: () => Promise<AppServerClient>;
  mainThread: Thread | null;
  mainTurns: Turn[];
  olderCursor?: string | null;
  projectCwd?: string | null;
  settings: ModelSettings;
  personalization?: PersonalizationSettings;
  markThreadRunning: (threadId: string, turnId: string | null, kind: "regular" | "unknown") => void;
  markThreadStopped: (threadId: string) => void;
}

function lastForkableTurn(turns: Turn[]) {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].status === "completed") return turns[i].id;
  }
  return null;
}

// The live tail can contain only interrupted, failed or in-flight turns.
// Follow its older cursor without changing the main timeline or its scroll position.
async function olderForkPoint(client: AppServerClient, main: Thread, cursor: string, retained: () => boolean) {
  const visited = new Set<string>();
  for (let page = 0; page < 4 && retained(); page++) {
    if (visited.has(cursor)) throw new Error("主对话历史分页未前进，请重新打开主对话。");
    visited.add(cursor);
    const result = await client.listThreadTurns({
      threadId: main.id, cursor, limit: HISTORY_PAGE_SIZE, sortDirection: "desc", itemsView: historyItemsView(main.historyMode),
    });
    const completed = result.data.find(turn => turn.status === "completed");
    if (completed) return completed.id;
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return null;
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

interface SideChatEntry {
  parentId: string | null;
  state: AgentSessionState;
  client: AppServerClient | null;
  submitting: boolean;
  running: boolean;
  error: string;
  draft: string;
  draftVersion: number;
  completedTurnId: string | null;
  modelOverride: ModelSettings | null;
  forkPoint: string | null;
  retryingMessage: string | null;
}

export function useSideChat({
  clientRef, ensureConnected, mainThread, mainTurns, olderCursor, projectCwd, settings, personalization,
  markThreadRunning, markThreadStopped,
}: Props) {
  const entries = useRef(new Map<string | null, SideChatEntry>());
  const parentId = mainThread?.id ?? null;
  const visibleParentId = useRef(parentId);
  visibleParentId.current = parentId;
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const [openError, setOpenError] = useState<{ parentId: string | null; message: string } | null>(null);

  // Entry identity fences off replies from closed/reset chats, while switches
  // keep the same entry alive for background events and pending RPCs.
  const isRetained = useCallback((entry: SideChatEntry) => [...entries.current.values()].includes(entry), []);
  const findThread = useCallback((threadId: string) =>
    [...entries.current.values()].find((entry) => entry.state.thread?.id === threadId), []);
  const apply = useCallback((entry: SideChatEntry, action: AgentSessionAction) => {
    entry.state = agentSessionReducer(entry.state, action);
    if (entry.parentId === visibleParentId.current) refresh();
  }, []);

  const release = useCallback(async (entry: SideChatEntry) => {
    const threadId = entry.state.thread?.id;
    if (!threadId) return;
    const turn = [...entry.state.turns].reverse().find((item) => item.status === "inProgress");
    markThreadStopped(threadId);
    await releaseSideThread(entry.client ?? clientRef.current, threadId, turn?.id);
  }, [clientRef, markThreadStopped]);

  const reset = useCallback(() => {
    const previous = [...entries.current.values()];
    entries.current.clear();
    setOpenError(null);
    refresh();
    for (const entry of previous) void release(entry);
  }, [release]);

  const closeForParent = useCallback(async (id: string | null) => {
    const entry = entries.current.get(id);
    entries.current.delete(id);
    setOpenError(error => error?.parentId === id ? null : error);
    refresh();
    if (entry) await release(entry);
  }, [release]);

  const close = useCallback(() => closeForParent(parentId), [closeForParent, parentId]);
  const discardDraft = useCallback(() => { void closeForParent(null); }, [closeForParent]);
  const adoptDraft = useCallback((id: string) => {
    const entry = entries.current.get(null);
    if (!entry) return;
    entries.current.delete(null);
    entry.parentId = id;
    entries.current.set(id, entry);
    setOpenError(null);
    refresh();
  }, []);

  // Opening existing history abandons the unnamed draft; creation explicitly
  // adopts it before publishing the new main thread to React.
  useEffect(() => {
    if (parentId !== null && entries.current.has(null)) discardDraft();
  }, [discardDraft, parentId]);

  const latestCompleted = useMemo(() => mainThread && lastForkableTurn(mainTurns), [mainThread, mainTurns]);
  const openChat = useCallback(async (replace = false) => {
    const existing = entries.current.get(parentId);
    if (existing && !replace) return Boolean(existing.state.thread);
    if (replace && (!existing?.state.thread || existing.running || existing.submitting)) return false;
    const cwd = mainThread?.cwd ?? projectCwd;
    if (!cwd) return false;
    if (!existing && entries.current.size >= MAX_SIDE_CHATS) {
      setOpenError({ parentId, message: `最多保留 ${MAX_SIDE_CHATS} 个侧聊，请先返回已有会话关闭一个侧聊。` });
      return false;
    }
    const entry: SideChatEntry = existing ?? {
      parentId, state: initialAgentSessionState, client: null, submitting: false, running: false,
      error: "", draft: "", draftVersion: 0, completedTurnId: null,
      modelOverride: null, forkPoint: null, retryingMessage: null,
    };
    entry.submitting = true;
    entry.error = "";
    entries.current.set(parentId, entry);
    setOpenError(null);
    refresh();
    try {
      const client = await ensureConnected();
      if (!isRetained(entry)) return false;
      const lastTurnId = mainThread && !latestCompleted && olderCursor
        ? await olderForkPoint(client, mainThread, olderCursor, () => isRetained(entry))
        : latestCompleted;
      if (!isRetained(entry)) return false;
      const model = entry.modelOverride ?? settings;
      const options = {
        approvalPolicy: "never", approvalsReviewer: "user", permissions: ":read-only",
        model: model.modelId, serviceTier: model.serviceTier, cwd,
        developerInstructions: buildHostInstructions(personalization?.customInstructions),
        ephemeral: true, threadSource: SIDE_CHAT_SOURCE,
      } as const;
      const response = mainThread && lastTurnId
        ? await client.forkThread({ ...options, threadId: mainThread.id, lastTurnId, excludeTurns: true })
        : await client.startThread(options);
      if (!isRetained(entry)) {
        await releaseSideThread(client, response.thread.id);
        return false;
      }
      if (response.sandbox.type !== "readOnly" || response.sandbox.networkAccess || response.approvalPolicy !== "never") {
        await releaseSideThread(client, response.thread.id);
        throw new Error("内核未确认侧边聊天的只读权限，已停止打开。");
      }
      // Keep the previous side chat usable on failure. Swap only after Core
      // has confirmed the replacement's permissions, retaining draft and model.
      if (existing) {
        void release(existing);
        entry.state = initialAgentSessionState;
        entry.completedTurnId = null;
        entry.retryingMessage = null;
      }
      entry.client = client;
      entry.forkPoint = lastTurnId;
      // Inherited parent turns are context, not messages in the side timeline.
      apply(entry, { type: "loadThread", thread: { ...response.thread, turns: [] } });
      return entries.current.get(visibleParentId.current) === entry;
    } catch (error) {
      if (isRetained(entry)) {
        if (existing) entry.error = errorMessage(error);
        else {
          entries.current.delete(entry.parentId);
          setOpenError({ parentId: entry.parentId, message: errorMessage(error) });
        }
      }
      return false;
    } finally {
      if (isRetained(entry)) entry.submitting = false;
      refresh();
    }
  }, [apply, ensureConnected, isRetained, latestCompleted, mainThread, olderCursor, parentId, personalization?.customInstructions, projectCwd, release, settings]);

  const setModelOverride = useCallback((model: ModelSettings | null) => {
    const entry = entries.current.get(parentId);
    if (!entry?.state.thread) return;
    entry.modelOverride = model;
    refresh();
  }, [parentId]);

  const send = useCallback(async (
    text: string, mentions: FileMention[] = [], skills: ExtensionMention[] = [], images: ImageAttachment[] = [],
  ) => {
    const entry = entries.current.get(parentId);
    const threadId = entry?.state.thread?.id;
    const message = text.trim();
    if (!entry || !threadId || (!message && mentions.length === 0 && images.length === 0) || entry.submitting || entry.running) return false;
    const clientId = crypto.randomUUID();
    const model = entry.modelOverride ?? settings;
    entry.submitting = true;
    entry.error = "";
    entry.retryingMessage = null;
    try {
      const input = buildUserInput(message, mentions, skills, images);
      const submittedAt = Date.now() / 1_000;
      apply(entry, { type: "optimisticTurnSubmitted", clientId, userInput: input, submittedAt });
      const client = await ensureConnected();
      if (!isRetained(entry)) return false;
      const response = await client.startTurn({ threadId, input, clientUserMessageId: clientId, ...turnModelParams(model) });
      if (!isRetained(entry)) {
        await releaseSideThread(client, threadId, response.turn.id);
        return false;
      }
      // Completion can arrive before the start response, even in one batch.
      if (entry.completedTurnId !== response.turn.id && response.turn.status === "inProgress") {
        markThreadRunning(threadId, response.turn.id, "regular");
        entry.running = true;
      }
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
  }, [apply, ensureConnected, isRetained, markThreadRunning, parentId, settings]);

  const setDraft = useCallback((draft: string) => {
    const entry = entries.current.get(parentId);
    if (!entry) return;
    entry.draft = draft;
    entry.draftVersion += 1;
    refresh();
  }, [parentId]);

  const sendDraft = useCallback(async () => {
    const entry = entries.current.get(parentId);
    if (!entry) return false;
    const version = entry.draftVersion;
    const sent = await send(entry.draft);
    if (sent && isRetained(entry) && version === entry.draftVersion) {
      entry.draft = "";
      refresh();
    }
    return sent;
  }, [isRetained, parentId, send]);

  const answerQuestions = useCallback(async (text: string) => {
    const entry = entries.current.get(parentId);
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
  }, [apply, ensureConnected, isRetained, parentId, send]);

  const interrupt = useCallback(async () => {
    const entry = entries.current.get(parentId);
    const threadId = entry?.state.thread?.id;
    const turn = entry && [...entry.state.turns].reverse().find((item) => item.status === "inProgress");
    if (!entry || !threadId || !turn || !entry.client) return;
    try { await entry.client.interruptTurn({ threadId, turnId: turn.id }); }
    catch (error) { if (isRetained(entry)) { entry.error = errorMessage(error); refresh(); } }
  }, [isRetained, parentId]);

  const onTurnStarted = useCallback((notification: TurnStartedNotification) => {
    const entry = findThread(notification.threadId);
    if (!entry) return;
    entry.running = true;
    markThreadRunning(notification.threadId, notification.turn.id, "regular");
    apply(entry, { type: "turnStarted", turn: notification.turn, startedAt: Date.now() / 1_000 });
  }, [apply, findThread, markThreadRunning]);

  const onTurnCompleted = useCallback((notification: TurnCompletedNotification) => {
    const entry = findThread(notification.threadId);
    if (!entry) return;
    entry.completedTurnId = notification.turn.id;
    entry.retryingMessage = null;
    entry.running = false;
    markThreadStopped(notification.threadId);
    // A completed turn renders its own error in the timeline.
    if (notification.turn.error) entry.error = "";
    apply(entry, { type: "turnCompleted", notification, completedAt: Date.now() / 1_000 });
  }, [apply, findThread, markThreadStopped]);

  const onError = useCallback((notification: ErrorNotification) => {
    const entry = findThread(notification.threadId);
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
  }, [findThread, markThreadStopped]);

  const resetRef = useRef(reset);
  resetRef.current = reset;
  useEffect(() => () => resetRef.current(), []);

  const subscriptionHandlers = useMemo(() => ({
    ownsThread: (threadId: string) => Boolean(findThread(threadId)),
    dispatch: (threadId: string, action: AgentSessionAction) => {
      const entry = findThread(threadId);
      if (entry) apply(entry, action);
    },
    onTurnStarted, onTurnCompleted, onError,
  }), [apply, findThread, onError, onTurnCompleted, onTurnStarted]);

  const entry = entries.current.get(parentId);
  const state = entry?.state ?? initialAgentSessionState;
  return {
    thread: state.thread, turns: state.turns,
    modelSettings: entry?.modelOverride ?? settings, followsMain: !entry?.modelOverride, setModelOverride,
    inheritedContext: !!entry?.forkPoint,
    hasNewContext: !!entry?.state.thread && !!latestCompleted && entry.forkPoint !== latestCompleted,
    retryingMessage: entry?.retryingMessage ?? null,
    running: entry?.running ?? false, submitting: entry?.submitting ?? false,
    anySubmitting: [...entries.current.values()].some((item) => item.submitting),
    error: entry?.error || (openError?.parentId === parentId ? openError.message : ""),
    draft: entry?.draft ?? "", setDraft, sendDraft,
    tokenUsage: state.tokenUsage,
    plansByTurnId: state.plansByTurnId, activeItemTurnIds: state.activeItemTurnIds,
    mcpProgressByItemId: state.mcpProgressByItemId, processEventsByTurnId: state.processEventsByTurnId,
    openChat, restartChat: () => openChat(true),
    close, closeForParent, adoptDraft, discardDraft, send, answerQuestions, interrupt, reset, subscriptionHandlers,
  };
}

export type SideChat = ReturnType<typeof useSideChat>;
