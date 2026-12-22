// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setup } from "./threadControllerFixtures";
import { useThreadController } from "./useThreadController";

afterEach(cleanup);

it.each(["other", "side"] as const)("rejects a %s resume result without replacing or detaching the current session", async kind => {
  const { props, client, dispatch } = setup();
  const { result } = renderHook(() => useThreadController(props));
  await act(async () => { await result.current.openThread("thread-a"); });
  const response = await client.resumeThread({ threadId: kind === "other" ? "thread-a" : "thread-b" });
  if (kind === "side") response.thread = { ...response.thread, ephemeral: true, threadSource: "xizhou-side-chat" };
  client.resumeThread.mockResolvedValueOnce(response);
  dispatch.mockClear();
  await act(async () => { expect(await result.current.openThread("thread-b")).toBe(false); });
  expect(props.setError).toHaveBeenLastCalledWith(expect.stringContaining("不匹配"));
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "loadThread" }));
  expect(client.unsubscribeThread).not.toHaveBeenCalled();
  expect(result.current.openingThreadId).toBeNull();
  await act(async () => { expect(await result.current.openThread("thread-b")).toBe(true); });
});

it.each(["steer", "review"] as const)("does not let a stale %s release a newer open after reset", async action => {
  const { props, client, dispatch } = setup();
  const { result } = renderHook(() => useThreadController(props));
  let reject!: (error: Error) => void;
  const delayed = () => new Promise<never>((_, fail) => { reject = fail; });
  client.steerTurn.mockImplementationOnce(delayed);
  client.startReview.mockImplementationOnce(delayed);
  let pending!: Promise<boolean>;
  await act(async () => {
    await result.current.openThread("thread-a");
    if (action === "steer") await result.current.send("initial");
    pending = action === "steer" ? result.current.steer("extra") : result.current.startReview({ type: "uncommittedChanges" });
  });
  const response = await client.resumeThread({ threadId: "thread-b" });
  let finish!: () => void;
  client.resumeThread.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(response); }));
  let opening!: Promise<boolean>;
  await act(async () => {
    result.current.reset();
    props.markThreadStopped("thread-a");
    opening = result.current.openThread("thread-b");
  });
  dispatch.mockClear();
  props.setError.mockClear();
  await act(async () => { reject(new Error("stale")); expect(await pending).toBe(false); });
  expect(props.setError).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  await act(async () => {
    expect(await result.current.openThread("thread-a")).toBe(false);
    finish();
    expect(await opening).toBe(true);
    expect(await result.current.openThread("thread-a")).toBe(true);
  });
});

it("ignores a successful review reply from the previous runtime even after reopening the same thread", async () => {
  const { client, props, dispatch } = setup();
  const { result } = renderHook(() => useThreadController(props));
  const response = await client.startReview({ threadId: "thread-a" });
  let finish!: () => void;
  client.startReview.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(response); }));
  let pending!: Promise<boolean>;
  await act(async () => {
    await result.current.openThread("thread-a");
    pending = result.current.startReview({ type: "uncommittedChanges" });
  });
  await act(async () => { result.current.reset(); await result.current.openThread("thread-a"); });
  dispatch.mockClear();
  await act(async () => { finish(); expect(await pending).toBe(false); });
  expect(props.markThreadRunning).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

it("does not close a new side chat on a deletion acknowledgement from before reset", async () => {
  const { client, props } = setup();
  const onThreadDeleted = vi.fn();
  const { result } = renderHook(() => useThreadController({ ...props, onThreadDeleted }));
  let finish!: () => void;
  client.deleteThread.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({}); }));
  let pending!: Promise<boolean>;
  await act(async () => { pending = result.current.deleteThread("thread-a"); });
  act(() => result.current.reset());
  await act(async () => { finish(); expect(await pending).toBe(false); });
  expect(onThreadDeleted).not.toHaveBeenCalled();
});

it.each(["unsubscribe", "queue"] as const)("keeps send feedback visible after a background %s error", async source => {
  const { client, props } = setup();
  const { result } = renderHook(() => useThreadController(props));
  await act(async () => { await result.current.openThread("thread-a"); });
  let reject!: (error: Error) => void;
  const delayed = () => new Promise<never>((_, fail) => { reject = fail; });
  if (source === "unsubscribe") client.unsubscribeThread.mockImplementationOnce(delayed);
  await act(async () => { await result.current.openThread("thread-b"); });
  if (source === "queue") {
    client.listQueuedSubmissions.mockImplementationOnce(delayed);
    await act(async () => result.current.onThreadQueueChanged({ threadId: "thread-a" }));
  }
  client.startTurn.mockRejectedValueOnce(new Error("timeout"));
  await act(async () => { expect(await result.current.send("new")).toBe(false); });
  await act(async () => { reject(new Error("private detail")); });
  expect(props.setError).toHaveBeenLastCalledWith(expect.stringContaining("发送结果待核对"));
  if (source === "unsubscribe") expect(result.current.hasMainThread("thread-a")).toBe(true);
  expect(props.onRuntimeLog).toHaveBeenCalledWith(expect.stringContaining(source === "unsubscribe" ? "退订" : "队列"));
  expect(props.onRuntimeLog).not.toHaveBeenCalledWith(expect.stringContaining("private detail"));
});
