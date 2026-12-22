import { memo, useMemo } from "react";
import { ArrowDown, ArrowDownToLine, ArrowUp } from "lucide-react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { userMessagePresentation } from "../runtime/userMessagePresentation";

interface Props {
  messages: (Extract<ThreadItem, { type: "userMessage" }> | undefined)[];
  visibleIndex: number;
  showControls: boolean;
  hasNewActivity: boolean;
  onTurn: (index: number) => void;
  onLatest: () => void;
}

export const TimelineNavigation = memo(function TimelineNavigation({
  messages, visibleIndex, showControls, hasNewActivity, onTurn, onLatest,
}: Props) {
  const links = useMemo(() => messages.flatMap((message, index) => {
    if (!message) return [];
    const text = userMessagePresentation(message).text.replace(/\s+/g, " ").trim();
    return [{ index, label: text || `第 ${index + 1} 条用户消息` }];
  }), [messages]);
  let active = 0;
  while (active + 1 < links.length && links[active + 1].index <= visibleIndex) active++;
  const previous = links[active - 1];
  const next = links[active + 1];

  return <>
    {links.length > 1 && (
      <nav className="user-message-navigation" aria-label="用户消息导航">
        {links.map((link, index) => (
          <button key={link.index} type="button" className={index === active ? "active" : undefined}
            onClick={() => onTurn(link.index)} aria-label={`跳到消息：${link.label}`} title={link.label}>
            <span aria-hidden="true" />
          </button>
        ))}
      </nav>
    )}
    {showControls && (
      <nav className="timeline-scroll-controls" aria-label="消息滚动控制">
        <button className="timeline-scroll-button" type="button" disabled={!previous}
          onClick={() => onTurn(previous.index)} aria-label="跳转到上一个用户消息" title="上一个用户消息">
          <ArrowUp aria-hidden="true" />
        </button>
        <button className="timeline-scroll-button" type="button" disabled={!next}
          onClick={() => onTurn(next.index)} aria-label="跳转到下一个用户消息" title="下一个用户消息">
          <ArrowDown aria-hidden="true" />
        </button>
        <button className="timeline-scroll-button timeline-latest-button" type="button" onClick={onLatest}
          aria-label="返回最新" title={hasNewActivity ? "有新内容 · 返回最新" : "返回最新"}>
          <ArrowDownToLine aria-hidden="true" />
        </button>
      </nav>
    )}
  </>;
}, (a, b) => a.visibleIndex === b.visibleIndex && a.showControls === b.showControls
  && a.hasNewActivity === b.hasNewActivity && a.onTurn === b.onTurn && a.onLatest === b.onLatest
  && a.messages.length === b.messages.length && a.messages.every((message, i) => message === b.messages[i]));
