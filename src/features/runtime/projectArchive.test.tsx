// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setup, thread } from "./threadControllerFixtures";
import { useThreadController } from "./useThreadController";
import { PINNED_THREAD_SECTION_ID } from "./threadSection";
import { SIDE_CHAT_SOURCE } from "./threadSource";

afterEach(cleanup);

function fixture() {
  const { client, props, running } = setup();
  const archive = vi.fn<() => Promise<object>>(async () => ({}));
  Object.assign(client, { archiveThread: archive });
  const { result } = renderHook(() => useThreadController({ ...props, settingsReady: false }));
  return { result, client, props, running, archive };
}

it("previews all project folders across pages and skips pinned, unrelated, queued and active sessions", async () => {
  const { result, client, archive, running } = fixture();
  await act(async () => {
    await result.current.openThread("thread-a");
    await result.current.send("active");
    expect(result.current.queue("pending")).toBe(true);
  });
  running.delete("thread-a");
  running.add("running");
  const folders = ["C:/work", "D:/design"];
  client.listThreads.mockClear().mockResolvedValueOnce({
    data: [
      thread("first"), thread("thread-a"), thread("running"),
      thread("unrelated", { cwd: "C:/work/sub" }),
      thread("side", { threadSource: SIDE_CHAT_SOURCE }),
      thread("pinned", { section: { id: PINNED_THREAD_SECTION_ID, name: "置顶", appearance: null } }),
      thread("active", { status: { type: "active", activeFlags: [] } }),
    ], nextCursor: "older",
  }).mockResolvedValueOnce({
    data: [thread("first"), thread("second", { cwd: "d:\\DESIGN" }), thread("later")], nextCursor: null,
  });
  const plan = await result.current.prepareProjectArchive(folders, new AbortController().signal);
  expect(client.listThreads).toHaveBeenLastCalledWith({ cwd: folders, projectId: null, cursor: "older", archived: false, limit: 100 });
  expect(plan).toMatchObject({ count: 3, more: false });
  expect(archive).not.toHaveBeenCalled();
  running.add("later");
  const progress = vi.fn();
  await act(async () => { expect(await plan.run(progress)).toEqual({ done: 2, error: "" }); });
  expect(progress.mock.calls).toEqual([[1], [2]]);
  expect(archive.mock.calls).toEqual([[{ threadId: "first" }], [{ threadId: "second" }]]);
});

it("limits large batches, ignores cancelled previews and stops between archive calls", async () => {
  const { result, client, archive } = fixture();
  const signal = new AbortController();
  client.listThreads.mockResolvedValueOnce({
    data: Array.from({ length: 100 }, (_, id) => thread(String(id))), nextCursor: "next",
  });
  const plan = await result.current.prepareProjectArchive(["C:/work"], signal.signal);
  expect(plan).toMatchObject({ count: 100, more: true });
  signal.abort();
  await act(async () => { expect((await plan.run(vi.fn())).done).toBe(0); });
  expect(archive).not.toHaveBeenCalled();
  const stop = new AbortController();
  const next = await result.current.prepareProjectArchive(["C:/work"], stop.signal);
  await act(async () => { expect((await next.run(() => stop.abort())).done).toBe(1); });
  expect(archive).toHaveBeenCalledOnce();
});

it("reports partial results and does not continue or retry after a failed archive", async () => {
  const { result, archive } = fixture();
  const plan = await result.current.prepareProjectArchive(["C:/work"], new AbortController().signal);
  archive.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("archive failed"));
  await act(async () => { expect(await plan.run(vi.fn())).toEqual({ done: 1, error: "archive failed" }); });
  expect(archive).toHaveBeenCalledTimes(2);
  expect(result.current.threadActionId).toBeNull();
});

it("keeps other projects out of a shared folder archive, including a detached native cwd", async () => {
  const { result, client, archive } = fixture();
  const mine = thread("mine", { projectId: "a", cwd: "D:/detached" });
  const other = thread("other", { projectId: "b" });
  const legacy = thread("legacy");
  client.listThreads.mockResolvedValueOnce({ data: [mine, other], nextCursor: null })
    .mockResolvedValueOnce({ data: [other, legacy], nextCursor: null });
  const plan = await result.current.prepareProjectArchive(["C:/work"], new AbortController().signal, "a");
  expect(client.listThreads).toHaveBeenNthCalledWith(1, { projectId: "a", cursor: null, archived: false, limit: 100 });
  expect(client.listThreads).toHaveBeenNthCalledWith(2, { projectId: null, cwd: ["C:/work"], cursor: null, archived: false, limit: 100 });
  expect(plan.count).toBe(2);
  await act(async () => { await plan.run(vi.fn()); });
  expect(archive.mock.calls).toEqual([[{ threadId: "mine" }], [{ threadId: "legacy" }]]);
});
