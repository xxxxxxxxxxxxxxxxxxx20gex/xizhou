import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionState, HistoryAnchor } from "./sessionState";
import { errorMessage } from "../../shared/errors";
import { HISTORY_PAGE_SIZE } from "./threadHistoryClient";

type Page = { turns: Turn[]; older: string | null; newer: string | null };
type Side = "older" | "newer";
type Command = Extract<ThreadItem, { type: "commandExecution" }>;
export type SavedCommand = Command & { readOutput?: () => Promise<string> };

async function savedItems(client: AppServerClient, threadId: string, turnId: string, defer: boolean, current: () => boolean): Promise<ThreadItem[]> {
  const items: ThreadItem[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 40; i++) {
    if (!current()) throw Error("会话已切换");
    let page;
    try {
      page = await client.listThreadItems({ threadId, turnId, cursor, limit: 100,
        ...(defer && { deferOutput: { commandExecution: true } }) });
    } catch (error) {
      if (defer && errorMessage(error).startsWith("-32602:")) return savedItems(client, threadId, turnId, false, current);
      throw error;
    }
    for (const { item, outputDeferred } of page.data) {
      if (!outputDeferred || item.type !== "commandExecution") { items.push(item); continue; }
      const command: SavedCommand = { ...item, readOutput: async () => {
        if (!current()) throw Error("会话已切换");
        let result;
        try {
          const response = await client.readThreadItems({ threadId, turnId, itemIds: [item.id] });
          result = response.data.find(entry => entry.turnId === turnId && entry.item.id === item.id)?.item;
        } catch (error) {
          if (!errorMessage(error).startsWith("-32601:")) throw error;
          result = (await savedItems(client, threadId, turnId, false, current)).find(entry => entry.id === item.id);
        }
        if (!current() || result?.type !== "commandExecution" || result.aggregatedOutput == null) throw Error("命令输出已不可用");
        return result.aggregatedOutput;
      } };
      items.push(command);
    }
    if (!page.nextCursor) return items;
    if (page.nextCursor === cursor || !page.data.length) throw Error("记录分页未前进");
    cursor = page.nextCursor;
  }
  throw Error("单轮记录过多，未能完整读取");
}

export function useHistoryWindow(client: AppServerClient, state: AgentSessionState) {
  const id = state.thread?.id;
  const seed = state.history;
  const remembered = useRef(new Map<string, HistoryAnchor>());
  const [focus, setFocus] = useState<HistoryAnchor>();
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState(new Map<Turn, Turn | string>());
  const latest = useMemo<Page>(() => ({ turns: state.turns, older: seed?.older ?? null, newer: null }), [state.turns, seed]);
  const [view, setView] = useState({ seed, id });
  if (seed !== view.seed || id !== view.id) {
    setView({ seed, id }); setFocus(undefined); setPages([]); setDetails(new Map()); setBusy(false); setError("");
  }
  const active = useRef<symbol | null>(null);
  const generation = client.generation;
  const scope = useRef(view);
  useLayoutEffect(() => {
    scope.current = view;
    active.current = null;
    if (!id || !seed) return;
    const key = generation + "/" + id;
    const hit = seed.focus ?? remembered.current.get(key);
    if (!hit) return;
    const token = Symbol();
    active.current = token;
    setBusy(true);
    const missing = "原消息已变化，无法定位。请返回搜索结果。";
    void client.listThreadTurns({ threadId: id, cursor: hit.turnCursor, limit: HISTORY_PAGE_SIZE,
      sortDirection: "desc", itemsView: "summary" }).then(page => {
      if (token !== active.current) return;
      const target = page.data[0];
      if (target?.id !== hit.turnId || !target.items.some(item => item.id === hit.itemId)) throw Error(missing);
      setPages([{ turns: [...page.data].reverse(), older: page.nextCursor, newer: page.backwardsCursor }]);
      remembered.current.delete(key);
      if (remembered.current.size >= 64) remembered.current.delete(remembered.current.keys().next().value!);
      remembered.current.set(key, hit);
      setFocus(hit);
    }).catch(reason => {
      if (token === active.current) { remembered.current.delete(key); setError(errorMessage(reason)); }
    }).finally(() => {
      if (token === active.current) { active.current = null; setBusy(false); }
    });
    return () => { active.current = null; };
  }, [client, generation, id, seed, view]);

  const newer = pages[pages.length - 1]?.newer ?? null;
  const older = pages.length ? pages[0].older : latest.older;
  const visible = useMemo(() => {
    if (!pages.length) return latest.turns;
    const unique = new Map(pages.flatMap(page => page.turns.map(turn => [turn.id, turn] as const)));
    if (!newer) for (const turn of latest.turns) unique.set(turn.id, turn);
    return [...unique.values()];
  }, [latest, newer, pages]);
  const turns = useMemo(() => visible.map(turn => {
    const detail = details.get(turn);
    return detail && typeof detail !== "string" ? detail : turn;
  }), [visible, details]);

  // Only visible summaries need tool records. Keep requests bounded during fast scrolling.
  const pending = useRef(new Set<Turn>());
  const visibleFrames = useRef(new Set<string>());
  const [revision, refresh] = useState(0);
  const reveal = useCallback((turnId: string, shown: boolean) => {
    if (visibleFrames.current.has(turnId) === shown) return;
    if (shown) visibleFrames.current.add(turnId);
    else visibleFrames.current.delete(turnId);
    refresh(n => n + 1);
  }, []);
  useLayoutEffect(() => {
    if (!id || !seed) return;
    const current = () => scope.current === view && generation === client.generation;
    for (const turn of visible) {
      if (pending.current.size >= 3) break;
      if (!visibleFrames.current.has(turn.id) || turn.itemsView !== "summary" || turn.status === "inProgress"
        || details.has(turn) || pending.current.has(turn)) continue;
      pending.current.add(turn);
      const finish = (value: Turn | string) => {
        pending.current.delete(turn);
        if (current()) setDetails(previous => {
          const next = new Map(previous);
          for (const key of next.keys()) if (!visible.includes(key)) next.delete(key);
          return next.set(turn, value);
        });
        else refresh(n => n + 1);
      };
      void savedItems(client, id, turn.id, true, current).then(items => {
        if (!items.length && turn.items.length) throw Error("历史明细为空");
        finish({ ...turn, items, itemsView: "full" });
      }).catch(reason => finish(errorMessage(reason)));
    }
  }, [client, details, generation, id, revision, seed, view, visible]);

  async function load(side: Side) {
    const cursor = side === "older" ? older : newer;
    if (!id || !cursor || active.current) return;
    const token = Symbol();
    active.current = token;
    setBusy(true); setError("");
    try {
      const descending = side === "older";
      const response = await client.listThreadTurns({ threadId: id, cursor, limit: HISTORY_PAGE_SIZE,
        itemsView: "summary", sortDirection: descending ? "desc" : "asc" });
      if (token !== active.current || generation !== client.generation) return;
      const data = response.data.filter(turn => !visible.some(row => row.id === turn.id));
      if (response.nextCursor === cursor || (!data.length && response.nextCursor)) throw Error("历史分页未前进，已停止加载。");
      const page: Page = {
        turns: descending ? data.reverse() : data,
        older: descending ? response.nextCursor : response.backwardsCursor,
        newer: descending ? response.backwardsCursor : response.nextCursor,
      };
      const previous = pages.length ? pages : [latest];
      setPages(descending ? [page, ...previous].slice(0, 4) : [...previous, page].slice(-4));
    } catch (reason) {
      if (token === active.current) setError(errorMessage(reason));
    } finally {
      if (token === active.current) { active.current = null; setBusy(false); }
    }
  }
  const goLatest = useCallback(() => {
    remembered.current.delete(generation + "/" + id);
    setFocus(undefined); active.current = null; setPages([]); setBusy(false); setError("");
  }, [generation, id]);
  return {
    turns, older, newer, load, goLatest, busy, error, reveal, focus,
    issue: (turn: Turn) => { const value = details.get(turn); return typeof value === "string" ? value : ""; },
    retry: (turn: Turn) => setDetails(map => { const next = new Map(map); next.delete(turn); return next; }),
  };
}

export type HistoryWindow = ReturnType<typeof useHistoryWindow>;
