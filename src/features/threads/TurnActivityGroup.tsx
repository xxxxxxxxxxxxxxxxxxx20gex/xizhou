import { useEffect, useState } from "react";
import { ChevronDown, Images, ListCollapse } from "lucide-react";
import { ImageAttachmentPreview } from "../attachments/AttachmentGallery";
import { ActivityDetails } from "./ActivityDetails";
import { ConversationLink } from "./ConversationLink";
import { localResourcePath } from "./conversationLinks";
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

type ViewedImage = Extract<ThreadItem, { type: "imageView" }>;
type ActivityBlock =
  | Exclude<ThreadItem, { type: "commandExecution" | "imageView" }>
  | { type: "commands"; items: Extract<ThreadItem, { type: "commandExecution" }>[] }
  | { type: "images"; items: ViewedImage[] };

function activityBlocks(items: ThreadItem[]) {
  const blocks: ActivityBlock[] = [];
  for (const item of items) {
    const previous = blocks[blocks.length - 1];
    if (item.type === "commandExecution") {
      if (previous?.type === "commands") previous.items.push(item);
      else blocks.push({ type: "commands", items: [item] });
    } else if (item.type === "imageView") {
      if (previous?.type === "images") previous.items.push(item);
      else blocks.push({ type: "images", items: [item] });
    } else blocks.push(item);
  }
  return blocks;
}

function ViewedImages({ items, active, readFile }: Pick<Props, "active" | "readFile"> & { items: ViewedImage[] }) {
  return <ActivityDetails className="image-drawer" summary={<>
    <Images aria-hidden="true" />
    <span>{active ? "正在查看" : "已查看"} {items.length} 张图片</span>
    <ChevronDown aria-hidden="true" />
  </>}>
    <div className="viewed-images">
      {items.map(item => {
        const path = localResourcePath(item.path);
        const name = path?.split(/[\\/]/).pop() || item.path;
        return <div key={item.id}>
          {path && readFile && <ImageAttachmentPreview path={path} name={name} readFile={readFile} />}
          <ConversationLink href={item.path} title={path ?? item.path}>{name}</ConversationLink>
        </div>;
      })}
    </div>
  </ActivityDetails>;
}

export function TurnActivityGroup({ items, active, turnId, activeItemTurnIds, mcpProgressByItemId, processEvents = [], readFile }: Props) {
  const isRunning = (item: ThreadItem) => active && activeItemTurnIds[item.id] === turnId;
  const activeItem = active && [...items].reverse().find(isRunning);
  const activeProgress = activeItem ? mcpProgressByItemId[activeItem.id]?.message : null;

  return (
    <section className="turn-activity-stream" role={active ? "status" : undefined} aria-live={active ? "polite" : undefined}>
      <div className="turn-activity-list">
        {activityBlocks(items).map((item) => item.type === "commands" ? (
          <CommandDrawer items={item.items} key={`command-drawer:${item.items[0].id}`} />
        ) : item.type === "images" ? (
          <ViewedImages key={item.items[0].id} items={item.items} active={item.items.some(isRunning)} readFile={readFile} />
        ) : item.type === "contextCompaction" ? (
          <div key={item.id} className="activity-note"><ListCollapse aria-hidden="true" />
            {isRunning(item) ? "正在压缩上下文" : "上下文已压缩"}
          </div>
        ) : item.type === "agentMessage" ? (
          <div key={item.id} data-message-id={item.id}>
            <MarkdownContent className="turn-commentary">{item.text}</MarkdownContent>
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
