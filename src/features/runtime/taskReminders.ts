import { invoke } from "@tauri-apps/api/core";
import type { Turn } from "../../generated/app-server/v2";
import type { ServerInteractionPayload } from "../interactions/serverInteractionStore";
import { unansweredQuestion } from "./asyncQuestionReply";
import type { JsonRpcId } from "../../shared/jsonRpc";

type Kind = "approval" | "question" | "completed" | "failed";
type Target = { threadId: string; requestId?: JsonRpcId };
type Token = [number, number];
type Delivery = (kind: Kind, token: Token) => Promise<boolean>;

const show: Delivery = (kind, token) => invoke("show_task_notification", { kind, token });
const foreground = () => document.visibilityState === "visible" && document.hasFocus();
const lifetime = 15 * 60 * 1000;

export class TaskReminders {
  private enabled = true;
  private readonly seen = new Set<string>();
  private readonly targets = new Map<string, Target & { expires: number }>();
  private readonly pending = new Map<string, { turnId: string; timer?: ReturnType<typeof setTimeout> }>();

  constructor(private readonly hasFollowUp: (threadId: string) => boolean,
    private readonly hasActiveGoal: (threadId: string) => boolean, private readonly notify = show) {}

  configure(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  private remember(key: string) {
    if (this.seen.size >= 512) this.seen.delete(this.seen.values().next().value!);
    this.seen.add(key);
  }

  private send(kind: Kind, key: string, target: Target) {
    if (!this.enabled || this.seen.has(key)) return;
    this.remember(key);
    if (foreground()) return;
    const [lo, hi] = crypto.getRandomValues(new Uint32Array(2));
    const token: Token = [lo, hi];
    const id = token.join("-");
    for (const [key, entry] of this.targets) if (entry.expires <= Date.now()) this.targets.delete(key);
    if (this.targets.size >= 64) return;
    this.targets.set(id, { ...target, expires: Date.now() + lifetime });
    // In-app requests and unread receipts remain authoritative when Windows denies delivery.
    void this.notify(kind, token).then(shown => {
      if (!shown) this.targets.delete(id);
      else if (this.targets.has(id) && this.targets.size > 32) this.targets.delete(this.targets.keys().next().value!);
    }, () => this.targets.delete(id));
  }

  take(token: Token): Target | undefined {
    const key = token.join("-");
    const target = this.targets.get(key);
    this.targets.delete(key);
    return target && target.expires > Date.now() ? target : undefined;
  }

  request(requestId: JsonRpcId, payload: ServerInteractionPayload) {
    const { threadId } = payload.params;
    const kind = payload.kind === "userInput" || payload.kind === "mcpElicitation" ? "question" : "approval";
    this.send(kind, JSON.stringify([threadId, "request", requestId]), { threadId, requestId });
  }

  question(threadId: string, turnId: string, itemId: string) {
    this.send("question", JSON.stringify([threadId, turnId, itemId]), { threadId });
    this.remember(JSON.stringify([threadId, turnId]));
  }

  started(threadId: string) {
    clearTimeout(this.pending.get(threadId)?.timer);
    this.pending.delete(threadId);
  }

  goalSettled(threadId: string) {
    const result = this.pending.get(threadId);
    if (result && !result.timer) {
      this.pending.delete(threadId);
      this.finish(threadId, result.turnId, "completed");
    }
  }

  completed(threadId: string, turn: Turn) {
    if (turn.status === "interrupted") return;
    const question = unansweredQuestion(turn);
    if (question) this.question(threadId, turn.id, question.id);
    else if (turn.status === "failed" || turn.error) this.finish(threadId, turn.id, "failed");
    else if (turn.status === "completed") this.finish(threadId, turn.id, "completed");
  }

  finish(threadId: string, turnId: string, kind: "failed" | "completed") {
    const key = JSON.stringify([threadId, turnId]);
    if (!this.enabled || this.seen.has(key) || this.pending.get(threadId)?.turnId === turnId && kind === "completed") return;
    this.started(threadId);
    if (foreground()) { this.remember(key); return; }
    if (this.pending.size >= 64) this.started(this.pending.keys().next().value!);
    const result = { turnId, timer: setTimeout(() => {
      if (kind === "completed" && this.hasActiveGoal(threadId)) {
        this.pending.set(threadId, { turnId });
        return;
      }
      this.pending.delete(threadId);
      if (kind === "completed" && this.hasFollowUp(threadId)) return;
      this.send(kind, key, { threadId });
    }, 1200) };
    this.pending.set(threadId, result);
  }

  forget(threadId: string) {
    this.started(threadId);
    for (const [key, target] of this.targets) if (target.threadId === threadId) this.targets.delete(key);
  }

  clear() {
    for (const id of this.pending.keys()) this.started(id);
    this.targets.clear();
    this.seen.clear();
  }
}
