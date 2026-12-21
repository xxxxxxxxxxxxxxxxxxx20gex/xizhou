// @vitest-environment happy-dom
import { useReducer, useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTaskReturn } from "../app/useTaskReturn";
import { useComposerDraft } from "../composer/useComposerDraft";
import { ServerInteractionStore, type ServerInteractionPayload } from "../interactions/serverInteractionStore";
import { useThreadIndicator } from "../threads/ThreadIndicator";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";
import { setup, thread, turn } from "./threadControllerFixtures";
import { TaskReminders } from "./taskReminders";
import type { AgentSession } from "./useAgentSession";
import { useHistoryWindow } from "./useHistoryWindow";
import { useThreadController } from "./useThreadController";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", async original => ({ ...await original<typeof import("@tauri-apps/api/core")>(),
  isTauri: () => true, invoke: vi.fn(async () => true) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function harness() {
  const { props, client, runningTurns } = setup();
  const store = new ServerInteractionStore();
  const positions = new Map();
  const report = vi.fn();
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const hooks = renderHook(({ home, hidden }: { home: string; hidden: string[] }) => {
    const [state, dispatch] = useReducer(agentSessionReducer, initialAgentSessionState);
    const controller = useThreadController({ ...props, dispatch });
    const historyWindow = useHistoryWindow(props.clientRef.current, state);
    const composer = useComposerDraft(home, state.thread?.id ?? "");
    const [reminders] = useState(() => new TaskReminders(controller.hasFollowUp, controller.hasActiveGoal));
    const session = { ...controller, ...state, codexHome:home, historyWindow, runningTurns,
      reminders, interactionStore: store } as unknown as AgentSession;
    const open = useTaskReturn({ session, hidden, positions, showConversation: vi.fn(), report });
    const indicator = useThreadIndicator(session);
    return { ...controller, state, composer, historyWindow, open, reminders, indicator };
  }, { initialProps: { home: "home", hidden: [] as string[] } });
  return { ...hooks, client, store, positions, report };
}

it("returns from the first search hit in B to a pending request in A and keeps B's draft and anchor", async () => {
  const { result, client, store } = harness();
  const a = "thread-a", b = "thread-b";
  await act(async () => { await result.current.openThread(a); });
  await act(async () => { expect(await result.current.send("目标", [], [], "default", [], "目标")).toBe(true); });
  expect(client.activateGoal).toHaveBeenCalledOnce();
  expect(client.startTurn).not.toHaveBeenCalled();
  act(() => {
    result.current.trackGoal(a, true);
    result.current.onTurnStarted({ threadId: a, turn: turn("one") });
  });
  await act(async () => { expect(result.current.queue("待发送")).toBe(true); });
  const queued = result.current.queuedTurns[0];
  await act(async () => { await result.current.modifyQueue(a, { ...queued, text: "已编辑" }); });
  expect(result.current.queuedTurns[0].text).toBe("已编辑");
  expect(result.current.indicator(thread(a))?.kind).toBe("queued");

  const hit = { turnCursor: "first", turnId: "1", itemId: "original" };
  const first = turn("1", "completed");
  first.items = [{ type: "userMessage", id: "original", clientId: null, content: [{type:"text", text:"栖舟", text_elements:[]}] }];
  client.listThreadTurns.mockResolvedValue({ data:[first], nextCursor:null, backwardsCursor:null });
  const resume = client.resumeThread.getMockImplementation()!;
  client.resumeThread.mockImplementation(async params => {
    const response = await resume(params);
    if (params.threadId === b) {
      response.thread.historyMode = "paginated";
      response.initialTurnsPage.data = [turn("240","completed")];
    }
    return response;
  });
  await act(async () => { await result.current.openThread(b, hit); });
  expect(result.current.historyWindow.focus).toEqual(hit);
  act(() => result.current.composer.setDraft("保留草稿"));
  await act(async () => { result.current.onTurnCompleted({ threadId:a, turn:turn("one","completed") }); });
  expect(result.current.hasMainThread(a)).toBe(true);

  const request = { kind: "commandApproval", params: { threadId:a, turnId:"two" } } as ServerInteractionPayload;
  act(() => { void store.request(1, request); result.current.reminders.request(1, request); });
  expect(result.current.indicator(thread(a))?.kind).toBe("approval");
  const show = vi.mocked(invoke).mock.calls.find(([name]) => name === "show_task_notification")!;
  const token = (show[1] as {token:number[]}).token;
  const click = vi.mocked(listen).mock.calls.find(([name]) => name === "task-notification-open")![1];
  await act(async () => { await click({ event:"task-notification-open", id:1, payload:token }); });
  expect(invoke).toHaveBeenCalledWith("restore_task_window");
  expect(result.current.state.thread?.id).toBe(a);
  expect(store.getSnapshot()).toHaveLength(1);
  act(() => store.declineCurrent());
  await act(async () => { await result.current.openThread(b); });
  expect(result.current.composer.draft).toBe("保留草稿");
  expect(result.current.historyWindow.focus).toEqual(hit);
  expect(client.startTurn).not.toHaveBeenCalled();
});

it("reflects the latest outcome and prioritizes pending answers over ordinary progress", async () => {
  const { result, store } = harness();
  const a = thread("thread-a");
  await act(async () => { await result.current.openThread(a.id); });
  const status = () => result.current.indicator(a)?.kind;
  act(() => result.current.onTurnStarted({ threadId: a.id, turn: turn("1") }));
  expect(status()).toBe("running");
  act(() => { void store.request("ask", { kind:"userInput", params:{threadId:a.id} } as ServerInteractionPayload); });
  expect(status()).toBe("question");
  act(() => store.dismiss("ask"));
  for (const [id, value] of [["1", "completed"], ["2", "failed"], ["3", "interrupted"]] as const) {
    await act(async () => result.current.onTurnCompleted({threadId:a.id, turn: turn(id, value)}));
    expect(status()).toBe(value === "interrupted" ? "stopped" : value);
    act(() => result.current.onThreadClosed(a.id));
    expect(status()).toBe(value === "interrupted" ? "stopped" : value);
  }
});

it("holds background subscriptions between automatic goal turns, then releases the idle thread", async () => {
  const { result, client } = harness();
  const a = "thread-a";
  await act(async () => { await result.current.openThread(a); result.current.trackGoal(a, true); });
  await act(async () => { await result.current.openThread("thread-b"); });
  await act(async () => { result.current.onTurnCompleted({ threadId:a, turn:turn("one","completed") }); });
  expect(client.unsubscribeThread).not.toHaveBeenCalledWith({ threadId: a });
  await act(async () => result.current.trackGoal(a, false));
  expect(client.unsubscribeThread).toHaveBeenCalledWith({ threadId: a });
});

it("checks hidden projects, failed resume and directory changes before jumping", async () => {
  const { result, client, rerender, positions } = harness();
  const key = JSON.stringify(["home", "thread-a"]);
  positions.set(key, { id:"1", offset:0 });
  rerender({ home:"home", hidden:["c:/work"] });
  await act(async () => { expect(await result.current.open("thread-a")).toBe(false); });
  expect(client.resumeThread).not.toHaveBeenCalled();
  rerender({ home:"home", hidden:[] });
  client.resumeThread.mockRejectedValueOnce(Error("deleted"));
  await act(async () => { expect(await result.current.open("thread-a")).toBe(false); });
  expect(positions.has(key)).toBe(true);
  let finish!: (value: {thread: ReturnType<typeof thread>}) => void;
  client.readThread.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let promise!: Promise<boolean>;
  act(() => { promise = result.current.open("thread-a"); });
  await waitFor(() => expect(finish).toBeDefined());
  rerender({ home:"other", hidden:[] });
  await act(async () => { finish({thread:thread("thread-a")}); expect(await promise).toBe(false); });
  expect(client.resumeThread).toHaveBeenCalledOnce();
  expect(result.current.state.thread).toBeNull();
});
