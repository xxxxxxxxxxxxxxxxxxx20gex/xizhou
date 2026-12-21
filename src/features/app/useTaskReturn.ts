import { useEffect, useEffectEvent, useRef } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AgentSession } from "../runtime/useAgentSession";
import type { JsonRpcId } from "../runtime/appServerClient";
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

  async function open(threadId: string, requestId?: JsonRpcId) {
    const { session, positions, report, showConversation } = latest.current;
    const home = session.codexHome;
    if (!home) return false;
    const opened = await session.openThread(threadId, undefined, {
      allow: thread => home === latest.current.session.codexHome && visibleMainThread(thread, latest.current.hidden),
      onReady: () => {
        session.historyWindow.forget(threadId);
        positions.delete(JSON.stringify([home, threadId]));
      },
    });
    if (home !== latest.current.session.codexHome) return false;
    if (!opened) {
      report("无法返回该任务，请检查会话是否可见，或稍后从历史记录打开。");
      return false;
    }
    if (threadId === session.thread?.id) session.historyWindow.goLatest();
    if (requestId !== undefined) session.interactionStore.focus(threadId, requestId);
    showConversation();
    return true;
  }

  const activate = useEffectEvent(async (token: [number, number]) => {
    const target = latest.current.session.reminders.take(token);
    if (target && await open(target.threadId, target.requestId)) {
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
