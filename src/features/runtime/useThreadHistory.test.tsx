// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useThreadHistory } from "./useThreadHistory";
import type { AppServerClient } from "./appServerClient";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

function setup() {
  const receipt = { revision: "a", firstUnread: { type: "turn" as const, turnId: "1" } };
  const page = { data: [{ id: "t", name: "old", section: null }], readStates: { t: receipt }, nextCursor: null };
  const listThreads = vi.fn().mockResolvedValue(page);
  const updateReadState = vi.fn();
  const dispatch = vi.fn();
  const client = { listThreads, updateReadState } as unknown as AppServerClient;
  const { result } = renderHook(() => useThreadHistory({ ensureConnected: async () => client, currentThreadId: () => "t", dispatch, enabled: false }));
  return { result, page, receipt, listThreads, updateReadState, dispatch };
}

it("restores existing forks in one batch and reuses the origins on refresh and pagination", async () => {
  const { result, listThreads, dispatch } = setup();
  const row = (id: string) => ({ id, path: id + ".jsonl", name: "same", forkedFromId: null });
  const data = [row("t"), row("child"), row("parent"), row("other"), { ...row("side"), ephemeral: true }];
  listThreads.mockResolvedValue({ data, nextCursor: "next" });
  vi.mocked(invoke).mockResolvedValueOnce({ t: "child", child: "parent", parent: null, other: null });
  await act(async () => { await result.current.refresh(); await result.current.refresh(); await result.current.loadMore(); });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("read_saved_thread_forks", { threadIds: ["t", "child", "parent", "other"] });
  expect(result.current.threads.map(t => t.forkedFromId)).toEqual(["child", "parent", null, null]);
  expect(dispatch).toHaveBeenLastCalledWith({ type: "updateThread", thread: { ...row("t"), forkedFromId: "child" } });
  act(() => result.current.resetHistory());
  vi.mocked(invoke).mockResolvedValueOnce({ t: null, child: null, parent: null, other: null });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.threads.every(t => !t.forkedFromId)).toBe(true);
});

it("keeps the page usable on a missing index and accepts a later thread/read without reordering", async () => {
  const { result, listThreads } = setup();
  listThreads.mockResolvedValue({ data: [{ id: "p" }, { id: "t", path: "t.jsonl", forkedFromId: null }], nextCursor: null });
  vi.mocked(invoke).mockRejectedValueOnce(new Error("unavailable"));
  await act(async () => { await result.current.refresh(); });
  expect(result.current.error).toBe("");
  act(() => result.current.onThreadOpened({ id: "t", forkedFromId: "p" } as Thread));
  expect(result.current.threads).toMatchObject([{ id: "p" }, { id: "t", forkedFromId: "p" }]);
  await act(async () => { await result.current.refresh(); });
  expect(invoke).toHaveBeenCalledOnce();
  expect(result.current.threads[1].forkedFromId).toBe("p");
});

it("discards a late fork lookup on a home switch before it can populate the next page", async () => {
  const { result, listThreads } = setup();
  const row = { id: "t", path: "t.jsonl", forkedFromId: null };
  listThreads.mockResolvedValue({ data: [row], nextCursor: null });
  let finish!: (origins: Record<string, string>) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { void result.current.refresh(); });
  expect(invoke).toHaveBeenCalledOnce();
  await act(async () => { result.current.resetHistory(); finish({ t: "old-parent" }); });
  expect(result.current.threads).toEqual([]);
  vi.mocked(invoke).mockResolvedValueOnce({ t: null });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.threads).toEqual([row]);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("preserves a live fork and removal while saved origins are loading", async () => {
  const { result, listThreads } = setup();
  const row = { id: "t", path: "t.jsonl", forkedFromId: null } as Thread;
  act(() => result.current.upsert(row));
  listThreads.mockResolvedValue({ data: [row, { ...row, id: "removed" }], nextCursor: null });
  let finish!: (origins: Record<string, string | null>) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { void result.current.refresh(); });
  expect(invoke).toHaveBeenCalledExactlyOnceWith("read_saved_thread_forks", { threadIds: ["t", "removed"] });
  await act(async () => {
    result.current.upsert({ ...row, forkedFromId: "parent" });
    result.current.remove("removed");
    result.current.rename("t", "new");
    finish({ t: null, removed: "parent" });
  });
  expect(result.current.threads).toMatchObject([{ id: "t", forkedFromId: "parent", name: "new" }]);
});

it("keeps the same main conversation boundary as search and notification returns", async () => {
  const { result, page, listThreads } = setup();
  listThreads.mockResolvedValueOnce({ ...page, data: [...page.data,
    { id: "child", attachedToThreadId: "t" }, { id: "worker", source: { subAgent: "review" } },
    { id: "plugin", threadSource: "xizhou-plugin" }, { id: "side", threadSource: "xizhou-side-chat" },
    { id: "temp", ephemeral: true }, { id: "fork", forkedFromId: "t" },
  ] });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.threads.map(thread => thread.id)).toEqual(["t", "fork"]);
});

it("preserves both lists when a side-chat status arrives and merges pending rows on load", async () => {
  const { result, listThreads } = setup();
  await act(async () => { await result.current.refresh(); });
  listThreads.mockResolvedValueOnce({ data: [{ id: "archived" }], nextCursor: null });
  await act(async () => { result.current.showArchived(true); });
  const { activeThreads, threads } = result.current;
  act(() => result.current.updateStatus("side-chat", { type: "idle" }));
  expect(result.current.activeThreads).toBe(activeThreads);
  expect(result.current.threads).toBe(threads);
  act(() => result.current.updateStatus("t", { type: "idle" }));
  expect(result.current.activeThreads[0].status).toEqual({ type: "idle" });
  expect(result.current.threads).toBe(threads);
  listThreads.mockResolvedValueOnce({ data: [{ id: "new" }], nextCursor: null });
  await act(async () => {
    const loading = result.current.refresh();
    result.current.updateStatus("new", { type: "active", activeFlags: [] });
    await loading;
  });
  expect(result.current.threads[0].status.type).toBe("active");
});

it("drops rows and cursors on an offline switch, then loads the new home once", async () => {
  const listThreads = vi.fn().mockResolvedValueOnce({ data: [{ id: "old" }], nextCursor: "old-page" })
    .mockResolvedValue({ data: [{ id: "new" }], nextCursor: null });
  const ensureConnected = async () => ({ listThreads }) as unknown as AppServerClient;
  const props = { ensureConnected, currentThreadId: () => null, dispatch: vi.fn() };
  const { result, rerender } = renderHook((codexHome: string) => useThreadHistory({ ...props, codexHome }), { initialProps: "old-home" });
  await act(async () => {});
  expect(result.current.hasMore).toBe(true);
  rerender("");
  act(() => result.current.resetHistory());
  expect(result.current.threads).toEqual([]);
  expect(result.current.hasMore).toBe(false);
  expect(listThreads).toHaveBeenCalledOnce();
  await act(async () => { rerender("new-home"); });
  expect(listThreads).toHaveBeenCalledTimes(2);
  expect(listThreads).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: null, archived: false }));
  expect(result.current.threads).toEqual([{ id: "new" }]);
});

it.each(["listed", "off-page"])("keeps a newer %s unread received before refresh when a stale write finishes first", async scope => {
  const { result, page, listThreads, receipt, updateReadState } = setup();
  const threadId = "other";
  const row = { id: threadId, status: { type: "idle" } };
  const newer = { revision: "new", firstUnread: { type: "turn" as const, turnId: "2" } };
  listThreads.mockResolvedValueOnce({ data: [row], readStates: { [threadId]: receipt }, nextCursor: null });
  await act(async () => { await result.current.refresh(); });
  let finishWrite!: (value: unknown) => void;
  let finishPage!: (value: unknown) => void;
  updateReadState.mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve; }));
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
  await act(async () => {
    const writing = result.current.markRead(threadId, receipt, true);
    await Promise.resolve();
    result.current.onReadStateChanged({ threadId, readState: newer });
    const loading = result.current.refresh();
    await Promise.resolve();
    finishWrite({ readState: { firstUnread: null, revision: "old" } });
    await writing;
    finishPage(scope === "listed" ? { data: [row], readStates: { [threadId]: newer }, nextCursor: null }
      : { ...page, nextCursor: "more" });
    await loading;
  });
  expect(result.current.readStates.get(threadId)).toEqual(newer);
  expect(result.current.threads).toContainEqual(row);
});

it("keeps newer read notifications across delayed page and write responses", async () => {
  const { result, page, listThreads, receipt, updateReadState } = setup();
  await act(async () => { await result.current.refresh(); });
  let finishPage!: (value: unknown) => void;
  let finishWrite!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
  updateReadState.mockImplementationOnce(() => new Promise(resolve => { finishWrite = resolve; }));
  const newer = { revision: "c", firstUnread: { type: "threadStart" as const } };
  await act(async () => {
    const loading = result.current.refresh();
    const writing = result.current.markRead("t", receipt, true);
    await result.current.markRead("t", receipt, true);
    result.current.onReadStateChanged({ threadId: "t", readState: newer });
    result.current.onReadStateChanged({ threadId: "new-row", readState: newer });
    finishWrite({ readState: { firstUnread: null, revision: "b" } });
    await writing;
    finishPage({ ...page, data: [...page.data, { id: "new-row" }] });
    await loading;
  });
  expect(updateReadState).toHaveBeenCalledExactlyOnceWith({ threadId: "t", operation: { type: "read" }, expectedRevision: "a" });
  expect(result.current.readStates.get("t")).toEqual(newer);
  expect(result.current.readStates.get("new-row")).toEqual(newer);
});

it("keeps a successful retry after an earlier receipt was superseded before pagination", async () => {
  const { result, page, listThreads, receipt, updateReadState } = setup();
  const newer = { ...receipt, revision: "new" };
  const read = { revision: "read", firstUnread: null };
  await act(async () => { await result.current.refresh(); });
  let finish!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  updateReadState.mockResolvedValueOnce({ readState: { revision: "old", firstUnread: null } })
    .mockResolvedValueOnce({ readState: read });
  await act(async () => {
    const stale = result.current.markRead("t", receipt, true);
    result.current.onReadStateChanged({ threadId: "t", readState: newer });
    const loading = result.current.refresh();
    await stale;
    await result.current.markRead("t", newer, true);
    finish({ ...page, readStates: { t: newer } });
    await loading;
  });
  expect(result.current.readStates.get("t")).toEqual(read);
});

it.each(["a", "other"])("applies a write only to the revision it replaced in a delayed list (%s)", async revision => {
  const { result, page, listThreads, receipt, updateReadState } = setup();
  await act(async () => { await result.current.refresh(); });
  const read = { revision: "read", firstUnread: null };
  const listed = { ...receipt, revision };
  let finish!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  updateReadState.mockResolvedValueOnce({ readState: read });
  await act(async () => {
    const loading = result.current.refresh();
    await result.current.markRead("t", receipt, true);
    finish({ ...page, readStates: { t: listed } });
    await loading;
  });
  expect(result.current.readStates.get("t")).toEqual(revision === receipt.revision ? read : listed);
});

it("accepts a newly seen revision while a previous acknowledgement is in flight", async () => {
  const { result, receipt, updateReadState } = setup();
  await act(async () => { await result.current.refresh(); });
  const next = { revision: "next", firstUnread: { type: "turn" as const, turnId: "2" } };
  const read = { revision: "read", firstUnread: null };
  let finish!: (value: unknown) => void;
  updateReadState.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ readState: read });
  await act(async () => {
    const first = result.current.markRead("t", receipt, true);
    await Promise.resolve();
    result.current.onReadStateChanged({ threadId: "t", readState: next });
    const second = result.current.markRead("t", next, true);
    finish({ readState: { revision: "old", firstUnread: null } });
    await Promise.all([first, second]);
  });
  expect(updateReadState.mock.calls.map(([params]) => params.expectedRevision)).toEqual(["a", "next"]);
  expect(result.current.readStates.get("t")).toEqual(read);
});

it("does not restore an unread event overtaken by a successful write during pagination", async () => {
  const { result, receipt, page, listThreads, updateReadState } = setup();
  await act(async () => { await result.current.refresh(); });
  const read = { revision: "read", firstUnread: null };
  let finish!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  updateReadState.mockResolvedValueOnce({ readState: read });
  await act(async () => {
    const loading = result.current.refresh();
    result.current.onReadStateChanged({ threadId: "t", readState: receipt });
    await result.current.markRead("t", receipt, true);
    finish(page);
    await loading;
  });
  expect(result.current.readStates.get("t")).toEqual(read);
});

it("keeps receipts for the off-page active thread and ancestors but prunes discarded rows", async () => {
  const { result, receipt, listThreads } = setup();
  listThreads.mockResolvedValueOnce({ data: [{ id: "parent", name: "old" }], nextCursor: "next" })
    .mockResolvedValueOnce({ data: [{ id: "t" }, { id: "ancestor" }, { id: "discard" }],
      readStates: { t: receipt, ancestor: receipt, discard: receipt }, nextCursor: null })
    .mockResolvedValueOnce({ data: [{ id: "child", forkedFromId: "parent" }, { id: "parent", name: "new", forkedFromId: "ancestor" }], nextCursor: null });
  await act(async () => { await result.current.refresh(); await result.current.loadMore(); });
  const newer = { revision: "newer", firstUnread: null };
  await act(async () => {
    const refresh = result.current.refresh();
    result.current.onReadStateChanged({ threadId: "ancestor", readState: newer });
    await refresh;
  });
  expect(result.current.threads).toMatchObject([{ id: "t" }, { id: "child" }, { id: "parent", name: "new" }, { id: "ancestor" }]);
  expect(result.current.readStates).toEqual(new Map<string, typeof receipt | typeof newer>([["t", receipt], ["ancestor", newer]]));
  act(() => {
    for (const threadId of ["t", "child", "discard"]) result.current.onReadStateChanged({ threadId, readState: newer });
  });
  expect(result.current.readStates.get("t")).toEqual(newer);
  expect(result.current.readStates.get("child")).toEqual(newer);
  expect(result.current.readStates.has("discard")).toBe(false);
});

it("keeps pending rows across archive pages and partial refreshes, but removes resolved or missing rows", async () => {
  const { result, receipt, listThreads } = setup();
  const old = { id: "old", status: {type: "idle"} };
  const busy = { id: "busy", status: { type: "active", activeFlags: ["waitingOnApproval"] } };
  const recent = { data: [{ id: "t" }], nextCursor: "older" };
  listThreads.mockResolvedValueOnce(recent)
    .mockResolvedValueOnce({ data: [old, busy], readStates: { old: receipt }, nextCursor: null })
    .mockResolvedValueOnce({ data: [{ id: "archived" }], nextCursor: "more" })
    .mockResolvedValueOnce({ data: [{ id: "second" }], nextCursor: null })
    .mockResolvedValueOnce(recent).mockResolvedValueOnce(recent);
  await act(async () => { await result.current.refresh(); await result.current.loadMore(); });
  await act(async () => { result.current.showArchived(true); });
  await act(async () => { await result.current.loadMore(); });
  expect(result.current.threads.map(row => row.id)).toEqual(["archived", "second"]);
  expect(result.current.readStates.get("old")).toEqual(receipt);
  await act(async () => { result.current.showArchived(false); });
  expect(result.current.threads.map(row => row.id)).toEqual(["t", "old", "busy"]);
  act(() => result.current.onReadStateChanged({threadId: "old", readState: {revision: "b", firstUnread: null}}));
  await act(async () => { await result.current.refresh(); });
  expect(result.current.threads.map(row => row.id)).toEqual(["t", "busy"]);
  await act(async () => { await result.current.refresh(); });
  expect(result.current.threads.map(row => row.id)).toEqual(["t"]);
});

it("drops a stale receipt when Core no longer lists one for the row", async () => {
  const { result, listThreads, page } = setup();
  await act(async () => { await result.current.refresh(); });
  listThreads.mockResolvedValueOnce({ ...page, readStates: {} });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.readStates.size).toBe(0);
});

it("refreshes after a revision conflict without repeating the write", async () => {
  const { result, receipt, updateReadState, listThreads } = setup();
  updateReadState.mockRejectedValueOnce(new Error("conflict"));
  await act(async () => { await result.current.markRead("t", receipt, true); });
  expect(updateReadState).toHaveBeenCalledTimes(1);
  expect(listThreads).toHaveBeenCalledTimes(1);
  expect(result.current.error).toContain("conflict");
});

it("merges only authoritative section fields and excludes deleted rows while listing", async () => {
  const { result, page, listThreads } = setup();
  const section = { id: "pinned" };
  let finish!: (value: unknown) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ data: [{ ...page.data[0], section, sectionEnteredAt: 42 }] });
  await act(async () => {
    const loading = result.current.refresh();
    result.current.rename("t", "renamed");
    result.current.remove("removed");
    await result.current.onSectionChanged({ threadId: "t", sectionId: section.id });
    finish({ ...page, data: [...page.data, { id: "removed" }] });
    await loading;
  });
  expect(listThreads).toHaveBeenLastCalledWith({ includedThreadIds: ["t"], archived: false, limit: 1 });
  expect(result.current.threads).toMatchObject([{ name: "renamed", section, sectionEnteredAt: 42 }]);
});

it("discards a pending page after resetting the runtime", async () => {
  const { result, listThreads } = setup();
  await act(async () => {
    const loading = result.current.refresh();
    result.current.clearReceipts();
    await loading;
  });
  expect(listThreads).not.toHaveBeenCalled();
  expect(result.current.readStates.size).toBe(0);
  expect(result.current.loading).toBe(false);
});

it("preserves names observed during an older list request without hiding future server changes", async () => {
  const old = { id: "t", name: "old", preview: "preview", ephemeral: false } as Thread;
  type Page = { data: Thread[]; nextCursor: string | null };
  let finish!: (page: Page) => void;
  const listThreads = vi.fn(() => new Promise<Page>((resolve) => { finish = resolve; }));
  const dispatch = vi.fn();
  const ensureConnected = async () => ({ listThreads }) as unknown as AppServerClient;
  const currentThreadId = () => "t";
  const { result } = renderHook(() => useThreadHistory({ ensureConnected, dispatch, currentThreadId, enabled: false }));
  act(() => result.current.upsert(old));
  let pending!: Promise<boolean | undefined>;
  await act(async () => { pending = result.current.refresh(); await Promise.resolve(); });
  act(() => result.current.rename("t", "manual name"));
  await act(async () => { finish({ data: [old], nextCursor: null }); await pending; });
  expect(result.current.threads[0].name).toBe("manual name");
  expect(dispatch).toHaveBeenLastCalledWith({ type: "updateThread", thread: { ...old, name: "manual name" } });
  await act(async () => { pending = result.current.refresh(); await Promise.resolve(); });
  await act(async () => { finish({ data: [{ ...old, name: "later server name" }], nextCursor: null }); await pending; });
  expect(result.current.threads[0].name).toBe("later server name");
});

it("keeps a live project change when a pending list still has the previous project", async () => {
  const { result, listThreads, dispatch, page } = setup();
  await act(async () => { await result.current.refresh(); });
  let finish!: (data: typeof page) => void;
  listThreads.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let request!: Promise<unknown>;
  await act(async () => { request = result.current.refresh(); });
  act(() => result.current.onThreadProjectUpdated({ threadId: "t", projectId: "shared-b" }));
  expect(result.current.threads[0].projectId).toBe("shared-b");
  expect(dispatch).toHaveBeenLastCalledWith({ type: "threadProjectUpdated", threadId: "t", projectId: "shared-b" });
  await act(async () => { finish(page); await request; });
  expect(result.current.threads[0].projectId).toBe("shared-b");
  expect(listThreads).toHaveBeenCalledTimes(2);
});
