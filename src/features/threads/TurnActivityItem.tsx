import { useEffect, useState } from "react";
import { ActivityDetails } from "./ActivityDetails";
import type { SavedCommand } from "../runtime/useHistoryWindow";
import { errorMessage } from "../../shared/errors";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FilePenLine,
  Lightbulb,
  ImagePlus,
  ListChecks,
  Plug,
  Search,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { formatTurnDuration } from "./conversationTiming";
import { ImageAttachmentPreview } from "../attachments/AttachmentGallery";
import { ConversationLink, ConversationText } from "./ConversationLink";
import { localResourcePath } from "./conversationLinks";

type ActivityItem = Exclude<ThreadItem, { type: "imageView" | "contextCompaction" }>;

interface Props {
  item: ActivityItem;
  readFile?: (path: string) => Promise<string>;
}

function durationLabel(durationMs: number | null) {
  if (durationMs === null) return "";
  return formatTurnDuration(durationMs);
}

function jsonPreview(value: unknown) {
  const text = JSON.stringify(value, null, 2) ?? "";
  return text.length > 4_000 ? `${text.slice(0, 4_000)}\n…输出已截断` : text;
}

function activityIcon(item: ActivityItem) {
  switch (item.type) {
    case "reasoning": return <Lightbulb aria-hidden="true" />;
    case "plan": return <ListChecks aria-hidden="true" />;
    case "commandExecution": return <Terminal aria-hidden="true" />;
    case "fileChange": return <FilePenLine aria-hidden="true" />;
    case "mcpToolCall": return <Plug aria-hidden="true" />;
    case "dynamicToolCall": return <Wrench aria-hidden="true" />;
    case "collabAgentToolCall":
    case "subAgentActivity": return <Bot aria-hidden="true" />;
    case "webSearch": return <Search aria-hidden="true" />;
    case "imageGeneration": return <ImagePlus aria-hidden="true" />;
    case "hookPrompt": return <Zap aria-hidden="true" />;
    case "sleep": return <Clock3 aria-hidden="true" />;
    case "enteredReviewMode":
    case "exitedReviewMode": return <CheckCircle2 aria-hidden="true" />;
    case "userMessage":
    case "agentMessage": return null;
  }
}

function summaryHeading(parts: string[]) {
  const firstLine = parts.find(part => part.trim())?.trim().split("\n", 1)[0].trim();
  return firstLine?.replace(/^\*\*(.+)\*\*$/, "$1");
}

function activityTitle(item: ActivityItem) {
  switch (item.type) {
    case "reasoning": return summaryHeading(item.summary) || "分析过程";
    case "plan": return "执行计划";
    case "commandExecution": return item.command;
    case "fileChange": return `编辑了 ${item.changes.length} 个文件`;
    case "mcpToolCall": return `调用工具 · ${item.server} / ${item.tool}`;
    case "dynamicToolCall": return `调用工具 · ${item.namespace ? `${item.namespace} / ` : ""}${item.tool}`;
    case "collabAgentToolCall": return `协作智能体 · ${item.tool}`;
    case "subAgentActivity": return `子智能体 · ${item.kind}`;
    case "webSearch": return `搜索网页 · ${item.query}`;
    case "imageGeneration": return "生成图片";
    case "hookPrompt": return "Hook 提示";
    case "sleep": return "等待";
    case "enteredReviewMode": return "进入代码审查";
    case "exitedReviewMode": return "完成代码审查";
    case "userMessage":
    case "agentMessage": return "";
  }
}

function localizedStatus(status: string) {
  switch (status) {
    case "inProgress": return "运行中";
    case "completed": return "已完成";
    case "failed": return "失败";
    case "declined": return "已拒绝";
    default: return status;
  }
}

function statusText(item: ThreadItem) {
  switch (item.type) {
    case "commandExecution": return `${localizedStatus(item.status)}${durationLabel(item.durationMs) ? ` · ${durationLabel(item.durationMs)}` : ""}`;
    case "fileChange": return localizedStatus(item.status);
    case "mcpToolCall": return `${localizedStatus(item.status)}${durationLabel(item.durationMs) ? ` · ${durationLabel(item.durationMs)}` : ""}`;
    case "dynamicToolCall": return localizedStatus(item.status);
    case "collabAgentToolCall": return localizedStatus(item.status);
    case "imageGeneration": return localizedStatus(item.status);
    default: return "";
  }
}

function ActivityBody({ item, readFile }: Props) {
  switch (item.type) {
    case "reasoning":
      return <pre><ConversationText>{[...item.summary, ...item.content].join("\n")}</ConversationText></pre>;
    case "plan":
      return <p><ConversationText>{item.text}</ConversationText></p>;
    case "commandExecution":
      return <>
        <code className="activity-command">{item.command}</code>
        <small>{item.cwd}</small>
        {item.aggregatedOutput && <pre><ConversationText verbatim>{item.aggregatedOutput}</ConversationText></pre>}
        {item.exitCode !== null && <small>退出码：{item.exitCode}</small>}
      </>;
    case "fileChange":
      return <ul>{item.changes.map((change) => (
        <li key={`${change.path}:${change.kind.type}`}>
          <span data-kind={change.kind.type}>{change.kind.type}</span>
          <code>{change.path}</code>
        </li>
      ))}</ul>;
    case "mcpToolCall":
      return <>
        <pre>{jsonPreview(item.arguments)}</pre>
        {item.result && <pre><ConversationText verbatim>{jsonPreview(item.result)}</ConversationText></pre>}
        {item.error && <pre className="activity-error"><ConversationText verbatim>{jsonPreview(item.error)}</ConversationText></pre>}
      </>;
    case "dynamicToolCall":
      return <>
        <pre>{jsonPreview(item.arguments)}</pre>
        {item.contentItems && <pre><ConversationText verbatim>{jsonPreview(item.contentItems)}</ConversationText></pre>}
      </>;
    case "collabAgentToolCall":
      return <>
        {item.prompt && <p><ConversationText>{item.prompt}</ConversationText></p>}
        {item.receiverThreadIds.length > 0 && <small>目标：{item.receiverThreadIds.join(", ")}</small>}
      </>;
    case "subAgentActivity":
      return <code>{item.agentPath || item.agentThreadId}</code>;
    case "webSearch":
      return <>{item.results && <pre><ConversationText verbatim>{jsonPreview(item.results)}</ConversationText></pre>}</>;
    case "imageGeneration": {
      const path = item.savedPath && localResourcePath(item.savedPath);
      return <>
        {item.revisedPrompt && <p><ConversationText>{item.revisedPrompt}</ConversationText></p>}
        {readFile && path && <ImageAttachmentPreview path={path} name={path.split(/[\\/]/).pop() || "生成图片"} readFile={readFile} />}
        {item.savedPath && <code><ConversationLink href={item.savedPath}>{path ?? item.savedPath}</ConversationLink></code>}
      </>;
    }
    case "hookPrompt":
      return <pre>{jsonPreview(item.fragments)}</pre>;
    case "sleep":
      return <pre>{jsonPreview(item)}</pre>;
    case "enteredReviewMode":
    case "exitedReviewMode":
      return <p><ConversationText>{item.review}</ConversationText></p>;
    case "userMessage":
    case "agentMessage":
      return null;
  }
}

function SavedOutput({ load }: { load: () => Promise<string> }) {
  const [result, setResult] = useState<{ text?: string; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void load().then(text => { if (current) setResult({ text }); })
      .catch(error => { if (current) setResult({ error: errorMessage(error) }); });
    return () => { current = false; };
  }, [load, attempt]);
  return result.text !== undefined ? <pre><ConversationText verbatim>{result.text}</ConversationText></pre> :
    result.error ? <div role="alert">{result.error}
      <button type="button" className="secondary-button" onClick={() => { setResult({}); setAttempt(n => n + 1); }}>重试</button>
    </div> : <small role="status">正在读取输出…</small>;
}

export function TurnActivityItem({ item, readFile }: Props) {
  const readOutput = item.type === "commandExecution" ? (item as SavedCommand).readOutput : undefined;
  if (item.type === "userMessage" || item.type === "agentMessage") return null;
  if (item.type === "reasoning" && !item.content.length && item.summary.length === 1 && !item.summary[0].trim().includes("\n")) {
    return <div className="activity-note activity-reasoning-note">
      {activityIcon(item)}<span><ConversationText>{summaryHeading(item.summary) ?? ""}</ConversationText></span>
    </div>;
  }
  const itemClass = item.type === "commandExecution" ? " activity-command-card" : "";
  return (
    <ActivityDetails className={`activity-card${itemClass}`}
      summary={<>
        <span className="activity-icon">{activityIcon(item)}</span>
        <strong>{activityTitle(item)}</strong>
        {statusText(item) && <small>{statusText(item)}</small>}
        <i><ChevronDown aria-hidden="true" /></i>
      </>}>
      <div className="activity-body">
        <ActivityBody item={item} readFile={readFile} />
        {readOutput && <SavedOutput load={readOutput} />}
      </div>
    </ActivityDetails>
  );
}
