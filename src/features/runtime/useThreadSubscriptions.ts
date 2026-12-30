import { useCallback, useRef, type Dispatch, type MutableRefObject } from "react";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { threadPermissions, type ThreadPermissions } from "../approvals/permissionModes";
import type { AppServerClient } from "./appServerClient";
import { workspaceChange, workspaceParams, type ProjectFolders } from "./projectWorkspace";
import type { AgentSessionAction } from "./sessionState";
import { isMainConversation } from "./threadSource";

interface Props {
  activeThreadRef: MutableRefObject<Thread | null | undefined>;
  getProjectFolders?: ProjectFolders;
  threadIdRef: MutableRefObject<string | null>;
  ensureConnected: () => Promise<AppServerClient>;
  isThreadRunning: (threadId: string) => boolean;
  hasActiveGoal: (threadId: string) => boolean;
  onRuntimeLog: (line: string) => void;
  dispatch: Dispatch<AgentSessionAction>;
  applyThreadRuntimeState: (thread: Thread) => void;
}

export function useThreadSubscriptions({
  activeThreadRef, getProjectFolders,
  threadIdRef, ensureConnected, isThreadRunning, hasActiveGoal, onRuntimeLog, dispatch, applyThreadRuntimeState,
}: Props) {
  const subscribedThreadIdsRef = useRef(new Set<string>());
  const detaching = useRef(new Map<string, Promise<void>>());
  const activating = useRef(new Map<string, Promise<ThreadPermissions | undefined>>());
  const hasMainThread = useCallback((id: string) => subscribedThreadIdsRef.current.has(id), []);

  const unsubscribeIfIdle = useCallback(async (threadId: string | null) => {
    const subscriptions = subscribedThreadIdsRef.current;
    if (!threadId || hasActiveGoal(threadId) || isThreadRunning(threadId) || !subscriptions.delete(threadId)) return;
    const pending = ensureConnected().then(async client => {
      if (subscriptions === subscribedThreadIdsRef.current) await client.unsubscribeThread({ threadId });
    }).catch(() => {
      if (subscriptions !== subscribedThreadIdsRef.current) return;
      subscriptions.add(threadId);
      onRuntimeLog("后台会话退订失败，已保留订阅记录。");
    });
    detaching.current.set(threadId, pending);
    try { await pending; }
    finally { if (detaching.current.get(threadId) === pending) detaching.current.delete(threadId); }
  }, [ensureConnected, hasActiveGoal, isThreadRunning, onRuntimeLog]);

  // Reading history does not subscribe. Permission lookup and the first execution
  // may overlap, so share the resume and keep the already rendered turns intact.
  const ensureActiveThread = useCallback(async () => {
    const threadId = threadIdRef.current;
    if (!threadId) throw new Error("请先发送一条消息创建 Session");
    const subscriptions = subscribedThreadIdsRef.current;
    const current = () => subscriptions === subscribedThreadIdsRef.current && threadId === threadIdRef.current;
    const client = await ensureConnected();
    if (!current()) throw new Error("当前会话已切换");
    const selected = activeThreadRef.current?.id === threadId ? activeThreadRef.current : null;
    const activate = async () => {
      let thread = selected;
      let permissions: ThreadPermissions | undefined;
      if (!subscriptions.has(threadId)) {
        const response = await client.resumeThread({
          threadId, excludeTurns: true, ...workspaceParams(selected?.cwd, getProjectFolders, "existing", selected?.projectId),
        });
        if (subscriptions !== subscribedThreadIdsRef.current) return;
        thread = response.thread;
        if (thread.id !== threadId || !isMainConversation(thread)) {
          throw new Error("返回的会话与所选主对话不匹配，请刷新历史后重试。");
        }
        subscriptions.add(threadId);
        if (!current()) {
          void unsubscribeIfIdle(threadId);
          return;
        }
        permissions = threadPermissions(response);
        dispatch({ type: "updateThread", thread, permissions });
        applyThreadRuntimeState(thread);
      }
      // Settings affect future turns only. Keep the live turn and its cwd intact.
      const change = thread && workspaceChange(thread, getProjectFolders);
      if (change) await client.updateThreadSettings(change);
      return permissions;
    };
    let pending = activating.current.get(threadId);
    if (!pending) {
      pending = activate().finally(() => {
        if (activating.current.get(threadId) === pending) activating.current.delete(threadId);
      });
      activating.current.set(threadId, pending);
    }
    const permissions = await pending;
    if (!current()) throw new Error("当前会话已切换");
    return { client, threadId, permissions };
  }, [activeThreadRef, getProjectFolders, applyThreadRuntimeState, dispatch, ensureConnected, threadIdRef, unsubscribeIfIdle]);

  const resetSubscriptions = useCallback(() => {
    // Set identity scopes outstanding starts, resumes and detaches to one runtime.
    subscribedThreadIdsRef.current = new Set();
    detaching.current.clear();
    activating.current.clear();
  }, []);

  return { subscribedThreadIdsRef, detaching, hasMainThread, ensureActiveThread, unsubscribeIfIdle, resetSubscriptions };
}
