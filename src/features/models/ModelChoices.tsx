import { useRef, type ReactNode } from "react";
import { Check } from "lucide-react";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { useModelSearch } from "./useModelSearch";

interface Props<T> {
  items: T[];
  selectedId?: string;
  onChoose: (item: T) => void;
  children?: ReactNode;
}

export function ModelChoices<T extends { id: string; model?: string }>({ items, selectedId, onChoose, children }: Props<T>) {
  const list = useRef<HTMLDivElement>(null);
  const { query, search, visible, matches, more, onScroll } = useModelSearch(items, item => item.model ?? item.id);
  return <>
    {items.length > 6 && <input className="model-filter" type="search" aria-label="搜索模型" placeholder="搜索模型"
      value={query} onChange={event => search(event.target.value)} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" && list.current) moveMenuFocus(event, list.current);
        if (event.key === "Enter" && matches.length === 1) {
          event.preventDefault();
          onChoose(matches[0]);
        }
      }} />}
    <div ref={list} className="model-picker-options" key={query} onScroll={onScroll}
      onKeyDown={event => moveMenuFocus(event, event.currentTarget)}>
      {!query && children}
      {!visible.length && <span className="model-picker-empty" role="status">{query ? "没有匹配的模型" : "暂无可选模型"}</span>}
      {visible.map(item => {
        const name = item.model ?? item.id;
        const active = item.id === selectedId;
        return <button type="button" key={item.id} title={name} aria-pressed={active} className={active ? "active" : ""}
          onClick={() => onChoose(item)}>{name}{active && <Check size={16} aria-hidden="true" />}</button>;
      })}
      {more && <button type="button" onClick={more}>显示更多模型</button>}
    </div>
  </>;
}
