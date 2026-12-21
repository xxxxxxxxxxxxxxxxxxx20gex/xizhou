import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import { agentSessionReducer, initialAgentSessionState, type AgentSessionAction, type AgentSessionState } from "./sessionState";
import { mergeCompletedTurn, mergeSubmittedTurn } from "./turnReconciliation";

// Resume snapshots can predate deltas or a completion received while opening a thread.
// Retain only one streamed turn per thread, never replay a delta over an existing string.
export class LiveTurns {
  private readonly latest = new Map<string, AgentSessionState>();
  private readonly completed = new Set<string>();

  private store(id: string, state: AgentSessionState) {
    this.latest.delete(id);
    this.latest.set(id, state);
    if (this.latest.size > 12) this.latest.delete(this.latest.keys().next().value!);
  }

  start(id: string, turn: Turn) {
    if (this.completed.has(turn.id)) return false;
    const previous = this.latest.get(id);
    if (previous?.turns[0]?.id !== turn.id) this.store(id, { ...initialAgentSessionState, turns: [turn] });
    return true;
  }

  observe(id: string, action: AgentSessionAction) {
    const live = this.latest.get(id);
    if (!live || live.turns[0]?.status !== "inProgress") return;
    if ("notification" in action && "turnId" in action.notification && action.notification.turnId !== live.turns[0].id) return;
    this.latest.set(id, agentSessionReducer(live, action));
  }

  finish(id: string, turn: Turn) {
    this.completed.add(turn.id);
    if (this.completed.size > 256) this.completed.delete(this.completed.values().next().value!);
    const previous = this.latest.get(id);
    if (previous?.turns[0]?.status === "inProgress" && previous.turns[0].id !== turn.id) return;
    const turns = mergeCompletedTurn(previous?.turns[0]?.id === turn.id ? previous.turns : [], turn, Date.now() / 1000);
    this.store(id, { ...initialAgentSessionState, turns });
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

  forget(id: string) { this.latest.delete(id); }
  reset() { this.latest.clear(); this.completed.clear(); }
}
