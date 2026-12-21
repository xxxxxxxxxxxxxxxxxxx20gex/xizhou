import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import type { Thread, ThreadSearchOccurrence } from "../../generated/app-server/v2";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { errorMessage } from "../../shared/errors";
import type { useThreadHistory } from "../runtime/useThreadHistory";
import type { HistoryAnchor } from "../runtime/sessionState";
import { userMessagePresentation } from "../runtime/userMessagePresentation";
import { SIDE_CHAT_SOURCE } from "../runtime/useSideChat";
import { PLUGIN_SOURCE } from "../runtime/pluginAgent";
import { presentedItem } from "./agentMessagePresentation";
import { historyProjectKey } from "./historyGroups";
import { threadTitle } from "./threadPresentation";
import "./HistorySearch.css";

export interface SearchProps {
  api: ReturnType<typeof useThreadHistory>["search"];
  archived: boolean;
  hidden: readonly string[];
  disabled: boolean;
  onOpen: (id: string, hit?: HistoryAnchor) => Promise<boolean>;
}
type Row = { thread: Thread; snippet?: string };
type Kind = "titles" | "body";
type Results = { rows: Row[]; next: string | null; error?: string };
type Preview = {
  row: Row; hits: ThreadSearchOccurrence[]; index: number; cursor: string | null; text: string;
};
const empty: Results = { rows: [], next: null };

function Highlight({ text, term }: { text: string; term: string }) {
  const start = text.toLowerCase().indexOf(term.toLowerCase());
  if (start === -1 || !term) return text;
  return <>{text.slice(0, start)}<mark>{text.slice(start, start + term.length)}</mark>{text.slice(start + term.length)}</>;
}

export function HistorySearch({ api, archived, hidden, disabled, onOpen }: SearchProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const composition = useRef(false);
  const version = useRef(0);
  const selection = useRef(0);
  const invalidate = useCallback(() => { version.current++; selection.current++; }, []);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [selected, select] = useState(0);
  const [data, setData] = useState({ titles: empty, body: empty });
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [notice, setNotice] = useState("");
  const visible = ({ thread }: Row) => !thread.ephemeral && !thread.attachedToThreadId
    && thread.threadSource !== SIDE_CHAT_SOURCE && thread.threadSource !== PLUGIN_SOURCE
    && !hidden.includes(historyProjectKey(thread.cwd));
  const titles = data.titles.rows.filter(visible);
  const body = data.body.rows.filter(visible);
  const rows = [...titles, ...body];

  async function fetchPage(kind: Kind, q: string, cursor: string | null, token: number) {
    try {
      let page: Row[];
      let next: string | null;
      if (kind === "titles") {
        const result = await api.titles(q, archived, cursor);
        page = result.data.map(thread => ({ thread }));
        next = result.nextCursor;
      } else {
        const result = await api.body(q, archived, cursor);
        page = result.data;
        next = result.nextCursor;
      }
      if (version.current !== token) return;
      if (next && next === cursor) throw Error("搜索分页未前进");
      setData(previous => {
        const byId = new Map(previous[kind].rows.map(row => [row.thread.id, row]));
        for (const row of page) byId.set(row.thread.id, row);
        return { ...previous, [kind]: { rows: [...byId.values()], next } };
      });
    } catch (reason) {
      if (version.current === token) setData(current => ({ ...current, [kind]: {
        ...current[kind], next: null, error: kind === "body" ? "正文搜索不可用，当前仅查标题。" : errorMessage(reason),
      } }));
    }
  }

  function search(q: string) {
    if (q && term === q.trim()) { setQuery(q); return; }
    invalidate();
    setQuery(q); setTerm(q.trim()); select(0); setData({ titles: empty, body: empty });
    setPreview(undefined); setNotice(""); setReading(false); setLoading(!!q.trim());
    if (list.current) list.current.scrollTop = 0;
  }
  const run = useRef(fetchPage);
  run.current = fetchPage;
  useEffect(() => {
    if (!term) return;
    const token = version.current;
    const timer = setTimeout(async () => {
      await run.current("titles", term, null, token);
      if (version.current !== token) return;
      await run.current("body", term, null, token);
      if (version.current === token) setLoading(false);
    }, 180);
    return () => { clearTimeout(timer); invalidate(); };
  }, [term, api, archived, invalidate]);

  async function more(kind: Kind) {
    if (loading || !data[kind].next) return;
    const token = version.current;
    setLoading(true);
    await fetchPage(kind, term, data[kind].next, token);
    if (token === version.current) setLoading(false);
  }

  async function show(row: Row, index = 0, previous?: Preview) {
    if (disabled || !visible(row)) return;
    const token = ++selection.current;
    setNotice(""); setReading(true);
    try {
      const threadId = row.thread.id;
      let hits = previous?.hits ?? [];
      let cursor = previous?.cursor ?? null;
      if (row.snippet !== undefined && index >= hits.length) {
        const found = await api.matches(threadId, term, cursor);
        if (token !== selection.current) return;
        hits = [...hits, ...found.data];
        cursor = found.nextCursor;
        if (!hits[index]) throw Error("原消息已变化，请重新搜索。");
      }
      const hit = hits[index];
      const turn = await api.read(threadId, hit?.turnCursor);
      if (token !== selection.current) return;
      const parts = turn?.items.map(presentedItem).flatMap(item => {
        if (hit && (turn.id !== hit.turnId || item.id !== hit.itemId)) return [];
        if (item.type === "agentMessage") return [item.text];
        if (item.type === "userMessage") return [userMessagePresentation(item).text];
        return [];
      }) ?? [];
      const text = parts.join("\n\n");
      if (hit && (!text || !text.toLowerCase().includes(term.toLowerCase()))) throw Error("原消息已修改或删除，请重新搜索。");
      setPreview({ row, hits, cursor, index, text });
    } catch (error) {
      if (token === selection.current) setNotice(errorMessage(error));
    } finally { if (token === selection.current) setReading(false); }
  }

  function back() {
    selection.current++;
    setReading(false); setPreview(undefined); setNotice("");
    requestAnimationFrame(() => field.current?.focus());
  }
  function close() {
    search(""); dialog.current?.close();
  }
  useEffect(() => {
    if (preview) dialog.current?.querySelector(".search-original mark")?.scrollIntoView?.({ block: "center" });
  }, [preview]);
  const hit = preview?.hits[preview.index];
  return <>
    <CompactIconButton label={archived ? "搜索归档会话" : "搜索历史会话"} icon={<Search aria-hidden="true" />}
      onClick={() => { dialog.current?.showModal(); field.current?.focus(); }} />
    <dialog className="history-search" ref={dialog} aria-label={archived ? "搜索归档会话" : "搜索历史会话"}
      onCancel={event => { event.preventDefault(); if (!composition.current) { if (preview) back(); else close(); } }}>
      <header>
        {preview ? <CompactIconButton label="返回结果" icon={<ArrowLeft />} onClick={back} /> : <Search aria-hidden="true" />}
        <input ref={field} value={query} aria-label="搜索标题或正文" placeholder={archived ? "搜索归档会话" : "搜索标题或正文"}
          onCompositionStart={() => { composition.current = true; }}
          onCompositionEnd={event => { composition.current = false; search(event.currentTarget.value); }}
          onChange={event => composition.current ? setQuery(event.target.value) : search(event.target.value)}
          onKeyDown={event => {
            if (composition.current || event.nativeEvent.isComposing || preview || !rows.length) return;
            if (event.key === "Enter") { event.preventDefault(); void show(rows[selected] ?? rows[0]); }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = (selected + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
              select(next); list.current?.querySelector<HTMLElement>('[data-row="' + next + '"]')?.scrollIntoView({ block: "nearest" });
            }
          }} />
        <CompactIconButton label="关闭搜索" icon={<X />} onClick={close} />
      </header>
      <div className="search-rows" ref={list} hidden={!!preview}>
        {(["titles", "body"] as const).map(kind => {
          const matches = kind === "titles" ? titles : body;
          return <section key={kind}>
            {!!matches.length && <h3>{kind === "titles" ? "标题" : "正文"}</h3>}
            {matches.map((row, i) => {
              const index = (kind === "titles" ? 0 : titles.length) + i;
              return <button type="button" key={row.thread.id} data-row={index} className="search-result"
                aria-current={selected === index} disabled={disabled}
                onClick={() => { select(index); void show(row); }}>
                <span><Highlight text={threadTitle(row.thread)} term={term} /></span>
                {row.snippet && <small><Highlight text={row.snippet} term={term} /></small>}
              </button>;
            })}
            {data[kind].error && <p>{data[kind].error}</p>}
            {data[kind].next && <button type="button" className="secondary-button" disabled={loading}
              onClick={() => void more(kind)}>更多{kind === "titles" ? "标题" : "正文"}</button>}
          </section>;
        })}
        {term && !loading && !rows.length && <p>没有匹配的可见会话</p>}
      </div>
      {preview && visible(preview.row) && <>
        <div className="search-original" key={preview.index}>
          <h3>{threadTitle(preview.row.thread)}</h3>
          <Highlight text={preview.text || "暂无文字消息"} term={term} />
        </div>
        <footer>
          {hit && <>
            <CompactIconButton label="上一处" icon={<ChevronLeft />} disabled={reading || !preview.index}
              onClick={() => void show(preview.row, preview.index - 1, preview)} />
            <small>{preview.index + 1} / {preview.hits.length}{preview.cursor && "+"}</small>
            <CompactIconButton label="下一处" icon={<ChevronRight />} disabled={reading || (!preview.cursor && preview.index + 1 >= preview.hits.length)}
              onClick={() => void show(preview.row, preview.index + 1, preview)} />
          </>}
          {!archived && <button type="button" className="primary-button" disabled={reading || disabled}
            onClick={async () => {
              const anchor = hit && { turnId: hit.turnId, turnCursor: hit.turnCursor, itemId: hit.itemId };
              const token = selection.current;
              const opened = await onOpen(preview.row.thread.id, anchor);
              if (token !== selection.current) return;
              if (opened) close();
              else setNotice("未能打开会话，请返回结果重试。");
            }}>打开会话</button>}
        </footer>
      </>}
      {(reading || (loading && !preview)) && <p role="status">正在查找…</p>}
      {notice && <p role="alert">{notice}</p>}
    </dialog>
  </>;
}
