import { useRef, type ReactNode } from "react";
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
  const { query, search, visible, matches, more, onScroll } = useModelSearch(items, item => {
    const route = item.defaults?.route;
    return route ? `${route.originalId} ${route.channelName}` : item.model;
  });
  const multiple = items.some(item => item.defaults?.route?.channelId !== items[0].defaults?.route?.channelId);
  return <>
    {(items.length > 6 || multiple) && <input className="model-filter" type="search" aria-label="搜索模型" placeholder={multiple ? "搜索模型或渠道" : "搜索模型"}
      value={query} onChange={event => search(event.target.value)} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" && list.current) moveMenuFocus(event, list.current);
        if (event.key === "Enter") {
          event.preventDefault();
          if (matches.length === 1 && !matches[0].needsKey) onChoose(matches[0]);
        }
      }} />}
    <div ref={list} className="model-picker-options" key={query} onScroll={onScroll}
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
          {channel && <small>{channel}</small>}{item.needsKey && <small>缺少密钥</small>}{active && <Check size={16} aria-hidden="true" />}</button>;
      })}
      {more && <button type="button" onClick={more}>显示更多模型</button>}
    </div>
  </>;
}
