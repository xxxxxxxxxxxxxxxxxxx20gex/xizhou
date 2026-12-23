import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Check } from "lucide-react";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { modelLabel, type ModelChoice } from "./modelDirectory";
import { useModelPage } from "./useModelSearch";

interface Props {
  items: ModelChoice[];
  selectedId?: string;
  onChoose: (item: ModelChoice) => void;
  children?: ReactNode;
}

export function ModelChoices({ items, selectedId, onChoose, children }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const duplicates = useMemo(() => {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const item of items) {
      const name = modelLabel(item.defaults);
      if (seen.has(name)) repeated.add(name);
      seen.add(name);
    }
    return repeated;
  }, [items]);
  const { visible, more, onScroll } = useModelPage(items, items.find(item => item.model === selectedId));
  useLayoutEffect(() => {
    list.current?.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);
  return <div ref={list} className="model-picker-options" onScroll={onScroll}
      onKeyDown={event => moveMenuFocus(event, event.currentTarget)}>
      {children}
      {!visible.length && <span className="model-picker-empty" role="status">暂无可选模型</span>}
      {visible.map(item => {
        const route = item.defaults.route;
        const name = modelLabel(item.defaults);
        const active = item.model === selectedId;
        return <button type="button" key={item.model} title={name} aria-pressed={active} className={active ? "active" : ""}
          onClick={() => onChoose(item)}>
          {route && duplicates.has(name) && <small>#{route.channelNumber}</small>}
          <span className="model-choice-name">{name}</span>
          {active && <Check size={16} aria-hidden="true" />}</button>;
      })}
      {more && <button type="button" onClick={more}>显示更多模型</button>}
    </div>;
}
