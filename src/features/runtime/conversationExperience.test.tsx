// @vitest-environment happy-dom
import { useReducer, useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTaskReturn } from "../app/useTaskReturn";
import { WorkspaceHistory } from "../app/WorkspaceHistory";
import { useComposerDraft } from "../composer/useComposerDraft";
import { ServerInteractionStore, type ServerInteractionPayload } from "../interactions/serverInteractionStore";
import { useThreadIndicator } from "../threads/ThreadIndicator";
import { useSidebarProjects } from "../threads/useSidebarProjects";
import { useTaskbarBadge } from "../window/useTaskbarBadge";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";
import { setup, thread, turn } from "./threadControllerFixtures";
import { TaskReminders } from "./taskReminders";
import type { AgentSession } from "./useAgentSession";
import { useHistoryWindow } from "./useHistoryWindow";
import { useThreadController } from "./useThreadController";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("@tauri-apps/api/core", async original => ({ ...await original<typeof import("@tauri-apps/api/core")>(),
  isTauri: () => true, invoke: vi.fn(async () => true) }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function harness() {
  const { props, client, runningTurns } = setup();
  const store = new ServerInteractionStore();
  const positions = new Map();
  const report = vi.fn();
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const initialProps: { home: string; hidden: string[]; remindersEnabled?: boolean } = { home: "home", hidden: [] };
  const hooks = renderHook(({ home, hidden, remindersEnabled = true }: typeof initialProps) => {
    const [state, dispatch] = useReducer(agentSessionReducer, initialAgentSessionState);
    const controller = useThreadController({ ...props, dispatch });
    const historyWindow = useHistoryWindow(props.clientRef.current, state);
    const composer = useComposerDraft(home, state.thread?.id ?? "");
    const [reminders] = useState(() => new TaskReminders(controller.hasFollowUp, controller.hasActiveGoal));
    const session = { ...state, ...controller, codexHome:home, historyWindow, runningTurns,
      reminders, interactionStore: store } as unknown as AgentSession;
    const open = useTaskReturn({ session, hidden, positions, showConversation: vi.fn(), report });
    const indicator = useThreadIndicator(session);
    useTaskbarBadge(session, indicator, hidden, remindersEnabled);
    return { ...controller, session, state, composer, historyWindow, open, reminders, indicator };
  }, { initialProps });
  return { ...hooks, client, store, positions, report };
}

it("refreshes the sidebar when only a background goal changes", async () => {
  const { result } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  await act(async () => { await result.current.openThread("thread-a"); });
  const row = thread("thread-a", { status: { type: "idle" } });
  act(() => result.current.trackGoal(row.id, true));
  await act(async () => { await result.current.openThread("thread-b"); });
  const active = result.current.indicator;
  expect(active(row)?.kind).toBe("running");
  act(() => result.current.trackGoal(row.id, true));
  expect(result.current.indicator).toBe(active);
  act(() => result.current.trackGoal(row.id, false));
  expect(result.current.indicator).not.toBe(active);
  expect(result.current.indicator(row)?.running).not.toBe(true);
  expect(active(row)?.kind).toBe("running");
});

it("counts visible main conversations once across unread, approval and question changes even in the archive", async () => {
  const { result, store, client, rerender } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  await act(async () => { await result.current.openThread("thread-a"); });
  vi.useFakeTimers();
  const badges = () => vi.mocked(invoke).mock.calls.filter(([method]) => method === "set_taskbar_badge").map(([, args]) => args);
  const unread = { revision: "1", firstUnread: { type: "turn" as const, turnId: "t" } };
  const read = { revision: "2", firstUnread: null };
  const wait = () => act(() => { vi.advanceTimersByTime(350); });
  act(() => {
    result.current.onReadStateChanged({ threadId: "thread-a", readState: unread });
    for (const id of [1, 2]) void store.request(id, { kind: "commandApproval", params: { threadId: "thread-a" } } as ServerInteractionPayload);
    result.current.liveTurns.mark("thread-b", "question");
    result.current.onThreadStarted({ thread: thread("working", { status: { type: "active", activeFlags: [] } }) });
    result.current.onThreadStarted({ thread: thread("plugin", { threadSource: "xizhou-plugin" }) });
    result.current.liveTurns.mark("plugin", "question");
    result.current.onThreadStarted({ thread: thread("hidden", { cwd: "C:\\private" }) });
    result.current.liveTurns.mark("hidden", "question");
  });
  rerender({ home: "home", hidden: ["c:/private"] });
  wait();
  expect(badges()).toEqual([{ count: 0 }, { count: 2 }]);
  client.listThreads.mockResolvedValueOnce({ data: [thread("archived")], nextCursor: null });
  await act(async () => { result.current.showArchivedHistory(true); });
  expect(result.current.history.map(row => row.id)).toEqual(["archived"]);
  expect(result.current.activeHistory.some(row => row.id === "hidden")).toBe(true);
  act(() => result.current.onThreadStatus({ threadId: "working", status: { type: "active", activeFlags: ["waitingOnApproval"] } }));
  wait();
  expect(badges().pop()).toEqual({ count: 3 });
  act(() => result.current.onThreadStatus({ threadId: "working", status: { type: "idle" } }));
  expect(badges().pop()).toEqual({ count: 2 });
  act(() => {
    result.current.onReadStateChanged({ threadId: "thread-a", readState: read });
    result.current.onReadStateChanged({ threadId: "archived", readState: unread });
    store.dismiss(1);
  });
  wait();
  expect(badges()).toHaveLength(4);
  act(() => store.dismiss(2));
  wait();
  expect(badges().pop()).toEqual({ count: 1 });
  act(() => result.current.liveTurns.finish("thread-b", turn("done", "completed")));
  expect(badges().pop()).toEqual({ count: 0 });
  expect(client.listThreads).toHaveBeenCalledTimes(2);
  expect(client.startTurn).not.toHaveBeenCalled();
});

it("cancels transient badges and clears counts on opt-out, removal and disconnect", async () => {
  const { result, rerender, unmount } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  vi.useFakeTimers();
  const active = { home: "home", hidden: [] as string[] };
  const mark = (threadId: string, unread: boolean) => act(() => result.current.onReadStateChanged({
    threadId, readState: { revision: "v", firstUnread: unread ? { type: "threadStart" } : null },
  }));
  const wait = () => act(() => { vi.advanceTimersByTime(350); });
  mark("thread-a", true);
  mark("thread-a", false);
  wait();
  expect(invoke).not.toHaveBeenCalledWith("set_taskbar_badge", { count: 1 });
  mark("thread-a", true);
  wait();
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 1 });
  vi.mocked(invoke).mockClear();
  const handlers = vi.mocked(listen).mock.calls.filter(([name]) => name === "taskbar-restore");
  expect(handlers).toHaveLength(1);
  const restore = handlers[0][1];
  const event = { event: "taskbar-restore", id: 1, payload: null };
  act(() => { restore(event); restore(event); });
  wait();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("set_taskbar_badge", { count: 1 });
  act(() => { restore(event); });
  rerender({ ...active, remindersEnabled: false });
  wait();
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 0 });
  rerender(active);
  wait();
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 1 });
  act(() => result.current.removeThread("thread-a"));
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 0 });
  vi.mocked(invoke).mockClear();
  act(() => { restore(event); });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("set_taskbar_badge", { count: 0 });
  mark("thread-b", true);
  wait();
  rerender({ ...active, home: "" });
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 0 });
  rerender(active);
  unmount();
  vi.mocked(invoke).mockClear();
  for (const [name, handler] of vi.mocked(listen).mock.calls) {
    if (name === "taskbar-restore") handler(event);
  }
  wait();
  expect(invoke).not.toHaveBeenCalled();
});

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

it("does not turn a completed history item into a new notification on open", async () => {
  const { result, client } = harness();
  const row = thread("thread-a");
  const resume = client.resumeThread.getMockImplementation()!;
  client.resumeThread.mockImplementation(async params => {
    const response = await resume(params);
    response.initialTurnsPage.data = [turn("saved", "completed")];
    return response;
  });
  const status = () => result.current.indicator(row);
  await act(async () => { await result.current.openThread(row.id); });
  expect(status()).toBeUndefined();
  const staleRow = thread(row.id, { status: { type: "active", activeFlags: ["waitingOnApproval"] } });
  expect(result.current.indicator(staleRow)).toEqual(status());
  act(() => result.current.onReadStateChanged({ threadId: row.id,
    readState: { revision: "r1", firstUnread: { type: "turn", turnId: "saved" } } }));
  expect(status()).toMatchObject({ kind: "unread", unread: true });
  act(() => result.current.onReadStateChanged({ threadId: row.id,
    readState: { revision: "r2", firstUnread: null } }));
  expect(status()).toBeUndefined();
  await act(async () => { await result.current.openThread("thread-b"); });
  expect(status()).toBeUndefined();
  expect(client.startTurn).not.toHaveBeenCalled();
});

it("keeps the unread dot and scroll position on failed open, then clears both on a successful sidebar click", async () => {
  const { result, client, positions } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  const id = "thread-a";
  const key = JSON.stringify(["home", id]);
  positions.set(key, { id: "past", offset: 35 });
  vi.useFakeTimers();
  const unread = { revision: "new", firstUnread: { type: "turn" as const, turnId: "done" } };
  act(() => result.current.onReadStateChanged({ threadId: id, readState: unread }));
  act(() => { vi.advanceTimersByTime(310); });
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 1 });
  vi.mocked(invoke).mockClear();
  const updateReadState = vi.fn(async () => ({ readState: { firstUnread: null, revision: "seen" } }));
  Object.assign(client, { updateReadState });
  const { result: projects } = renderHook(() => useSidebarProjects("home"));
  const sidebar = () => <WorkspaceHistory session={result.current.session} projects={projects.current}
    indicator={result.current.indicator} positions={positions} openLatest={result.current.open} setMainView={vi.fn()} />;
  const view = render(sidebar());
  const row = () => view.container.querySelector('[data-history-thread="thread-a"] .thread-main')!;
  expect(row().querySelector(".thread-indicator.unread")).toBeTruthy();
  client.resumeThread.mockRejectedValueOnce(Error("offline"));
  await act(async () => { fireEvent.click(row()); });
  expect(positions.has(key)).toBe(true);
  expect(updateReadState).not.toHaveBeenCalled();
  view.rerender(sidebar());
  expect(row().querySelector(".thread-indicator.unread")).toBeTruthy();
  await act(async () => { fireEvent.click(row()); });
  view.rerender(sidebar());
  expect(positions.has(key)).toBe(false);
  expect(updateReadState).toHaveBeenCalledExactlyOnceWith({ threadId: id, expectedRevision: "new", operation: { type: "read" } });
  expect(row().querySelector(".thread-indicator")).toBeNull();
  expect(invoke).toHaveBeenLastCalledWith("set_taskbar_badge", { count: 0 });
});

it.each([true, false])("uses the receipt returned at open time before acknowledging a sidebar click (old position %s)", async stored => {
  const { result, client, positions } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  const row = thread("thread-a");
  if (stored) positions.set(JSON.stringify(["home", row.id]), { id: "old", offset: 42 });
  const unread = { revision: "listed", firstUnread: { type: "threadStart" as const } };
  act(() => result.current.onReadStateChanged({ threadId: row.id, readState: unread }));
  const latest = { revision: "opened", firstUnread: stored ? null : unread.firstUnread };
  client.readThread.mockImplementationOnce(async () => ({ thread: row, readState: latest }));
  const updateReadState = vi.fn(async () => ({ readState: { firstUnread: null, revision: "seen" } }));
  Object.assign(client, { updateReadState });
  const { result: projects } = renderHook(() => useSidebarProjects("home"));
  const view = render(<WorkspaceHistory session={result.current.session} projects={projects.current}
    indicator={result.current.indicator} positions={positions} openLatest={result.current.open} setMainView={vi.fn()} />);
  await act(async () => { fireEvent.click(view.container.querySelector('[data-history-thread="thread-a"] .thread-main')!); });
  if (latest.firstUnread) expect(updateReadState).toHaveBeenCalledExactlyOnceWith({
    threadId: row.id, expectedRevision: "opened", operation: { type: "read" },
  });
  else expect(updateReadState).not.toHaveBeenCalled();
  expect(result.current.indicator(row)).toBeUndefined();
});

it("reconciles a notification opened on the same thread, even from the archive", async () => {
  const { result, client, positions } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  const row = thread("thread-a");
  await act(async () => { await result.current.openThread(row.id); });
  const key = JSON.stringify(["home", row.id]);
  positions.set(key, { id: "past", offset: 10 });
  act(() => result.current.onReadStateChanged({ threadId: row.id,
    readState: { revision: "old", firstUnread: { type: "turn", turnId: "done" } } }));
  await act(async () => { result.current.showArchivedHistory(true); });
  const read = { firstUnread: null, revision: "seen" };
  client.readThread.mockImplementationOnce(async () => ({ thread: row, readState: read }));
  client.listThreads.mockImplementationOnce(async () => ({ data: [row], nextCursor: null, readStates: { [row.id]: read } }));
  await act(async () => { expect(await result.current.open(row.id)).toBe(true); });
  expect(positions.has(key)).toBe(false);
  expect(result.current.historyArchived).toBe(false);
  expect(result.current.historyWindow.jump).toBe(1);
  expect(result.current.indicator(row)).toBeUndefined();
});

it("uses the local read receipt on opening a thread without overriding a newer notification", async () => {
  const { result, client } = harness();
  await waitFor(() => expect(result.current.history).toHaveLength(3));
  const row = thread("thread-a");
  const unread = { revision: "next", firstUnread: { type: "turn" as const, turnId: "next" } };
  const read = { revision: "seen", firstUnread: null };
  client.readThread.mockImplementationOnce(async () => ({ thread: row, readState: unread }));
  await act(async () => { await result.current.openThread(row.id); });
  expect(result.current.indicator(row)?.unread).toBe(true);
  client.readThread.mockImplementationOnce(async () => {
    result.current.onReadStateChanged({ threadId: row.id, readState: read });
    return { thread: row, readState: unread };
  });
  await act(async () => { await result.current.open(row.id); });
  expect(result.current.indicator(row)).toBeUndefined();
  expect(client.listThreads).toHaveBeenCalledOnce();
});

it("shows pending answers and failures but leaves completed and stopped threads quiet", async () => {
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
    expect(status()).toBe(value === "failed" ? "failed" : undefined);
    act(() => result.current.onThreadClosed(a.id));
    expect(status()).toBe(value === "failed" ? "failed" : undefined);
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
