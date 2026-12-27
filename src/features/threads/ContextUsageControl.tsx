import { ChartNoAxesColumn } from "lucide-react";
import { useState } from "react";
import "./ContextUsageControl.css";
import { contextUsageView, type ContextUsage } from "./contextUsage";

interface ContextUsageControlProps {
  usage: ContextUsage | null;
  running: boolean;
  onCompact: () => Promise<void>;
}
const tokenFormatter = new Intl.NumberFormat("zh-CN");

function formatTokens(tokens: number) {
  return tokenFormatter.format(tokens);
}

export function ContextUsageControl({ usage, running, onCompact }: ContextUsageControlProps) {
  const [requesting, setRequesting] = useState(false);
  const view = usage && contextUsageView(usage);
  const percentage = view?.percentage ?? null;
  const disabled = running || requesting;
  const actionText = requesting
    ? "正在请求压缩…"
    : running
      ? "当前任务完成后可以压缩"
      : "点击压缩当前上下文";
  const contextText = !view
    ? "暂无用量记录"
    : view.contextWindow === null || percentage === null
      ? `${formatTokens(view.contextTokens)} tokens · 模型未上报上下文窗口`
      : `${formatTokens(view.contextTokens)} / ${formatTokens(view.contextWindow)} tokens · ${percentage.toFixed(1)}%`;
  const sessionText = view && `会话累计：${formatTokens(view.sessionTokens)} tokens`;
  const label = `当前上下文 ${contextText}${sessionText ? "，" + sessionText : ""}。${actionText}`;

  async function compact() {
    if (disabled) return;
    setRequesting(true);
    try {
      await onCompact();
    } finally {
      setRequesting(false);
    }
  }

  return (
    <button
      type="button"
      className="context-usage"
      data-high={percentage !== null && percentage >= 80}
      aria-disabled={disabled}
      onClick={() => void compact()}
      aria-label={label}
    >
      <ChartNoAxesColumn aria-hidden="true" />
      {percentage === null ? "—" : `${Math.round(percentage)}%`}
      <span role="tooltip">
        <strong>当前上下文</strong>
        <span>{contextText}</span>
        {sessionText && <span>{sessionText}</span>}
        <em>{actionText}</em>
      </span>
    </button>
  );
}
