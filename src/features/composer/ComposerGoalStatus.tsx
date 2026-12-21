import { useRef, useState } from "react";
import { Target, X } from "lucide-react";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import type { AgentSession } from "../runtime/useAgentSession";
import { errorMessage } from "../../shared/errors";
import "./ComposerGoalStatus.css";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { formatTurnDuration } from "../threads/conversationTiming";

interface Props {
  goal: ThreadGoal;
  onClear: () => void;
  onChange: AgentSession["setThreadGoal"];
  running?: boolean;
}

const STATUS_LABELS: Record<ThreadGoal["status"], string> = {
  active: "进行中",
  paused: "已暂停",
  blocked: "受阻",
  usageLimited: "用量受限",
  budgetLimited: "预算受限",
  complete: "已完成",
};

export function ComposerGoalStatus({ goal, onClear, onChange, running }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState(goal);
  const [objective, setObjective] = useState("");
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = goal.status === "active";
  const changed = objective.trim() !== original.objective;
  const limit = budget.trim() ? Number(budget) : null;
  const invalid = limit !== null && (!/^\d+$/.test(budget) || !Number.isSafeInteger(limit) || limit <= 0);
  const budgetChanged = limit !== original.tokenBudget;
  const stale = goal.objective !== original.objective || goal.tokenBudget !== original.tokenBudget;
  function open() {
    setOriginal(goal);
    setObjective(goal.objective);
    setBudget(String(goal.tokenBudget ?? ""));
    setError("");
    dialog.current?.showModal();
  }
  async function apply(toggle: boolean) {
    if (busy || stale) return;
    setBusy(true);
    try {
      await onChange({
        threadId: goal.threadId,
        ...(toggle ? { status: active ? "paused" : "active" } : {
          ...(changed && { objective: objective.trim(), status: "paused" }),
          ...(budgetChanged && { tokenBudget: limit }),
        }),
      });
      dialog.current?.close();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return (
    <>
    <div className="composer-goal-status" role="group" aria-label="当前目标">
      <Target aria-hidden="true" />
      <button type="button" className="goal-summary" aria-haspopup="dialog" onClick={open}>
        <strong title={goal.objective}>目标：{goal.objective}</strong>
        <span>{STATUS_LABELS[goal.status]}</span>
        {goal.timeUsedSeconds > 0 && <time>{formatTurnDuration(goal.timeUsedSeconds * 1000)}</time>}
      </button>
      <CompactIconButton label={`清除当前目标：${goal.objective}`} title="清除当前目标" icon={<X aria-hidden="true" />} onClick={onClear} />
    </div>
    <dialog ref={dialog} aria-label="管理目标" className="goal-editor" onCancel={e => { if (busy) e.preventDefault(); }}>
      <header><b>当前目标</b><small>已用 {goal.tokensUsed.toLocaleString()} Token</small></header>
      <label>目标内容<textarea rows={4} value={objective} disabled={busy} onChange={e => setObjective(e.target.value)} /></label>
      <label>Token 预算<input inputMode="numeric" placeholder="不限" value={budget} disabled={busy} aria-invalid={invalid} onChange={e => setBudget(e.target.value)} /></label>
      {invalid && <p role="alert">预算须为正整数，留空表示不限。</p>}
      {changed && <p>修改内容会重置用量并暂停目标，保存后可继续。</p>}
      {running && <p>暂停只阻止后续自动执行。要中断当前回合，请使用停止按钮。</p>}
      {goal.status === "blocked" && <p>目标受阻，请查看最近回复并补充所需信息。</p>}
      {goal.status === "budgetLimited" && <p>已达到目标预算，请调整预算后继续。</p>}
      {goal.status === "usageLimited" && <p>渠道用量受限，请在额度恢复后继续。</p>}
      {(error || stale) && <p role="alert">{stale ? "目标已变化，请关闭后重新打开。" : error}</p>}
      <footer>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>关闭</button>
        {changed || budgetChanged || invalid
          ? <button type="button" className="primary-button" disabled={busy || stale || invalid || !objective.trim()} onClick={() => void apply(false)}>保存</button>
          : goal.status !== "complete" && <button type="button" className="primary-button" disabled={busy || stale} onClick={() => void apply(true)}>{active ? "暂停" : "继续"}</button>}
      </footer>
    </dialog>
    </>
  );
}
