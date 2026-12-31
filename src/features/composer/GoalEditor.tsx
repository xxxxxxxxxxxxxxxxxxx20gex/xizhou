import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, Gauge, Target, Undo2, X } from "lucide-react";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import type { AgentSession } from "../runtime/useAgentSession";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { PanelExpandIcon, SidebarIcon } from "../../shared/PanelIcons";
import { errorMessage } from "../../shared/errors";
import "./GoalEditor.css";

interface GoalDraft {
  original: ThreadGoal;
  objective: string;
  budget: string;
  error?: string;
}

interface Props {
  goal: ThreadGoal | null;
  editing: boolean;
  threadId?: string;
  editorRef: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  maximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onHide: () => void;
  onSave: (change: Parameters<AgentSession["setThreadGoal"]>[0]) => Promise<void>;
}

const guidance: Partial<Record<ThreadGoal["status"], string>> = {
  blocked: "目标受阻，请查看最近的回复并补充信息。",
  budgetLimited: "已达到目标预算，调整预算后可继续。",
  usageLimited: "用量受限，额度恢复后可继续。",
};

const updated = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// Keep unfinished edits per thread in this view, without re-rendering the workbench on every keystroke.
export function GoalEditor({ goal, threadId: activeId, editing, ...props }: Props) {
  const [drafts, setDrafts] = useState(() => new Map<string, GoalDraft>());
  const lastThread = useRef<string | undefined>(undefined);
  const current = goal?.threadId;
  useEffect(() => {
    // A switch can briefly show no goal while Core reads the next thread.
    if (!current && activeId && activeId === lastThread.current) {
      setDrafts(saved => {
        if (!saved.has(activeId)) return saved;
        const next = new Map(saved);
        next.delete(activeId);
        return next;
      });
    }
    lastThread.current = current;
  }, [current, activeId]);
  if (!goal || !editing) return null;
  const { threadId, createdAt } = goal;
  const cached = drafts.get(threadId);

  function update(next?: GoalDraft) {
    setDrafts(current => {
      const copy = new Map(current);
      copy.delete(threadId);
      if (next) {
        copy.set(threadId, next);
        if (copy.size > 64) copy.delete(copy.keys().next().value!);
      }
      return copy;
    });
  }

  return <GoalFields {...props} key={JSON.stringify([threadId, createdAt])} goal={goal}
    draft={cached?.original.createdAt === createdAt ? cached : undefined} update={update} />;
}

function GoalFields({
  goal, draft, update, editorRef, busy, maximized, onToggleMaximize, onClose, onHide, onSave,
}: Omit<Props, "editing" | "goal"> & { goal: ThreadGoal; draft?: GoalDraft; update: (next?: GoalDraft) => void }) {
  const [showBudget, setShowBudget] = useState(() => goal.status === "budgetLimited" ||
    (draft !== undefined && draft.budget !== String(goal.tokenBudget ?? "")));
  const budgetToggle = useRef<HTMLButtonElement>(null);
  const { original, objective, budget } = draft ?? {
    original: goal, objective: goal.objective, budget: String(goal.tokenBudget ?? ""),
  };
  const limit = budget === "" ? null : Number(budget);
  const invalid = limit !== null && (!/^\d+$/.test(budget) || !Number.isSafeInteger(limit) || limit <= 0);
  const changed = objective.trim() !== original.objective.trim();
  const budgetChanged = limit !== original.tokenBudget;
  const stale = original.objective !== goal.objective || original.tokenBudget !== goal.tokenBudget;
  const canSave = !busy && !stale && !invalid && !!objective.trim() && (changed || budgetChanged);

  function edit(text: string, amount: string) {
    update(text === original.objective && amount === String(original.tokenBudget ?? "")
      ? undefined : { original, objective: text, budget: amount });
  }

  async function save() {
    if (!canSave) return;
    try {
      await onSave({
        threadId: goal.threadId,
        ...(changed && { objective: objective.trim(), status: "paused" }),
        ...(budgetChanged && { tokenBudget: limit }),
      });
      update();
    } catch (cause) {
      update({ original, objective, budget, error: errorMessage(cause) });
    }
  }

  return <section className="goal-editor" aria-label="编辑目标" onKeyDown={event => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!event.repeat) void save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (showBudget) {
        setShowBudget(false);
        budgetToggle.current?.focus();
      } else onClose();
    }
  }}>
    <header>
      <div className="goal-tab">
        <Target aria-hidden="true" /><h2>编辑目标</h2>
        <CompactIconButton label="关闭目标编辑" onClick={onClose} icon={<X aria-hidden="true" />} />
      </div>
      <CompactIconButton label={maximized ? "恢复侧边栏宽度" : "最大化侧边栏"} onClick={onToggleMaximize}
        icon={<PanelExpandIcon expanded={maximized} />} />
      <CompactIconButton label="收起目标编辑" onClick={onHide} icon={<SidebarIcon />} />
    </header>
    <div className="goal-toolbar">
      <span role="status">{changed || budgetChanged ? "未保存" : "更新于 " + updated.format(goal.updatedAt * 1000)}</span>
      <CompactIconButton label={stale ? "载入最新目标" : "撤销更改"} disabled={!draft || busy}
        icon={<Undo2 aria-hidden="true" />} onClick={() => update()} />
      <button type="button" className="primary-button" disabled={!canSave}
        aria-keyshortcuts="Control+s" title="保存 (Ctrl+S)" onClick={save}>保存</button>
    </div>
    <textarea aria-label="目标内容" ref={editorRef} value={objective} readOnly={busy} placeholder="描述你的目标…"
      onChange={event => edit(event.target.value, budget)} />
    {stale ? <p role="alert">目标已更新。请先保留需要的文字，再载入最新目标。</p>
      : draft?.error ? <p role="alert">{draft.error}</p>
      : changed ? <p>保存后将暂停目标并重置用量。</p>
      : guidance[goal.status] && <p>{guidance[goal.status]}</p>}
    <footer>
      <button type="button" className="secondary-button goal-usage" ref={budgetToggle} aria-expanded={showBudget}
        onClick={() => setShowBudget(value => !value)}>
        <Gauge aria-hidden="true" />
        <span>已用 {goal.tokensUsed.toLocaleString()}{goal.tokenBudget !== null && " / " + goal.tokenBudget.toLocaleString()} Token</span>
        预算<ChevronDown aria-hidden="true" />
      </button>
      {showBudget && <label>Token 预算
        <input inputMode="numeric" placeholder="不限" value={budget} readOnly={busy} aria-invalid={invalid}
          onChange={event => edit(objective, event.target.value)} />
      </label>}
      {invalid && <p role="alert">预算须为正整数，留空表示不限。</p>}
    </footer>
  </section>;
}
