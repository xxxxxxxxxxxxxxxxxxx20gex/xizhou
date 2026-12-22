// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Thread, Turn } from "../../generated/app-server/v2";
import type { AppServerClient } from "./appServerClient";
import { initialAgentSessionState } from "./sessionState";
import { useHistoryWindow, type SavedCommand } from "./useHistoryWindow";

const turn = (id: number): Turn => ({
  id: String(id), status: "completed", startedAt: 0, durationMs: 10, completedAt: 1, error: null,
  itemsView: "summary", clientTurnId: null, rootTurnId: null, items: [],
});
const initial = () => ({ ...initialAgentSessionState, thread: { id: "thread" } as Thread,
  turns: Array.from({ length: 16 }, (_, i) => turn(i + 224)), history: { older: "223" } });

it.each(["legacy", "paginated"] as const)("pages %s history from turn 240 through turn 1 and back", async mode => {
  const state = initial();
  state.thread.historyMode = mode;
  const client = { listThreadTurns: vi.fn(async ({ cursor, sortDirection, limit, itemsView }) => {
    expect(itemsView).toBe(mode === "legacy" ? "full" : "summary");
    const step = sortDirection === "asc" ? 1 : -1;
    const data = Array.from({ length: limit }, (_, i) => Number(cursor) + step * i).filter(id => id >= 0 && id < 240).map(turn);
    const next = Number(cursor) + step * limit;
    return { data, nextCursor: next >= 0 && next < 240 ? String(next) : null, backwardsCursor: cursor };
  }) };
  const { result } = renderHook(() => useHistoryWindow(client as unknown as AppServerClient, state));
  expect(client.listThreadTurns).not.toHaveBeenCalled();
  const visited = new Set<string>();
  function check() {
    const turns = result.current.turns;
    expect(turns.length).toBeLessThanOrEqual(80);
    expect(turns.map(t => +t.id)).toEqual(turns.map((_, i) => +turns[0].id + i));
    turns.forEach(t => visited.add(t.id));
  }
  for (const side of ["older", "newer"] as const) {
    visited.clear(); check();
    for (let i = 0; i < 24 && result.current[side]; i++) {
      await act(async () => result.current.load(side));
      check();
    }
    expect(result.current.error).toBe("");
    expect(visited.size).toBe(240);
  }
});

it("restores the older page by its original cursor, without treating the interim latest page as read", async () => {
  const state = initial();
  const client = { listThreadTurns: vi.fn(async () => ({
    data: [turn(223), turn(222)], nextCursor: "221", backwardsCursor: "223",
  })) };
  const { result, rerender } = renderHook(s => useHistoryWindow(client as unknown as AppServerClient, s), { initialProps: state });
  await act(() => result.current.load("older"));
  result.current.savePage("222");
  rerender({ ...initial(), thread: { id: "other" } as Thread });
  expect(result.current.hasPosition("thread")).toBe(true);
  rerender(state);
  expect(result.current.restoring).toBe(true);
  await waitFor(() => expect(result.current.turns[0].id).toBe("222"));
  expect(client.listThreadTurns).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "223" }));
  act(() => result.current.goLatest());
  expect(result.current.hasPosition("thread")).toBe(false);
});

it("merges an overlapping last page without appending earlier live messages out of order", async () => {
  const state = { ...initial(), turns: [turn(220), turn(221), turn(222)],
    history: { older: "219", focus: { turnCursor: "222", turnId: "222", itemId: "match" } } };
  const client = { listThreadTurns: vi.fn(async () => ({
    data: [{ ...turn(222), items: [{ id: "match" }] }, turn(221)], nextCursor: "220", backwardsCursor: null,
  })) };
  const { result } = renderHook(() => useHistoryWindow(client as unknown as AppServerClient, state));
  await waitFor(() => expect(result.current.focus?.itemId).toBe("match"));
  expect(result.current.turns.map(t => t.id)).toEqual(["220", "221", "222"]);
});

it("keeps loaded turns on a stuck cursor and ignores responses after a switch", async () => {
  const client = { listThreadTurns: vi.fn(async () => ({ data: [], nextCursor: "223" })) };
  const { result, rerender } = renderHook(state => useHistoryWindow(client as unknown as AppServerClient, state), { initialProps: initial() });
  await act(() => result.current.load("older"));
  expect(result.current.turns.length).toBe(16);
  expect(result.current.error).toContain("未前进");
  rerender({ ...initial(), thread: { id: "another" } as Thread });
  expect(result.current.error).toBe("");
});

it("keeps the selected occurrence across threads and releases it on return to latest", async () => {
  const item = { type: "agentMessage" as const, id: "answer", text: "same" };
  const state = initial();
  const client = { listThreadTurns: vi.fn(async () => ({
    data: [{ ...turn(0), items: [item] }], nextCursor: null, backwardsCursor: "forward",
  })) };
  const anchor = { turnCursor:"first", itemId:"answer", turnId:"0" };
  const { result, rerender } = renderHook((s: typeof initialAgentSessionState) =>
    useHistoryWindow(client as unknown as AppServerClient, s), { initialProps: { ...state, history: { ...state.history, focus: anchor } } as typeof initialAgentSessionState });
  await waitFor(() => expect(result.current.focus).toEqual(anchor));
  const other = { ...initial(), thread: { id: "B" } as Thread };
  rerender(other);
  expect(result.current.focus).toBeUndefined();
  rerender(state);
  await waitFor(() => expect(result.current.focus).toEqual(anchor));
  act(() => result.current.goLatest());
  expect(result.current.turns[15].id).toBe("239");
});

it("preserves newer page details when an earlier request resolves late", async () => {
  const state = initial();
  let finish!: () => void;
  const client = {
    listThreadTurns: vi.fn(async () => ({ data: [turn(223)], nextCursor: null, backwardsCursor: "224" })),
    listThreadItems: vi.fn(async ({ turnId }: { turnId: string }) => {
      if (turnId === "239") await new Promise<void>(resolve => { finish = resolve; });
      return { data: [{ turnId, item: { type: "plan", id: "item-" + turnId, text: "detail" } }], nextCursor: null };
    }),
  };
  const { result } = renderHook(() => useHistoryWindow(client as unknown as AppServerClient, state));
  act(() => result.current.reveal("239", true));
  await act(() => result.current.load("older"));
  act(() => result.current.reveal("223", true));
  await waitFor(() => expect(result.current.turns[0].itemsView).toBe("full"));
  act(() => result.current.reveal("223", false));
  await act(async () => { finish(); });
  expect(result.current.turns[0].itemsView).toBe("full");
  expect(result.current.turns[result.current.turns.length - 1].itemsView).toBe("full");
  act(() => result.current.reveal("223", true));
  expect(client.listThreadItems).toHaveBeenCalledTimes(2);
});

it("stops paging an evicted detail request and releases its slot", async () => {
  const state = initial();
  let finish!: () => void;
  const client = {
    listThreadTurns: vi.fn(async () => ({ data: [turn(223)], nextCursor: null, backwardsCursor: "224" })),
    listThreadItems: vi.fn(async ({ turnId, cursor }: { turnId: string; cursor: string | null }) => {
      if (!cursor) await new Promise<void>(resolve => { finish = resolve; });
      return { data: [{ turnId, item: { type: "plan", id: "one", text: "detail" } }], nextCursor: cursor ? null : "more" };
    }),
  };
  const { result } = renderHook(() => useHistoryWindow(client as unknown as AppServerClient, state));
  await act(() => result.current.load("older"));
  act(() => result.current.reveal("223", true));
  act(() => result.current.goLatest());
  await act(async () => { finish(); });
  expect(client.listThreadItems).toHaveBeenCalledOnce();
  expect(result.current.turns).toBe(state.turns);
});

it("hydrates only visible items and requests the omitted output on demand", async () => {
  const state = initial();
  const item = { type: "commandExecution", id: "command", status: "completed", aggregatedOutput: null };
  const client = {
    listThreadItems: vi.fn(async () => ({ data: [{ turnId: "239", item, outputDeferred: true }], nextCursor: null })),
    readThreadItems: vi.fn(async () => ({ data: [{ turnId: "239", item: { ...item, aggregatedOutput: "ok" } }] })),
  };
  const { result, rerender } = renderHook(s => useHistoryWindow(client as unknown as AppServerClient, s), { initialProps: state });
  act(() => result.current.reveal("239", true));
  await waitFor(() => expect(result.current.turns[15].items).toHaveLength(1));
  expect(client.listThreadItems).toHaveBeenCalledOnce();
  expect(client.readThreadItems).not.toHaveBeenCalled();
  const read = (result.current.turns[15].items[0] as SavedCommand).readOutput!;
  await expect(read()).resolves.toBe("ok");
  expect(client.readThreadItems).toHaveBeenCalledWith({ threadId: "thread", turnId: "239", itemIds: ["command"] });
  rerender({ ...initial(), thread: { id: "other" } as Thread });
  await expect(read()).rejects.toThrow("切换");
});
