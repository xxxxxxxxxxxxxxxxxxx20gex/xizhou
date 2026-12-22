// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppServerClient, RpcResponseError } from "./appServerClient";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import { useNativeQueue } from "./useNativeQueue";
import { watchActivity } from "../../plugins/workspaceActivity";

afterEach(cleanup);
const input = { text: "keep me", mentions: [], skills: [], collaborationMode: "default" as const };

function setup() {
  let finishAdd!: () => void;
  let data: ThreadQueueListResponse["data"] = [];
  const client = {
    listQueuedSubmissions: vi.fn(async (): Promise<ThreadQueueListResponse> => ({ data, nextCursor: null })),
    addQueuedSubmission: vi.fn((params: { clientUserMessageId: string }) => new Promise((resolve) => {
      finishAdd = () => {
        const item = { id: "native", responsesapiClientMetadata: null, clientUserMessageId: params.clientUserMessageId, input: [{ type: "text" as const, text: input.text, text_elements: [] }] };
        data = [item]; resolve({ queuedSubmission: item });
      };
    })),
    deleteQueuedSubmission: vi.fn(async () => { data = []; return { deleted: true }; }),
    startQueuedSubmission: vi.fn(async () => ({})),
  };
  const setError = vi.fn();
  const ensureConnected = async () => client as unknown as AppServerClient;
  const hook = renderHook((codexHome: string) => useNativeQueue({
    codexHome, ensureConnected, ensureActiveThread: async () => ({ client: await ensureConnected(), threadId: "t" }), reportError: setError,
  }), { initialProps: "home-a" });
  return { ...hook, client, setError, finishAdd: () => finishAdd() };
}

it("reads the complete queue before replacing the snapshot and rejects a stuck cursor", async () => {
  const { result, client } = setup();
  const row = (id: string) => ({ id, clientUserMessageId: id, responsesapiClientMetadata: null, input: [] });
  client.listQueuedSubmissions
    .mockResolvedValueOnce({ data: [row("a")], nextCursor: "next" })
    .mockResolvedValueOnce({ data: [row("b")], nextCursor: null });
  await act(async () => result.current.refresh("t"));
  expect(result.current.get("t").map(item => item.id)).toEqual(["a", "b"]);
  expect(client.listQueuedSubmissions).toHaveBeenLastCalledWith({ threadId: "t", cursor: "next" });
  client.listQueuedSubmissions
    .mockResolvedValueOnce({ data: [row("c")], nextCursor: "stuck" })
    .mockResolvedValueOnce({ data: [row("d")], nextCursor: "stuck" });
  await act(async () => { await expect(result.current.refresh("t")).rejects.toThrow("队列分页"); });
  expect(result.current.get("t").map(item => item.id)).toEqual(["a", "b"]);
  expect(client.listQueuedSubmissions).toHaveBeenCalledTimes(4);
});

it("stops reading more queue pages on reset", async () => {
  const { result, client } = setup();
  let finish!: () => void;
  client.listQueuedSubmissions.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: [], nextCursor: "unused" });
  }));
  let pending!: Promise<void>;
  await act(async () => { pending = result.current.refresh("t"); });
  await act(async () => { result.current.clear(); finish(); await pending; });
  expect(client.listQueuedSubmissions).toHaveBeenCalledOnce();
});

it("reconciles an edited body by server content even with an unchanged client id", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  const row = result.current.get("t")[0];
  const next = { id: "native", clientUserMessageId: row.id, responsesapiClientMetadata: null,
    input: [{ type: "text" as const, text: "B2", text_elements: [] }] };
  const update = vi.fn().mockResolvedValue({ queuedSubmission: next });
  Object.assign(client, { updateQueuedSubmission: update });
  client.listQueuedSubmissions.mockResolvedValueOnce({ nextCursor: null, data: [next] });
  await act(async () => result.current.modify("t", { ...row, text: "B2" }));
  expect(update).toHaveBeenCalledWith({ threadId: "t", queuedSubmissionId: "native", input: next.input });
  expect(result.current.get("t")[0].text).toBe("B2");
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
  await act(async () => { await expect(result.current.modify("t", ["wrong"])).rejects.toThrow("变化"); });
});

it("restores a queued plugin as an extension and never turns its URI into a file", async () => {
  const { result, client } = setup();
  const plugin = { type: "mention" as const, name: "docs", path: "plugin://docs@xizhou-local" };
  client.listQueuedSubmissions.mockResolvedValueOnce({ nextCursor: null, data: [
    { id: "m", clientUserMessageId: "u", responsesapiClientMetadata: null, input: [plugin] },
  ] });
  await act(async () => { await result.current.refresh("t"); });
  expect(result.current.get("t")[0]).toMatchObject({ skills: [plugin], mentions: [] });
});

it("marks a plugin rejected before queue submission as recoverable without claiming an uncertain send", async () => {
  const client = new AppServerClient();
  const request = vi.spyOn(client, "request");
  vi.spyOn(client, "listQueuedSubmissions").mockResolvedValue({ data: [], nextCursor: null });
  const setError = vi.fn();
  const { result } = renderHook(() => useNativeQueue({ ensureConnected: async () => client, ensureActiveThread: vi.fn(), reportError: setError }));
  const message = { ...input, skills: [{ type: "mention" as const, name: "removed", path: "plugin://removed@xizhou-local" }] };
  await act(async () => { result.current.add("t", message); });
  expect(request).not.toHaveBeenCalled();
  expect(result.current.get("t")[0]).toMatchObject({ ...message, addFailure: "rejected" });
  expect(setError).toHaveBeenCalledWith("t", expect.stringContaining("入队失败，可恢复编辑"));
});

it("retains an unconfirmed add across snapshots without resending, then reconciles by client id", async () => {
  const { result, client } = setup();
  client.addQueuedSubmission.mockRejectedValueOnce(new Error("timeout"));
  const message = { ...input, images: [{ name: "image", path: "C:/image.png" }] };
  await act(async () => { result.current.add("t", message); });
  const pending = result.current.get("t")[0];
  expect(pending).toMatchObject({ ...message, addFailure: "unknown" });
  await act(async () => { expect(await result.current.start("t")).toBe(false); });
  expect(client.startQueuedSubmission).not.toHaveBeenCalled();
  client.listQueuedSubmissions.mockResolvedValueOnce({ data: [{ id: "server", responsesapiClientMetadata: null, clientUserMessageId: pending.id, input: [] }], nextCursor: null });
  await act(() => result.current.refresh("t"));
  expect(result.current.get("t")).toEqual([{ ...message, id: pending.id, serverId: "server" }]);
});

it("waits for add acknowledgement before cancelling and keeps pending input across snapshots", async () => {
  const receive = vi.fn();
  const stop = watchActivity(["undo"], receive);
  const { result, client, finishAdd } = setup();
  await act(async () => { expect(result.current.add("t", input)).toBe(true); });
  const id = result.current.get("t")[0].id;
  await act(async () => { await result.current.refresh("t"); });
  expect(result.current.get("t")).toHaveLength(1);
  let cancel!: Promise<void>;
  act(() => { cancel = result.current.remove("t", id); });
  expect(result.current.get("t")).toHaveLength(1);
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
  expect(receive).not.toHaveBeenCalled();
  await act(async () => { finishAdd(); await cancel; });
  stop();
  expect(receive).toHaveBeenCalledExactlyOnceWith("undo");
  expect(client.deleteQueuedSubmission).toHaveBeenCalledWith({ threadId: "t", queuedSubmissionId: "native" });
  expect(result.current.get("t")).toEqual([]);
});

it("retains the queued input when deletion fails and allows retry", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  const id = result.current.get("t")[0].id;
  client.deleteQueuedSubmission.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await expect(result.current.remove("t", id)).rejects.toThrow("offline"); });
  expect(result.current.get("t")[0].text).toBe(input.text);
  await act(async () => { await result.current.remove("t", id); });
  expect(result.current.get("t")).toEqual([]);
});

it("does not claim successful cancellation when Core reports the item already left the queue", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  client.deleteQueuedSubmission.mockResolvedValueOnce({ deleted: false });
  await act(async () => { await expect(result.current.remove("t", result.current.get("t")[0].id)).rejects.toThrow("可能已开始执行"); });
});

it("ignores add responses after reset and never deletes on the new runtime", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  let cancel!: Promise<void>;
  act(() => { cancel = result.current.remove("t", result.current.get("t")[0].id); result.current.clear(); });
  await act(async () => { finishAdd(); await expect(cancel).rejects.toThrow("Runtime 已重置"); });
  expect(result.current.get("t")).toEqual([]);
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
});

it("invalidates a thread when it is cleared while add is pending", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("closed-thread", input); });
  act(() => result.current.clearThread("closed-thread"));
  await act(async () => { finishAdd(); });
  expect(result.current.get("closed-thread")).toEqual([]);
  expect(client.listQueuedSubmissions).not.toHaveBeenCalledWith({ threadId: "closed-thread" });
});

it("keeps a failed native start visible and prevents duplicate start requests", async () => {
  const { result, client, finishAdd, setError } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  let fail!: (error: Error) => void;
  client.startQueuedSubmission.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  let first!: Promise<boolean>;
  act(() => { first = result.current.start("t"); });
  await waitFor(() => expect(client.startQueuedSubmission).toHaveBeenCalledOnce());
  await act(async () => { expect(await result.current.start("t")).toBe(false); fail(new Error("busy")); expect(await first).toBe(false); });
  expect(result.current.get("t")).toHaveLength(1);
  expect(setError).toHaveBeenCalledWith("t", expect.stringContaining("busy"));
});
it("allows local recovery after rejection without deleting anything on the server", async () => {
  const { result, client } = setup();
  client.addQueuedSubmission.mockRejectedValueOnce(new RpcResponseError("busy"));
  await act(async () => { result.current.add("t", input); });
  const failed = result.current.get("t")[0];
  expect(failed).toMatchObject({ ...input, addFailure: "rejected" });
  await act(() => result.current.remove("t", failed.id));
  expect(client.deleteQueuedSubmission).not.toHaveBeenCalled();
  expect(result.current.get("t")).toEqual([]);
});
it("keeps a pending local copy on disconnect but never carries it to another home", async () => {
  const { result, rerender, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  act(() => result.current.clear(true));
  rerender("");
  await act(async () => { finishAdd(); });
  rerender("home-a");
  act(() => result.current.clearThread("t", true));
  expect(result.current.get("t")[0]).toMatchObject({ ...input, addFailure: "unknown" });
  rerender("home-b");
  expect(result.current.get("t")).toEqual([]);
});

it("keeps a reopened queue independent of a late start and its cleanup", async () => {
  const { result, client, finishAdd, setError } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  let failOld!: (error: Error) => void;
  let finishNew!: () => void;
  client.startQueuedSubmission
    .mockImplementationOnce(() => new Promise((_, reject) => { failOld = reject; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = () => resolve({}); }));
  let old!: Promise<boolean>, current!: Promise<boolean>;
  await act(async () => { old = result.current.start("t"); });
  act(() => result.current.clearThread("t"));
  await act(() => result.current.refresh("t"));
  await act(async () => { current = result.current.start("t"); });
  expect(client.startQueuedSubmission).toHaveBeenCalledTimes(2);
  await act(async () => {
    failOld(new Error("closed"));
    expect(await old).toBe(false);
    expect(await result.current.start("t")).toBe(false);
    finishNew();
    expect(await current).toBe(true);
  });
  expect(setError).not.toHaveBeenCalled();
  expect(client.startQueuedSubmission).toHaveBeenCalledTimes(2);
});

it("ignores a late queue read failure after close but surfaces an active failure", async () => {
  const { result, client } = setup();
  let fail!: (error: Error) => void;
  let old!: Promise<void>;
  client.listQueuedSubmissions.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  await act(async () => { old = result.current.refresh("t"); });
  act(() => result.current.clearThread("t"));
  await act(async () => {
    fail(Error("stale"));
    await expect(old).resolves.toBeUndefined();
    client.listQueuedSubmissions.mockRejectedValueOnce(Error("offline"));
    await expect(result.current.refresh("t")).rejects.toThrow("offline");
  });
});

it("does not report a stale edit as saved after a session closes", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  let finish!: () => void;
  Object.assign(client, { updateQueuedSubmission: () => new Promise<void>(resolve => { finish = resolve; }) });
  let save!: Promise<void>;
  await act(async () => { save = result.current.modify("t", result.current.get("t")[0]); });
  act(() => result.current.clearThread("t"));
  await act(async () => {
    finish();
    await expect(save).rejects.toThrow("重置");
  });
  expect(result.current.get("t")).toEqual([]);
});

it("does not publish new queue state on an empty history open or unchanged snapshot", async () => {
  const { result, client } = setup();
  const empty = result.current.queuedTurns;
  await act(() => result.current.refresh("t"));
  expect(result.current.queuedTurns).toBe(empty);
  client.listQueuedSubmissions.mockResolvedValue({ nextCursor: null, data: [
    { id: "m", clientUserMessageId: "u", responsesapiClientMetadata: null,
      input: [{ type: "text", text: "draft", text_elements: [] }] },
  ] });
  await act(() => result.current.refresh("t"));
  const snapshot = result.current.queuedTurns;
  await act(() => result.current.refresh("t"));
  expect(result.current.queuedTurns).toBe(snapshot);
});

it("coalesces queue notifications and waits for the latest snapshot before closing an edit", async () => {
  const { result, client, finishAdd } = setup();
  await act(async () => { result.current.add("t", input); });
  await act(async () => { finishAdd(); });
  const item = result.current.get("t")[0];
  const edited = { id: "native", clientUserMessageId: item.id, responsesapiClientMetadata: null,
    input: [{ type: "text" as const, text: "updated", text_elements: [] }] };
  Object.assign(client, { updateQueuedSubmission: vi.fn().mockResolvedValue({ queuedSubmission: edited }) });
  let finishRead!: () => void;
  client.listQueuedSubmissions.mockClear()
    .mockImplementationOnce(() => new Promise(resolve => { finishRead = () => resolve({ data: [], nextCursor: null }); }))
    .mockResolvedValueOnce({ data: [edited], nextCursor: null });
  const saved = vi.fn();
  let refresh!: Promise<void>, save!: Promise<void>;
  await act(async () => { refresh = result.current.refresh("t"); });
  await act(async () => {
    void result.current.refresh("t");
    save = result.current.modify("t", { ...item, text: "updated" }).then(saved);
  });
  expect(saved).not.toHaveBeenCalled();
  expect(result.current.get("t")[0].text).toBe(input.text);
  await act(async () => { finishRead(); await Promise.all([save, refresh]); });
  expect(client.listQueuedSubmissions).toHaveBeenCalledTimes(2);
  expect(result.current.get("t")[0].text).toBe("updated");
  expect(saved).toHaveBeenCalledOnce();
});

it("keeps attachment identity across snapshots but publishes a changed attachment", async () => {
  const { result, client } = setup();
  const snapshot = (path: string) => ({ nextCursor: null, data: [
    { id: "m", clientUserMessageId: "u", responsesapiClientMetadata: null, input: [{ type: "localImage" as const, path }] },
  ] });
  client.listQueuedSubmissions.mockResolvedValue(snapshot("C:/a.png"));
  await act(() => result.current.refresh("t"));
  const rows = result.current.queuedTurns;
  await act(() => result.current.refresh("t"));
  expect(result.current.queuedTurns).toBe(rows);
  client.listQueuedSubmissions.mockResolvedValueOnce(snapshot("C:/b.png"));
  await act(() => result.current.refresh("t"));
  expect(result.current.get("t")[0].images?.[0].path).toBe("C:/b.png");
});
