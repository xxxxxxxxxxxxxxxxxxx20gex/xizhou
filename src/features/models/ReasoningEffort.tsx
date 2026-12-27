import { RotateCcw } from "lucide-react";
import "./reasoningEffort.css";

const names: Record<string, string> = {
  none: "关闭", minimal: "极低", low: "低", medium: "中", high: "高", xhigh: "极高", max: "最大",
  ultra: "超强", persistent: "持续",
};

export function effortLabel(value: string | null) {
  return value ? names[value] ?? value : "默认";
}

interface Props {
  levels: string[];
  value: string | null;
  onChange: (value: string | null) => void;
}

export function ReasoningEffort({ levels, value, onChange }: Props) {
  const steps = [null, ...levels];
  const index = Math.max(0, steps.indexOf(value));
  const label = effortLabel(steps[index]);
  return <div className="effort-control" role="group" aria-label="推理强度" data-level={steps[index]}>
    <div className="effort-heading">
      <span>推理强度</span>
      <strong>{label}</strong>
      <button type="button" title="恢复默认" aria-label="恢复默认推理强度" disabled={!index} onClick={() => onChange(null)}>
        <RotateCcw size={14} />
      </button>
    </div>
    <div className="effort-scale" style={{ marginInline: `${50 / steps.length}%` }}>
      <div className="effort-track">
        <div style={{ width: `${100 * index / levels.length}%` }} />
        {steps.map((level, i) => <i key={level ?? "default"} data-on={i <= index} />)}
      </div>
      <input type="range" aria-label="推理强度" aria-valuetext={label} min={0} max={levels.length}
        value={index} onChange={event => onChange(steps[event.currentTarget.valueAsNumber])} />
    </div>
    <div className="effort-labels">
      {steps.map((level, i) => <button type="button" key={level ?? "default"} title={level ?? "跟随默认"}
        aria-pressed={index === i} onClick={() => onChange(level)}>{effortLabel(level)}</button>)}
    </div>
  </div>;
}
