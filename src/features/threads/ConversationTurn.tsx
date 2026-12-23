import { Fragment, memo, useEffect, useEffectEvent, useMemo, useState } from "react";
import { Check, ChevronRight, CircleAlert, Copy, GitFork, Pencil } from "lucide-react";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { McpToolCallProgressNotification } from "../../generated/app-server/v2/McpToolCallProgressNotification";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { TurnPlanUpdatedNotification } from "../../generated/app-server/v2/TurnPlanUpdatedNotification";
import { formatMessageTimestamp, formatTurnDuration, turnDurationMs } from "./conversationTiming";
import { ActivityDetails } from "./ActivityDetails";
import { TurnActivityGroup, TurnWorkStatus } from "./TurnActivityGroup";
import { TurnProcessEvents } from "./TurnProcessEvents";
import { TurnFileChanges } from "./TurnFileChanges";
import { TurnPlanView } from "./TurnPlanView";
import { writeClipboardText } from "../../shared/clipboard";
import { MarkdownContent } from "./MarkdownContent";
import { AttachmentGallery } from "../attachments/AttachmentGallery";
import { userMessagePresentation } from "../runtime/userMessagePresentation";
import type { ThreadProcessEvent } from "../runtime/sessionState";
import { TurnResourceOutputs } from "./TurnResourceOutputs";
import { AsyncQuestionCard } from "./AsyncQuestionCard";
import { presentedTurnItem } from "./agentMessagePresentation";

interface Props {
  turn: Turn;
  focused?: boolean;
  active: boolean;
  retryingMessage?: string | null;
  canFork: boolean;
  onEditMessage?: (item: Extract<ThreadItem, { type: "userMessage" }>) => void;
  onAnswerQuestions?: (text: string) => Promise<boolean> | boolean;
  questionReplies?: ReadonlyMap<string, string>;
  onFork?: (turnId: string) => void;
  plan?: TurnPlanUpdatedNotification;
  activeItemTurnIds: Record<string, string>;
  mcpProgressByItemId: Record<string, McpToolCallProgressNotification>;
  processEvents?: ThreadProcessEvent[];
  readFile?: (path: string) => Promise<string>;
  pathExists?: (path: string) => Promise<boolean>;
  onOpenPath?: (path: string) => void | Promise<void>;
  onOpenInExplorer?: (path: string) => void | Promise<void>;
  onOpenError?: (message: string) => void;
}

type UserMessageItem = Extract<ThreadItem, { type: "userMessage" }>;
type AgentMessageItem = Extract<ThreadItem, { type: "agentMessage" }>;
type TurnBlock =
  | { type: "user"; item: UserMessageItem }
  | { type: "answer"; item: AgentMessageItem }
  | { type: "activity"; items: ThreadItem[] };

function hasVisibleContent(item: ThreadItem) {
  if (item.type === "reasoning") {
    return item.summary.some((part) => part.trim().length > 0)
      || item.content.some((part) => part.trim().length > 0);
  }
  if (item.type === "agentMessage") return !!item.questions?.length || item.text.trim().length > 0;
  return true;
}

function orderedTurnBlocks(items: ThreadItem[]) {
  const blocks: TurnBlock[] = [];
  let activityItems: ThreadItem[] = [];
  const flushActivity = () => {
    if (activityItems.length === 0) return;
    blocks.push({ type: "activity", items: activityItems });
    activityItems = [];
  };

  items.forEach((item) => {
    if (!hasVisibleContent(item)) return;
    if (item.type === "fileChange") return;
    if (item.type === "userMessage") {
      flushActivity();
      blocks.push({ type: "user", item });
      return;
    }
    if (item.type === "agentMessage" && (item.phase !== "commentary" || item.questions?.length)) {
      flushActivity();
      blocks.push({ type: "answer", item });
      return;
    }
    activityItems.push(item);
  });
  flushActivity();

  const [first, second] = blocks;
  if (first?.type === "activity" && second?.type === "user"
    && first.items.every(item => item.type === "contextCompaction")) {
    return [second, first, ...blocks.slice(2)];
  }
  return blocks;
}

function lastActivityBlockIndex(blocks: TurnBlock[]) {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    if (blocks[index].type === "activity") return index;
  }
  return -1;
}

function completedProcessSummary(items: ThreadItem[], durationMs: number | null) {
  const hasTool = items.some((item) => item.type === "mcpToolCall" || item.type === "dynamicToolCall");
  const hasFileChange = items.some((item) => item.type === "fileChange" && item.status === "completed");
  const hasCommand = items.some((item) => item.type === "commandExecution" && item.status !== "declined");
  const actions = [
    hasTool && "调用了工具",
    hasFileChange && "编辑了文件",
    hasCommand && "运行了命令",
  ].filter((action): action is string => Boolean(action));
  const label = actions.length > 1
    ? `${actions.slice(0, -1).join("、")}并${actions[actions.length - 1]}`
    : actions[0];
  if (durationMs == null) return label ?? "查看过程";
  return `${label ? `${label} · ` : "用时 "}${formatTurnDuration(durationMs, "summary")}`;
}

function MessageTime({ timestamp, durationMs }: { timestamp: string; durationMs?: number | null }) {
  return <span className="message-timing" title={timestamp}>
    {timestamp.slice(0, -3)}{durationMs != null && ` · ${formatTurnDuration(durationMs)}`}
  </span>;
}

function MessageCopyButton({ text, label }: { text: string; label: string }) {
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 1_800);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy() {
    try {
      await writeClipboardText(text);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  }

  const Icon = feedback === "copied" ? Check : feedback === "failed" ? CircleAlert : Copy;
  return <CompactIconButton
    label={feedback === "copied" ? `已${label}` : feedback === "failed" ? "复制失败，点击重试" : label}
    icon={<Icon aria-hidden="true" />}
    onClick={() => void copy()}
  />;
}

const AnswerMarkdown = memo(MarkdownContent);

function Answer({ text, active, onOpenPath, onOpenError }: Pick<Props, "active" | "onOpenPath" | "onOpenError"> & { text: string }) {
  const [shown, setShown] = useState(text);
  // Only coalesce appends. Completion, moderation and replacements must be
  // visible in the same commit; a continuous stream must not defer forever.
  const pending = active && !!shown && text !== shown && text.startsWith(shown);
  const flush = useEffectEvent(() => setShown(text));
  // A delta can land in the same render as a flush, keeping pending true.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(flush, 40);
    return () => window.clearTimeout(timer);
  }, [pending, shown]);
  if (!pending && text !== shown) setShown(text);
  return <AnswerMarkdown className="agent-response" onOpenPath={onOpenPath} onOpenError={onOpenError}>
    {pending ? shown : text}
  </AnswerMarkdown>;
}

export const ConversationTurn = memo(function ConversationTurn({
  turn,
  focused,
  active,
  retryingMessage = null,
  canFork,
  onEditMessage,
  onAnswerQuestions,
  questionReplies,
  onFork,
  plan,
  activeItemTurnIds,
  mcpProgressByItemId,
  processEvents = [],
  readFile,
  pathExists,
  onOpenPath,
  onOpenInExplorer,
  onOpenError,
}: Props) {
  const items = useMemo(() => turn.items.map(item => presentedTurnItem(item, questionReplies)), [turn.items, questionReplies]);
  const blocks = orderedTurnBlocks(items);
  const firstUserMessageId = items.find((item) => item.type === "userMessage")?.id;
  const answerItems = blocks.flatMap(block => block.type === "answer" ? [block.item] : []);
  const firstUserBlockIndex = blocks.findIndex((block) => block.type === "user");
  const firstActivityBlockIndex = blocks.findIndex((block) => block.type === "activity");
  const finalActivityBlockIndex = lastActivityBlockIndex(blocks);
  const finalAnswerBlockIndex = blocks.reduce((lastIndex, block, index) => block.type === "answer" ? index : lastIndex, -1);
  const activityBlocks = blocks.filter((block): block is Extract<TurnBlock, { type: "activity" }> => block.type === "activity");
  const userMessageCount = items.filter((item) => item.type === "userMessage").length;
  const collapseCompletedProcess = !active && turn.status === "completed" && userMessageCount <= 1 && answerItems.length > 0
    && activityBlocks.length > 0 && finalActivityBlockIndex < finalAnswerBlockIndex;
  const durationMs = turnDurationMs(turn);
  const lastAgentMessageId = answerItems[answerItems.length - 1]?.id;
  const answerTiming = formatMessageTimestamp(turn.completedAt);
  const agentText = answerItems.map((item) => item.text).filter(Boolean).join("\n\n");
  const fileChangeItems = items.filter((item): item is Extract<ThreadItem, { type: "fileChange" }> => item.type === "fileChange");

  const processing = active && !turn.id.startsWith("local-turn:") && (
    <TurnWorkStatus active startedAt={turn.startedAt} durationMs={durationMs} retryingMessage={retryingMessage} />
  );
  const generating = (active || turn.status === "inProgress") && !answerTiming && answerItems.length > 0;

  return (
    <section className="conversation-turn" data-status={turn.status}>
      {firstUserBlockIndex !== 0 && processing}
      {plan && firstUserBlockIndex < 0 && <TurnPlanView plan={plan} />}
      {blocks.map((block, blockIndex) => (
        <Fragment key={block.type === "activity" ? `activity:${block.items[0].id}` : block.item.id}>
          {block.type === "user" && (
            <div className="user-message-group" data-message-id={block.item.id}>
              {(() => {
                const message = userMessagePresentation(block.item);
                const started = block.item.id === firstUserMessageId ? turn.startedAt : null;
                const sentTiming = formatMessageTimestamp(block.item.startedAtMs == null ? started : block.item.startedAtMs / 1_000);
                return <>
                  {block.item.content.map(item => item.type === "mention" && item.path.startsWith("plugin://")
                    ? <span className="skill-chip" key={item.path}><span>@{item.name}</span></span> : null)}
                  {(message.files.length > 0 || message.images.length > 0) && readFile && (
                    <AttachmentGallery files={message.files} images={message.images} readFile={readFile} onOpenPath={onOpenPath} align="end" />
                  )}
                  {message.replies ? (
                    <dl className="user-message user-question-reply">
                      {message.replies.map((reply, index) => <div key={index}>
                        <dt>{reply.question}</dt>
                        <dd>{reply.answer}</dd>
                      </div>)}
                    </dl>
                  ) : message.text && <div className="user-message">{message.text}</div>}
                  {(message.text || block.item.id.startsWith("local-user:steer:") || sentTiming) && (
                    <div className="message-meta">
                      {block.item.id.startsWith("local-user:steer:") && <span className="message-status" role="status">{active ? "等待处理" : "尚未确认接收"}</span>}
                      {sentTiming && <MessageTime timestamp={sentTiming} />}
                      {message.text && (
                        <div className="message-actions">
                          <MessageCopyButton text={message.text} label="复制消息" />
                          {onEditMessage && !block.item.id.startsWith("local-user:") && block.item.id === [...items].reverse().find((item) => item.type === "userMessage")?.id && (
                            <CompactIconButton label="编辑后再次发送" icon={<Pencil aria-hidden="true" />} onClick={() => onEditMessage(block.item)} />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>;
              })()}
            </div>
          )}
          {blockIndex === 0 && firstUserBlockIndex === 0 && processing}
          {plan && blockIndex === firstUserBlockIndex && <TurnPlanView plan={plan} />}
          {!active && !collapseCompletedProcess && blockIndex === firstActivityBlockIndex && (
            <TurnWorkStatus active={false} startedAt={turn.startedAt} durationMs={durationMs} />
          )}
          {block.type === "activity" && (
            collapseCompletedProcess
              ? blockIndex === firstActivityBlockIndex && (
                <ActivityDetails className="turn-process-disclosure" eager={focused}
                  summary={<>
                    {completedProcessSummary(items, durationMs)}
                    <ChevronRight aria-hidden="true" />
                  </>}>
                  <div className="turn-process-content">
                    {activityBlocks.map((activityBlock) => (
                      <TurnActivityGroup
                        key={`completed-activity:${activityBlock.items[0].id}`}
                        items={activityBlock.items}
                        active={false}
                        turnId={turn.id}
                        activeItemTurnIds={activeItemTurnIds}
                        mcpProgressByItemId={mcpProgressByItemId}
                        processEvents={activityBlock === activityBlocks[0] ? processEvents : []}
                        readFile={readFile}
                        onOpenPath={onOpenPath}
                        onOpenError={onOpenError}
                      />
                    ))}
                  </div>
                </ActivityDetails>
              )
              : <TurnActivityGroup
                items={block.items}
                active={active && (blockIndex === finalActivityBlockIndex || block.items.some((item) => activeItemTurnIds[item.id] === turn.id))}
                turnId={turn.id}
                activeItemTurnIds={activeItemTurnIds}
                mcpProgressByItemId={mcpProgressByItemId}
                processEvents={blockIndex === firstActivityBlockIndex ? processEvents : []}
                readFile={readFile}
                onOpenPath={onOpenPath}
                onOpenError={onOpenError}
              />
          )}
          {block.type === "answer" && (
            <div className="agent-content" data-message-id={block.item.id}>
              {block.item.text && <Answer text={block.item.text} active={active && block.item.id === lastAgentMessageId && !block.item.moderation && !block.item.questions?.length}
                onOpenPath={onOpenPath} onOpenError={onOpenError} />}
              {block.item.questions && block.item.questions.length > 0 && (
                <AsyncQuestionCard key={block.item.id} itemId={block.item.id} questions={block.item.questions} replies={questionReplies} onSubmit={onAnswerQuestions} />
              )}
              {!active && block.item.id === lastAgentMessageId && (agentText || canFork || answerTiming) && (
                <div className="message-meta">
                  {answerTiming && <MessageTime timestamp={answerTiming} durationMs={firstActivityBlockIndex < 0 ? durationMs : null} />}
                  <div className="message-actions">
                    {agentText && <MessageCopyButton text={agentText} label="复制回答" />}
                    {canFork && <CompactIconButton label="分叉 Session" icon={<GitFork aria-hidden="true" />} onClick={() => onFork?.(turn.id)} />}
                  </div>
                </div>
              )}
            </div>
          )}
        </Fragment>
      ))}
      {!active && <TurnResourceOutputs items={items} readFile={readFile} pathExists={pathExists} onOpenPath={onOpenPath} onOpenInExplorer={onOpenInExplorer} />}
      {active && firstActivityBlockIndex < 0 && <TurnProcessEvents events={processEvents} />}
      {fileChangeItems.length > 0 && <TurnFileChanges items={fileChangeItems} onOpenPath={onOpenPath} onOpenInExplorer={onOpenInExplorer} />}
      {generating && <div className="message-status turn-generating" role="status">生成中</div>}
      {turn.error && <div className="turn-error">{turn.error.message}</div>}
    </section>
  );
});
