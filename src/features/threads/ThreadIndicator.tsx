import { useCallback, useSyncExternalStore } from "react";
import type { Thread } from "../../generated/app-server/v2";
import type { AgentSession } from "../runtime/useAgentSession";
import { turnAttention } from "../runtime/liveTurns";

const labels = {
  running: "运行中", queued: "待发送", question: "待回答", approval: "待审批",
  failed: "执行失败", unsent: "待发消息未确认", unread: "未读",
};

export type Indicator = { kind: keyof typeof labels; queued?: number; unread?: boolean; running?: boolean };

export function useThreadIndicator(session: AgentSession) {
  const { interactionStore, runningTurns, queuedTurnsByThread, liveTurns, historyReadStates, activeGoalIds, submitting } = session;
  const requests = useSyncExternalStore(interactionStore.subscribe, interactionStore.getSnapshot);
  const outcomes = useSyncExternalStore(liveTurns.subscribe, liveTurns.getOutcomes);
  const currentId = session.thread?.id;
  const currentStatus = session.thread?.status;
  const last = session.turns[session.turns.length - 1];
  const currentOutcome = last && turnAttention(last);
  return useCallback((thread: Thread): Indicator | undefined => {
    const id = thread.id;
    const request = requests.find(value => value.params.threadId === id);
    const running = runningTurns.get(id);
    // The sidebar row can predate the open thread used by the header and taskbar.
    const activity = id === currentId && currentStatus ? currentStatus : thread.status;
    const flags = running?.activeFlags ?? (activity.type === "active" ? activity.activeFlags : []);
    const queue = queuedTurnsByThread.get(id);
    const queued = queue?.filter(item => !item.addFailure).length;
    const outcome = outcomes.get(id) ?? (id === currentId ? currentOutcome : undefined);
    const unread = !!historyReadStates.get(id)?.firstUnread;
    const executing = !!running || activity.type === "active" || activeGoalIds.has(id) || (id === currentId && submitting);
    const status = (kind: Indicator["kind"]) => ({ kind, queued, unread, running: executing });
    if (request) return status(request.kind === "userInput" || request.kind === "mcpElicitation" ? "question" : "approval");
    if (flags.includes("waitingOnApproval")) return status("approval");
    if (flags.includes("waitingOnUserInput") || outcome === "question") return status("question");
    if (queue?.some(item => item.addFailure)) return status("unsent");
    if (activity.type === "systemError" || (outcome === "failed" && !executing)) return status("failed");
    if (queued) return status("queued");
    if (executing) return status("running");
    if (unread) return status("unread");
  }, [activeGoalIds, currentId, currentStatus, currentOutcome, historyReadStates, outcomes, queuedTurnsByThread, requests, runningTurns, submitting]);
}

export function ThreadIndicator({ state }: { state?: Indicator }) {
  if (!state) return null;
  const { kind, queued, running, unread } = state;
  const label = [
    kind === "queued" ? null : labels[kind],
    kind === "queued" && running ? labels.running : null,
    queued ? `${queued} 条待发送` : null,
    unread && kind !== "unread" ? labels.unread : null,
  ].filter(Boolean).join(" · ");
  return <span className={`thread-indicator ${kind}${unread ? " has-unread" : ""}`} role="img" aria-label={label} title={label} />;
}
