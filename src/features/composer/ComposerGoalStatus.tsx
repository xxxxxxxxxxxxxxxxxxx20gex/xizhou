import { useLayoutEffect, useRef, useState, type Ref } from "react";
import { CirclePause, CirclePlay, Pencil, Target, Trash2 } from "lucide-react";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { formatTurnDuration } from "../threads/conversationTiming";
import "./ComposerGoalStatus.css";

interface Props {
  goal: ThreadGoal;
  onClear: () => void;
  onToggle: () => void;
  onEdit: () => void;
  editRef?: Ref<HTMLButtonElement>;
  editing?: boolean;
  busy?: boolean;
  running?: boolean;
}

const STATUS_LABELS: Record<ThreadGoal["status"], string> = {
  active: "目标进行中",
  paused: "目标已暂停",
  blocked: "目标受阻",
  usageLimited: "用量受限",
  budgetLimited: "预算受限",
  complete: "目标已完成",
};

export function ComposerGoalStatus({ goal, onClear, onToggle, onEdit, editRef, editing, busy, running }: Props) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const trash = useRef<HTMLButtonElement>(null);
  const active = goal.status === "active";
  const toggle = active ? "暂停目标" : "继续目标";

  useLayoutEffect(() => {
    if (confirming) cancel.current?.focus({ preventScroll: true });
  }, [confirming]);

  function dismiss() {
    setConfirming(false);
    trash.current?.focus({ preventScroll: true });
  }

  return (
    <div className="composer-goal-status" role="group" aria-label="当前目标">
      <button type="button" className="goal-summary" aria-expanded={editing} aria-controls="workspace-inspector"
        onClick={onEdit} title={goal.objective}>
        <Target aria-hidden="true" />
        <span>{STATUS_LABELS[goal.status]}</span>
        <strong title={goal.objective}>{goal.objective}</strong>
      </button>
      {goal.timeUsedSeconds > 0 && <time>{formatTurnDuration(goal.timeUsedSeconds * 1000)}</time>}
      <CompactIconButton className="goal-clear" ref={trash} label="清除当前目标" icon={<Trash2 aria-hidden="true" />}
        disabled={busy} onClick={() => setConfirming(true)} />
      {goal.status !== "complete" && <CompactIconButton label={toggle}
        title={running && active ? "暂停目标，当前回合仍会继续" : toggle}
        icon={active ? <CirclePause aria-hidden="true" /> : <CirclePlay aria-hidden="true" />}
        disabled={busy} onClick={onToggle} />}
      <CompactIconButton label="编辑目标" icon={<Pencil aria-hidden="true" />} onClick={onEdit}
        ref={editRef} aria-expanded={editing} aria-controls="workspace-inspector" />
      {confirming && <div className="goal-confirm" role="group" aria-label="确认清除目标"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setConfirming(false); }}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); dismiss(); } }}>
        <span>清除当前目标？</span>
        <button type="button" className="secondary-button" ref={cancel} onClick={dismiss}>取消</button>
        <button type="button" className="goal-confirm-clear" disabled={busy}
          onClick={() => { setConfirming(false); onClear(); }}>清除</button>
      </div>}
    </div>
  );
}
