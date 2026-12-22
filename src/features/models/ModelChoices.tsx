import { useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { moveMenuFocus } from "../../shared/menuNavigation";
import type { ModelChoice } from "./modelDirectory";
import { useModelSearch } from "./useModelSearch";

interface Props {
  items: ModelChoice[];
  selectedId?: string;
  onChoose: (item: ModelChoice) => void;
  children?: ReactNode;
}

export function ModelChoices({ items, selectedId, onChoose, children }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const channels = new Map<string, string>();
  for (const item of items) {
    const route = item.defaults?.route;
    if (route) channels.set(route.channelId, route.channelName);
  }
  const multiple = channels.size > 1;
  const [filter, setFilter] = useState(() => items.find(item => item.id === selectedId)?.defaults?.route?.channelId ?? "");
  const channelId = multiple && channels.has(filter) ? filter : "";
  const filtered = channelId ? items.filter(item => item.defaults?.route?.channelId === channelId) : items;
  const { query, search, visible, matches, more, onScroll } = useModelSearch(filtered, item => {
    const route = item.defaults?.route;
    return route ? channelId ? route.originalId : `${route.originalId} ${route.channelName}` : item.model;
  });
  return <>
    {(items.length > 6 || multiple) && <div className="model-filters">
      {multiple && <select className="model-filter" aria-label="筛选渠道" value={channelId}
        onChange={event => { setFilter(event.target.value); search(""); }}>
        <option value="">全部渠道</option>
        {[...channels].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>}
      <input className="model-filter" type="search" aria-label="搜索模型" placeholder={multiple && !channelId ? "搜索模型或渠道" : "搜索模型"}
      value={query} onChange={event => search(event.target.value)} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" && list.current) moveMenuFocus(event, list.current);
        if (event.key === "Enter") {
          event.preventDefault();
          if (matches.length === 1 && !matches[0].needsKey) onChoose(matches[0]);
        }
      }} /></div>}
    <div ref={list} className="model-picker-options" key={JSON.stringify([channelId, query])} onScroll={onScroll}
      onKeyDown={event => moveMenuFocus(event, event.currentTarget)}>
      {!query && children}
      {!visible.length && <span className="model-picker-empty" role="status">{query ? "没有匹配的模型" : "暂无可选模型"}</span>}
      {visible.map(item => {
        const route = item.defaults?.route;
        const name = route?.originalId || item.model;
        const channel = route?.channelName;
        const active = item.id === selectedId;
        return <button type="button" key={item.id} disabled={item.needsKey} title={[name, channel, item.needsKey && "请在模型渠道中添加密钥"].filter(Boolean).join(" · ")} aria-pressed={active} className={active ? "active" : ""}
          onClick={() => onChoose(item)}>
          <span className="model-choice-name">{name}</span>
          {channel && !channelId && <small>{channel}</small>}
          {item.needsKey ? <small>缺少密钥</small> : item.publicOnly && <small>权限待确认</small>}{active && <Check size={16} aria-hidden="true" />}</button>;
      })}
      {more && <button type="button" onClick={more}>显示更多模型</button>}
    </div>
  </>;
}
