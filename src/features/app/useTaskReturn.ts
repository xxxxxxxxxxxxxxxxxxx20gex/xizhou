import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AgentSession } from "../runtime/useAgentSession";
import type { JsonRpcId } from "../../shared/jsonRpc";
import { visibleMainThread } from "../threads/historyGroups";

interface Options {
  session: AgentSession;
  hidden: readonly string[];
  positions: Map<string, { id: string; offset: number }>;
  showConversation: () => void;
  report: (message: string) => void;
}

export function useTaskReturn(options: Options) {
  const latest = useRef(options);
  latest.current = options;

  const open = useCallback(async (threadId: string, { requestId, markAsRead, reportFailure = true }: { requestId?: JsonRpcId; markAsRead?: boolean; reportFailure?: boolean } = {}) => {
    const { session, positions, report, showConversation } = latest.current;
    const home = session.codexHome;
    if (!home) return false;
    const opened = await session.openThread(threadId, undefined, {
      markAsRead,
      allow: thread => home === latest.current.session.codexHome && visibleMainThread(thread, latest.current.hidden),
      onReady: () => {
        session.historyWindow.forget(threadId);
        positions.delete(JSON.stringify([home, threadId]));
      },
    });
    if (home !== latest.current.session.codexHome) return false;
    if (!opened) {
      if (reportFailure) report("无法返回该任务，请检查会话是否可见，或稍后从历史记录打开。");
      return false;
    }
    if (session.historyArchived) session.showArchivedHistory(false);
    if (threadId === session.thread?.id) session.historyWindow.goLatest();
    if (requestId !== undefined) session.interactionStore.focus(threadId, requestId);
    showConversation();
    return true;
  }, []);

  const activate = useEffectEvent(async (token: [number, number]) => {
    const target = latest.current.session.reminders.take(token);
    if (target && await open(target.threadId, { requestId: target.requestId })) {
      await invoke("restore_task_window").catch(() => latest.current.report("请从托盘打开栖舟查看任务。"));
    }
  });
  const report = useEffectEvent(() => latest.current.report("无法接收系统提醒，仍可从会话查看进度。"));
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const subscription = listen<[number, number]>("task-notification-open", event => {
      if (active) void activate(event.payload);
    }).catch(() => { if (active) report(); });
    return () => {
      active = false;
      void subscription.then(unlisten => unlisten?.());
    };
  }, []);
  return open;
}
