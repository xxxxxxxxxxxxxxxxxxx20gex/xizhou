import { useEffect, useMemo, useReducer, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Thread } from "../../generated/app-server/v2";
import type { AgentSession } from "../runtime/useAgentSession";
import { visibleMainThread } from "../threads/historyGroups";
import type { Indicator } from "../threads/ThreadIndicator";

export function useTaskbarBadge(
  { activeHistory, thread, codexHome }: AgentSession,
  indicator: (thread: Thread) => Indicator | undefined,
  hidden: readonly string[],
  enabled: boolean,
) {
  const count = useMemo(() => {
    if (!enabled || !codexHome) return 0;
    const needsAttention = (row: Thread) => {
      const state = indicator(row);
      return (state?.unread || state?.kind === "question" || state?.kind === "approval")
        && visibleMainThread(row, hidden);
    };
    // A search result can be open without being on the loaded history page.
    let total = thread && needsAttention(thread) ? 1 : 0;
    for (const row of activeHistory) {
      if (row.id !== thread?.id && needsAttention(row)) total++;
    }
    return total;
  }, [activeHistory, codexHome, enabled, hidden, indicator, thread]);

  const [restored, restore] = useReducer(n => n + 1, 0);
  const lastSent = useRef(0);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const subscription = listen("taskbar-restore", () => { if (active) restore(); })
      .catch(() => console.warn("无法监听任务栏恢复"));
    return () => {
      active = false;
      void subscription.then(unlisten => unlisten?.());
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const apply = () => {
      lastSent.current = count;
      void invoke("set_taskbar_badge", { count }).catch(() => console.warn("无法更新任务栏角标"));
    };
    if (count === 0 || count < lastSent.current) { apply(); return; }
    // Windows drops the overlay when the window hides in the tray. Wait for
    // the taskbar button to return and for the timeline to acknowledge replies.
    const timer = setTimeout(apply, 300);
    return () => clearTimeout(timer);
  }, [count, restored]);
  return restored;
}
