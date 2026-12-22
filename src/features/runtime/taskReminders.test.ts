// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerInteractionPayload } from "../interactions/serverInteractionStore";
import { buildQuestionReply } from "./asyncQuestionReply";
import { turnAttention } from "./liveTurns";
import { TaskReminders } from "./taskReminders";
import { fakeTurn } from "./sideChatTestFixtures";

const approval = (threadId: string): ServerInteractionPayload => ({
  kind: "commandApproval", params: { threadId, command: "sensitive text", cwd: "C:/private" },
} as ServerInteractionPayload);
const deliver = vi.fn<(kind: string, token: [number, number]) => Promise<boolean>>(async () => true);
const queued = vi.fn(() => false);
const activeGoal = vi.fn(() => false);
let reminders: TaskReminders;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  reminders = new TaskReminders(queued, activeGoal, deliver);
});
afterEach(() => {
  reminders.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("routes two pending threads once, without command text, paths, IDs or replies crossing IPC", () => {
  reminders.request(1, approval("thread-a"));
  reminders.request(1, approval("thread-a"));
  reminders.request("second", { kind: "userInput", params: { threadId: "thread-b" } } as ServerInteractionPayload);
  expect(deliver.mock.calls).toEqual([["approval",[expect.any(Number),expect.any(Number)]],["question",[expect.any(Number),expect.any(Number)]]]);
  const [a, b] = deliver.mock.calls;
  expect(reminders.take(b[1])).toMatchObject({ threadId: "thread-b", requestId: "second" });
  expect(reminders.take(a[1])).toMatchObject({ threadId: "thread-a", requestId: 1 });
  expect(reminders.take(a[1])).toBeUndefined();
});

it("does not notify in the foreground, when switched off or when focus returns during a pending completion", () => {
  vi.mocked(document.hasFocus).mockReturnValue(true);
  reminders.request(1, approval("a"));
  reminders.completed("a", fakeTurn("completed"));
  vi.mocked(document.hasFocus).mockReturnValue(false);
  reminders.completed("a", fakeTurn("completed"));
  reminders.finish("b", "second", "completed");
  vi.mocked(document.hasFocus).mockReturnValue(true);
  vi.advanceTimersByTime(2000);
  reminders.configure(false);
  vi.mocked(document.hasFocus).mockReturnValue(false);
  reminders.request(2, approval("a"));
  expect(deliver).not.toHaveBeenCalled();
});

it("coalesces queued turns and automatic goal continuation, but delivers the final result", () => {
  activeGoal.mockReturnValue(true);
  reminders.finish("a", "1", "completed");
  vi.advanceTimersByTime(3000);
  reminders.started("a");
  reminders.finish("a", "2", "completed");
  activeGoal.mockReturnValue(false);
  reminders.goalSettled("a");
  queued.mockReturnValueOnce(true);
  vi.advanceTimersByTime(3000);
  reminders.finish("a", "3", "completed");
  reminders.started("a");
  vi.advanceTimersByTime(3000);
  expect(deliver).not.toHaveBeenCalled();
  reminders.finish("a", "4", "completed");
  vi.advanceTimersByTime(2000);
  reminders.finish("a", "4", "completed");
  vi.advanceTimersByTime(2000);
  expect(deliver.mock.calls.map(([kind]) => kind)).toEqual(["completed"]);
});

it("waits for goal completion even when the turn finishes before the goal event", () => {
  activeGoal.mockReturnValue(true);
  reminders.finish("a", "last", "completed");
  vi.advanceTimersByTime(1500);
  expect(deliver).not.toHaveBeenCalled();
  activeGoal.mockReturnValue(false);
  reminders.goalSettled("a");
  vi.advanceTimersByTime(1500);
  expect(deliver).toHaveBeenCalledOnce();
});

it("keeps one reminder for asynchronous questions or a failure reported twice", () => {
  reminders.question("a", "turn-1", "question");
  reminders.completed("a", fakeTurn("completed"));
  reminders.finish("b", "turn-1", "failed");
  reminders.completed("b", fakeTurn("failed"));
  reminders.completed("c", fakeTurn("interrupted"));
  vi.advanceTimersByTime(2000);
  expect(deliver.mock.calls.map(([kind]) => kind)).toEqual(["question","failed"]);
});

it("clears the question dot only after a matching answer has been confirmed", () => {
  const turn = fakeTurn("completed");
  const questions = [{ title: "选择", options: null }];
  const text = buildQuestionReply("item", questions, ["确认"]);
  turn.items.push({ type: "agentMessage", id:"item", questions, text:"", phase:null, moderation:null, memoryCitation:null, delivery:null },
    { type:"userMessage", id:"local-user:1", clientId:null, content:[{type:"text", text, text_elements:[]}] });
  expect(turnAttention(turn)).toBe("question");
  turn.items[1].id = "confirmed";
  expect(turnAttention(turn)).toBeUndefined();
  reminders.completed("a", turn);
  vi.advanceTimersByTime(2000);
  expect(deliver.mock.calls.map(([kind]) => kind)).toEqual(["completed"]);
});

it("drops denied, removed, expired and previous-home clicks, and disposes outstanding timers", async () => {
  deliver.mockResolvedValueOnce(false).mockRejectedValueOnce(Error("unavailable"));
  for (let n = 0; n < 5; n++) reminders.request(n, approval(String(n)));
  await vi.advanceTimersByTimeAsync(1);
  reminders.forget("2");
  for (const n of [0, 1, 2]) expect(reminders.take(deliver.mock.calls[n][1])).toBeUndefined();
  vi.advanceTimersByTime(15 * 60000);
  expect(reminders.take(deliver.mock.calls[3][1])).toBeUndefined();
  reminders.request(8, approval("home"));
  reminders.finish("home", "turn", "completed");
  reminders.clear();
  expect(reminders.take(deliver.mock.calls[5][1])).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});
