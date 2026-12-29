// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { setup, thread, turn } from "./threadControllerFixtures";
import { useThreadController } from "./useThreadController";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const summary = {
  permission: "full",
  tokenUsage: { last: { totalTokens: 22_400 }, total: { totalTokens: 33_800 }, modelContextWindow: 258_400 },
};

function dormant(projectFolders?: string[]) {
  const context = setup();
  const { client, props } = context;
  const saved = thread("thread-a", { status: { type: "notLoaded" }, historyMode: "paginated" });
  client.readThread.mockResolvedValue({ thread: saved });
  client.hydrateThreadHistory.mockImplementation(async row => ({
    thread: { ...row, turns: [turn("saved", "completed")] }, history: { older: "page" },
  }));
  const { result } = renderHook(() => useThreadController({ ...props, getProjectFolders: projectFolders && (() => projectFolders) }));
  return { ...context, result, saved };
}

it("uses configured folders for the local permission hint without resuming", async () => {
  const projectFolders = ["C:/work", "D:/notes"];
  const { result, client, saved } = dormant(projectFolders);
  vi.mocked(invoke).mockResolvedValueOnce(summary);
  await act(async () => { expect(await result.current.openThread(saved.id)).toBe(true); });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("read_saved_thread_summary", { threadId: saved.id, projectFolders });
  expect(client.resumeThread).not.toHaveBeenCalled();
});

it("shares confirmed permissions from one cold activation, ignoring the saved display hint", async () => {
  const { result, client, saved } = dormant();
  vi.mocked(invoke).mockResolvedValueOnce(summary);
  await act(async () => { await result.current.openThread(saved.id); });
  await act(async () => {
    const [main, side] = await Promise.all([result.current.ensureActiveThread(), result.current.ensureActiveThread()]);
    expect(side.permissions).toEqual(main.permissions);
    expect(side.permissions).toMatchObject({
      activePermissionProfile: { id: ":read-only" }, approvalPolicy: "on-request", approvalsReviewer: "user",
    });
  });
  expect(client.resumeThread).toHaveBeenCalledOnce();
});

it("reads persisted turns without subscribing and activates once on the first send", async () => {
  const { result, dispatch, client, saved } = dormant();
  vi.mocked(invoke).mockResolvedValueOnce(summary);
  await act(async () => { expect(await result.current.openThread(saved.id)).toBe(true); });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("read_saved_thread_summary", { threadId: saved.id });
  const state = dispatch.mock.calls.reduce((state, [action]) => agentSessionReducer(state, action), initialAgentSessionState);
  expect(state.savedPermission).toBe("full");
  expect(state.tokenUsage).toEqual(summary.tokenUsage);
  expect(client.readThread).toHaveBeenCalledWith({ threadId: saved.id, includeTurns: false });
  expect(client.resumeThread).not.toHaveBeenCalled();
  expect(result.current.hasMainThread(saved.id)).toBe(false);
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: "loadThread", thread: expect.objectContaining({ turns: [turn("saved", "completed")] }),
    history: { older: "page" },
  }));
  dispatch.mockClear();
  await act(async () => { expect(await result.current.send("continue")).toBe(true); });
  expect(client.resumeThread).toHaveBeenCalledExactlyOnceWith({ threadId: saved.id, excludeTurns: true });
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: "updateThread", permissions: expect.objectContaining({ approvalPolicy: "on-request" }),
  }));
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread" }));
  expect(result.current.hasMainThread(saved.id)).toBe(true);
  expect(client.startTurn).toHaveBeenCalledOnce();
});

it("recovers usage when a warm resume provides permissions but no token notification", async () => {
  const { result, dispatch, saved, client } = dormant();
  client.readThread.mockResolvedValueOnce({ thread: thread(saved.id) });
  vi.mocked(invoke).mockResolvedValueOnce(summary);
  await act(async () => { expect(await result.current.openThread(saved.id)).toBe(true); });
  const state = dispatch.mock.calls.reduce((state, [action]) => agentSessionReducer(state, action), initialAgentSessionState);
  expect(state.tokenUsage).toEqual(summary.tokenUsage);
  expect(state.savedPermission).toBeUndefined();
  expect(state.threadSettings?.approvalPolicy).toBe("on-request");
  expect(client.resumeThread).toHaveBeenCalledOnce();
});

it("opens history independently of a stalled local summary read and ignores it after reset", async () => {
  const { result, dispatch, saved } = dormant();
  let finish!: (value: typeof summary) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { expect(await result.current.openThread(saved.id)).toBe(true); });
  expect(result.current.currentThreadId()).toBe(saved.id);
  act(() => result.current.reset());
  await act(async () => { finish(summary); });
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "savedThreadSummary" }));
});

it("keeps local reading available when the permission index is unavailable", async () => {
  const { result, client, saved, props } = dormant();
  vi.mocked(invoke).mockRejectedValueOnce(new Error("index busy"));
  await act(async () => { expect(await result.current.openThread(saved.id)).toBe(true); });
  expect(client.resumeThread).not.toHaveBeenCalled();
  expect(props.onRuntimeLog).toHaveBeenCalledWith(expect.stringContaining("权限"));
});

it("does not subscribe or detach while reading or leaving a cold conversation", async () => {
  const { result, client, saved } = dormant();
  await act(async () => {
    await result.current.openThread(saved.id);
    result.current.startNewTask();
  });
  expect(client.resumeThread).not.toHaveBeenCalled();
  expect(client.unsubscribeThread).not.toHaveBeenCalled();
});

it("keeps the current history on read failure without trying to launch the agent", async () => {
  const { result, client, saved, props } = dormant();
  await act(async () => { await result.current.openThread(saved.id); });
  client.readThread.mockResolvedValueOnce({ thread: { ...saved, id: "thread-b" } });
  client.hydrateThreadHistory.mockRejectedValueOnce(new Error("history unavailable"));
  await act(async () => { expect(await result.current.openThread("thread-b")).toBe(false); });
  expect(result.current.currentThreadId()).toBe(saved.id);
  expect(props.setError).toHaveBeenCalledWith("history unavailable");
  expect(client.resumeThread).not.toHaveBeenCalled();
});

it("keeps history after failed activation and refuses a different thread before retrying", async () => {
  const { result, client, dispatch, saved } = dormant();
  await act(async () => { await result.current.openThread(saved.id); });
  dispatch.mockClear();
  client.resumeThread.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { expect(await result.current.send("try")).toBe(false); });
  const original = client.resumeThread.getMockImplementation()!;
  client.resumeThread.mockImplementationOnce(() => original({ threadId: "thread-b" }));
  await act(async () => { expect(await result.current.send("try")).toBe(false); });
  expect(result.current.currentThreadId()).toBe(saved.id);
  expect(client.startTurn).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread" }));
  await act(async () => { expect(await result.current.send("retry")).toBe(true); });
  expect(client.startTurn).toHaveBeenCalledOnce();
});

it("rejects another conversation or a side chat before fetching any messages", async () => {
  const { result, client, saved } = dormant();
  client.readThread.mockResolvedValueOnce({ thread: { ...saved, id: "thread-b" } })
    .mockResolvedValueOnce({ thread: { ...saved, threadSource: "xizhou-side-chat" } });
  await act(async () => {
    expect(await result.current.openThread(saved.id)).toBe(false);
    expect(await result.current.openThread(saved.id)).toBe(false);
  });
  expect(client.hydrateThreadHistory).not.toHaveBeenCalled();
  expect(client.resumeThread).not.toHaveBeenCalled();
  expect(client.unsubscribeThread).not.toHaveBeenCalled();
});

it("does not launch an agent until resuming a saved queue, and retains it on failure", async () => {
  const { result, props, client, saved } = dormant();
  client.listQueuedSubmissions.mockResolvedValue({ data: [{
    id: "server-1", clientUserMessageId: "queued-1", responsesapiClientMetadata: null,
    input: [{ type: "text", text: "queued", text_elements: [] }],
  }], nextCursor: null });
  await act(async () => { await result.current.openThread(saved.id); });
  await waitFor(() => expect(result.current.queuedTurns).toHaveLength(1));
  expect(client.resumeThread).not.toHaveBeenCalled();
  client.resumeThread.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { expect(await result.current.resumeQueued()).toBe(false); });
  expect(props.setError).toHaveBeenCalledWith(expect.stringContaining("offline"));
  expect(result.current.queuedTurns).toHaveLength(1);
  expect(client.startQueuedSubmission).not.toHaveBeenCalled();
  await act(async () => { expect(await result.current.resumeQueued()).toBe(true); });
  expect(client.startQueuedSubmission).toHaveBeenCalledExactlyOnceWith({ threadId: saved.id, queuedSubmissionId: "server-1" });
});

it.each(["leave", "reset"])("shares activation and ignores a late result after %s", async action => {
  const { result, client, saved } = dormant();
  await act(async () => { await result.current.openThread(saved.id); });
  const original = client.resumeThread.getMockImplementation()!;
  let release!: () => void;
  client.resumeThread.mockImplementationOnce(params => new Promise(resolve => {
    release = () => resolve(original(params));
  }));
  let pending!: Promise<unknown>;
  await act(async () => {
    pending = Promise.allSettled([result.current.ensureActiveThread(), result.current.ensureActiveThread()]);
  });
  expect(client.resumeThread).toHaveBeenCalledOnce();
  act(() => action === "reset" ? result.current.reset() : result.current.startNewTask());
  await act(async () => {
    release();
    expect(await pending).toEqual([expect.objectContaining({ status: "rejected" }), expect.objectContaining({ status: "rejected" })]);
  });
  if (action === "reset") expect(client.unsubscribeThread).not.toHaveBeenCalled();
  else expect(client.unsubscribeThread).toHaveBeenCalledExactlyOnceWith({ threadId: saved.id });
  expect(result.current.hasMainThread(saved.id)).toBe(false);
  expect(result.current.currentThreadId()).toBeNull();
});
