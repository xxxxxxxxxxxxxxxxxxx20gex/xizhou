import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { AppServerClient } from "./appServerClient";
import type { AgentSessionState, HistoryAnchor } from "./sessionState";
import { errorMessage } from "../../shared/errors";
import { HISTORY_PAGE_SIZE, historyItemsView } from "./threadHistoryClient";

type TurnList = Awaited<ReturnType<AppServerClient["listThreadTurns"]>>;
type PageRequest = { cursor: string; sortDirection: "asc" | "desc" };
type Location = HistoryAnchor | { turnId: string; request: PageRequest };
type Page = { request?: PageRequest; turns: Turn[]; older: string | null; newer: string | null };
type Side = "older" | "newer";
type Command = Extract<ThreadItem, { type: "commandExecution" }>;
export type SavedCommand = Command & { readOutput?: () => Promise<string> };

// The reverse cursor is inclusive. Keep both directions in chronological order in the UI.
function historyPage(request: PageRequest, result: TurnList, existing: Turn[] = []): Page {
  const descending = request.sortDirection === "desc";
  const turns = result.data.filter(turn => !existing.some(row => row.id === turn.id));
  if (result.nextCursor === request.cursor || (!turns.length && result.nextCursor)) {
    throw Error("历史分页未前进，已停止加载。");
  }
  return {
    request, turns: descending ? turns.reverse() : turns,
    older: descending ? result.nextCursor : result.backwardsCursor,
    newer: descending ? result.backwardsCursor : result.nextCursor,
  };
}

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
  const itemsView = historyItemsView(state.thread?.historyMode);
  const seed = state.history;
  const remembered = useRef(new Map<string, Location>());
  const generation = client.generation;
  const key = generation + "/" + id;
  const location = seed?.focus ?? remembered.current.get(key);
  const [restoring, setRestoring] = useState(!!location);
  const [focus, setFocus] = useState<HistoryAnchor>();
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState(new Map<Turn, Turn | string>());
  const latest = useMemo<Page>(() => ({ turns: state.turns, older: seed?.older ?? null, newer: null }), [state.turns, seed]);
  const [view, setView] = useState({ seed, id, generation, location });
  if (seed !== view.seed || id !== view.id || generation !== view.generation) {
    setView({ seed, id, generation, location }); setRestoring(!!location); setFocus(undefined); setPages([]); setDetails(new Map()); setBusy(false); setError("");
  }
  const active = useRef<symbol | null>(null);
  const scope = useRef(view);
  const remember = useCallback((target: Location) => {
    remembered.current.delete(key);
    if (remembered.current.size >= 64) remembered.current.delete(remembered.current.keys().next().value!);
    remembered.current.set(key, target);
  }, [key]);
  useLayoutEffect(() => {
    scope.current = view;
    active.current = null;
    if (!id || !seed) return;
    const hit = view.location;
    if (!hit) return;
    const token = Symbol();
    active.current = token;
    setBusy(true);
    const request: PageRequest = "request" in hit ? hit.request : { cursor: hit.turnCursor, sortDirection: "desc" };
    void client.listThreadTurns({ threadId: id, ...request, limit: HISTORY_PAGE_SIZE, itemsView }).then(page => {
      if (token !== active.current || generation !== client.generation) return;
      const target = page.data.find(turn => turn.id === hit.turnId);
      if (!target || ("itemId" in hit && (target !== page.data[0] || !target.items.some(item => item.id === hit.itemId)))) {
        throw Error("原消息已变化，无法定位。请重新搜索或回到最新。");
      }
      setPages([historyPage(request, page)]);
      remember(hit);
      if ("itemId" in hit) setFocus(hit);
      setRestoring(false);
    }).catch(reason => {
      if (token === active.current) { remembered.current.delete(key); setError(errorMessage(reason)); }
    }).finally(() => {
      if (token === active.current) { active.current = null; setBusy(false); }
    });
    return () => { active.current = null; };
  }, [client, generation, id, itemsView, key, remember, seed, view]);

  const newer = pages[pages.length - 1]?.newer ?? null;
  const older = pages.length ? pages[0].older : latest.older;
  const visible = useMemo(() => {
    if (!pages.length) return latest.turns;
    const unique = new Map(pages.flatMap(page => page.turns.map(turn => [turn.id, turn] as const)));
    if (!newer) {
      for (const turn of latest.turns) unique.delete(turn.id);
      for (const turn of latest.turns) unique.set(turn.id, turn);
    }
    return [...unique.values()];
  }, [latest, newer, pages]);
  const turns = useMemo(() => {
    if (!details.size) return visible;
    return visible.map(turn => {
      const detail = details.get(turn);
      return detail && typeof detail !== "string" ? detail : turn;
    });
  }, [visible, details]);

  // Only the committed page window owns detail data. A late response must not
  // evict a newer page or continue reading a turn that left the window.
  const retained = useRef<ReadonlySet<Turn> | null>(null);
  useLayoutEffect(() => {
    if (!seed) return;
    const currentTurns = new Set(visible);
    retained.current = currentTurns;
    if (details.size && Array.from(details.keys()).some(turn => !currentTurns.has(turn))) {
      setDetails(records => new Map([...records].filter(([turn]) => currentTurns.has(turn))));
    }
    return () => { retained.current = null; };
  }, [seed, visible, details]);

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
    if (!id || !seed || restoring) return;
    for (const turn of visible) {
      if (pending.current.size >= 3) break;
      if (!visibleFrames.current.has(turn.id) || turn.itemsView !== "summary" || turn.status === "inProgress"
        || details.has(turn) || pending.current.has(turn)) continue;
      pending.current.add(turn);
      const current = () => scope.current === view && generation === client.generation && retained.current?.has(turn) === true;
      const finish = (value: Turn | string) => {
        pending.current.delete(turn);
        if (current()) setDetails(previous => new Map(previous).set(turn, value));
        else if (retained.current) refresh(n => n + 1);
      };
      void savedItems(client, id, turn.id, true, current).then(items => {
        if (!items.length && turn.items.length) throw Error("历史明细为空");
        finish({ ...turn, items, itemsView: "full" });
      }).catch(reason => finish(errorMessage(reason)));
    }
  }, [client, details, generation, id, restoring, revision, seed, view, visible]);

  const load = useCallback(async (side: Side) => {
    const cursor = side === "older" ? older : newer;
    if (!id || !cursor || active.current || restoring) return;
    const token = Symbol();
    active.current = token;
    setBusy(true); setError("");
    try {
      const descending = side === "older";
      const request: PageRequest = { cursor, sortDirection: descending ? "desc" : "asc" };
      const response = await client.listThreadTurns({ threadId: id, ...request, limit: HISTORY_PAGE_SIZE, itemsView });
      if (token !== active.current || generation !== client.generation) return;
      const page = historyPage(request, response, visible);
      const previous = pages.length ? pages : [latest];
      setPages(descending ? [page, ...previous].slice(0, 4) : [...previous, page].slice(-4));
    } catch (reason) {
      if (token === active.current) setError(errorMessage(reason));
    } finally {
      if (token === active.current) { active.current = null; setBusy(false); }
    }
  }, [client, generation, id, itemsView, latest, newer, older, pages, restoring, visible]);
  const savePage = useCallback((turnId: string) => {
    if (focus || restoring) return;
    const request = pages.find(page => page.turns.some(turn => turn.id === turnId))?.request;
    if (request) remember({ turnId, request });
    else remembered.current.delete(key);
  }, [focus, key, pages, remember, restoring]);
  const [jump, setJump] = useState(0);
  const goLatest = useCallback(() => {
    setJump(n => n + 1);
    remembered.current.delete(key);
    setRestoring(false);
    setFocus(undefined); active.current = null; setPages([]); setBusy(false); setError("");
  }, [key]);
  const hasPosition = useCallback((threadId: string) => remembered.current.has(generation + "/" + threadId), [generation]);
  return useMemo(() => ({
    jump, restoring, savePage, hasPosition,
    forget: (threadId: string) => remembered.current.delete(generation + "/" + threadId),
    latestTurns: latest.turns,
    turns, older, newer, load, goLatest, busy, error, reveal, focus,
    issue: (turn: Turn) => { const value = details.get(turn); return typeof value === "string" ? value : ""; },
    retry: (turn: Turn) => setDetails(map => { const next = new Map(map); next.delete(turn); return next; }),
  }), [jump, restoring, savePage, hasPosition, generation, latest, turns, older, newer, load, goLatest, busy, error, reveal, focus, details]);
}

export type HistoryWindow = ReturnType<typeof useHistoryWindow>;
