import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import { agentSessionReducer, initialAgentSessionState, type AgentSessionAction, type AgentSessionState } from "./sessionState";
import { unansweredQuestion } from "./asyncQuestionReply";
import { mergeCompletedTurn, mergeSubmittedTurn } from "./turnReconciliation";

export type TurnOutcome = "completed" | "failed" | "stopped" | "question";

export function turnOutcome(turn: Turn): TurnOutcome | undefined {
  if (turn.status === "failed" || turn.error) return "failed";
  if (turn.status === "interrupted") return "stopped";
  if (unansweredQuestion(turn)) return "question";
  if (turn.status === "completed") return "completed";
}

// Resume snapshots can predate deltas or a completion received while opening a thread.
// Retain only one streamed turn per thread, never replay a delta over an existing string.
export class LiveTurns {
  private readonly latest = new Map<string, AgentSessionState>();
  private readonly completed = new Set<string>();
  private outcomes = new Map<string, TurnOutcome>();
  private readonly listeners = new Set<() => void>();

  // A question in a background thread can arrive without a foreground reducer action.
  getOutcomes = (): ReadonlyMap<string, TurnOutcome> => this.outcomes;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  mark(id: string, outcome?: TurnOutcome) {
    if (this.outcomes.get(id) === outcome) return;
    this.outcomes = new Map(this.outcomes);
    this.outcomes.delete(id);
    if (outcome) this.outcomes.set(id, outcome);
    if (this.outcomes.size > 128) this.outcomes.delete(this.outcomes.keys().next().value!);
    this.listeners.forEach(listener => listener());
  }

  private store(id: string, state: AgentSessionState) {
    this.latest.delete(id);
    this.latest.set(id, state);
    if (this.latest.size > 12) this.latest.delete(this.latest.keys().next().value!);
  }

  start(id: string, turn: Turn) {
    if (this.completed.has(turn.id)) return false;
    this.mark(id);
    const previous = this.latest.get(id);
    if (previous?.turns[0]?.id !== turn.id) this.store(id, { ...initialAgentSessionState, turns: [turn] });
    return true;
  }

  observe(id: string, action: AgentSessionAction) {
    const live = this.latest.get(id);
    if (!live || live.turns[0]?.status !== "inProgress") return;
    if ("notification" in action && "turnId" in action.notification && action.notification.turnId !== live.turns[0].id) return;
    const next = agentSessionReducer(live, action);
    this.latest.set(id, next);
    if (action.type === "itemCompleted" && action.notification.item.type === "userMessage" && this.outcomes.get(id) === "question") {
      this.mark(id, turnOutcome(next.turns[0]));
    }
  }

  finish(id: string, turn: Turn) {
    this.completed.add(turn.id);
    if (this.completed.size > 256) this.completed.delete(this.completed.values().next().value!);
    const previous = this.latest.get(id);
    if (previous?.turns[0]?.status === "inProgress" && previous.turns[0].id !== turn.id) return;
    const turns = mergeCompletedTurn(previous?.turns[0]?.id === turn.id ? previous.turns : [], turn, Date.now() / 1000);
    this.store(id, { ...initialAgentSessionState, turns });
    this.mark(id, turnOutcome(turns[0]));
  }

  restore(thread: Thread, running: boolean) {
    const state = this.latest.get(thread.id);
    const turn = state?.turns[0];
    if (!turn) return;
    const saved = thread.turns.find(t => t.id === turn.id);
    if (saved && saved.status !== "inProgress") return;
    if (turn.status !== "inProgress") {
      if (saved) {
        thread.turns = mergeCompletedTurn(thread.turns, turn, turn.completedAt ?? Date.now() / 1000);
        if (!running && thread.status.type === "active") thread.status = { type: "idle" };
      }
      return;
    }
    if (!running && thread.status.type !== "active") return;
    const items = turn.items.map(item => {
      const stored = saved?.items.find(i => i.id === item.id);
      return item.type === "agentMessage" && stored?.type === "agentMessage" && stored.text.startsWith(item.text) ? stored : item;
    });
    thread.turns = mergeSubmittedTurn(thread.turns, { turn: { ...turn, items }, startedAt: turn.startedAt ?? Date.now() / 1000 });
    return state;
  }

  close(id: string) { this.latest.delete(id); }
  forget(id: string) { this.close(id); this.mark(id); }
  reset() {
    this.latest.clear();
    this.completed.clear();
    this.outcomes = new Map();
    this.listeners.forEach(listener => listener());
  }
}
