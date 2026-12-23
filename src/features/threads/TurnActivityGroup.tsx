import { useEffect, useState } from "react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { McpToolCallProgressNotification } from "../../generated/app-server/v2/McpToolCallProgressNotification";
import { formatTurnDuration } from "./conversationTiming";
import { CommandDrawer } from "./CommandDrawer";
import { TurnActivityItem } from "./TurnActivityItem";
import { MarkdownContent } from "./MarkdownContent";
import type { ThreadProcessEvent } from "../runtime/sessionState";
import { TurnProcessEvents } from "./TurnProcessEvents";

interface Props {
  items: ThreadItem[];
  active: boolean;
  turnId: string;
  activeItemTurnIds: Record<string, string>;
  mcpProgressByItemId: Record<string, McpToolCallProgressNotification>;
  processEvents?: ThreadProcessEvent[];
  readFile?: (path: string) => Promise<string>;
  onOpenPath?: (path: string) => void | Promise<void>;
  onOpenError?: (message: string) => void;
}

interface StatusProps {
  active: boolean;
  startedAt: number | null;
  durationMs: number | null;
  retryingMessage?: string | null;
}

export function TurnWorkStatus({ active, startedAt, durationMs, retryingMessage }: StatusProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active || startedAt === null) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [active, startedAt]);

  const elapsedMs = active && startedAt !== null
    ? Math.max(0, now - startedAt * 1_000)
    : durationMs;
  const duration = elapsedMs === null ? "" : ` ${formatTurnDuration(elapsedMs)}`;
  return (
    <div className="turn-work-status" role={active ? "status" : undefined}>
      <span className={`turn-activity-indicator${active ? " active" : ""}`} aria-hidden="true" />
      <strong>{`${active ? "正在处理" : "已处理"}${duration}`}</strong>
      {active && retryingMessage && <small className="turn-retry-status">{retryingMessage}</small>}
    </div>
  );
}

export function TurnActivityGroup({ items, active, turnId, activeItemTurnIds, mcpProgressByItemId, processEvents = [], readFile, onOpenPath, onOpenError }: Props) {
  const activeItem = [...items].reverse().find((item) => activeItemTurnIds[item.id] === turnId);
  const activeProgress = activeItem ? mcpProgressByItemId[activeItem.id]?.message : null;
  const activityBlocks: Array<ThreadItem | { type: "commandDrawer"; items: Extract<ThreadItem, { type: "commandExecution" }>[] }> = [];
  let commandItems: Extract<ThreadItem, { type: "commandExecution" }>[] = [];
  const flushCommands = () => {
    if (commandItems.length === 0) return;
    activityBlocks.push({ type: "commandDrawer", items: commandItems });
    commandItems = [];
  };
  items.forEach((item) => {
    if (item.type === "commandExecution") commandItems.push(item);
    else {
      flushCommands();
      activityBlocks.push(item);
    }
  });
  flushCommands();

  return (
    <section className="turn-activity-stream" role={active ? "status" : undefined} aria-live={active ? "polite" : undefined}>
      <div className="turn-activity-list">
        {activityBlocks.map((item) => item.type === "commandDrawer" ? (
          <CommandDrawer items={item.items} key={`command-drawer:${item.items[0].id}`} />
        ) : item.type === "agentMessage" ? (
          <div key={item.id} data-message-id={item.id}>
            <MarkdownContent className="turn-commentary" onOpenPath={onOpenPath} onOpenError={onOpenError}>{item.text}</MarkdownContent>
          </div>
        ) : (
          <TurnActivityItem item={item} key={item.id} readFile={readFile} />
        ))}
        {activeProgress && <div className="turn-native-progress">{activeProgress}</div>}
        <TurnProcessEvents events={processEvents} />
      </div>
    </section>
  );
}
