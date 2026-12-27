import { useEffect, useEffectEvent, useImperativeHandle, useState, type Ref } from "react";
import "./reasoningEffort.css";

const names: Record<string, string> = {
  none: "关闭", minimal: "极低", low: "低", medium: "中", high: "高", xhigh: "极高", max: "最大",
  ultra: "超强", persistent: "持续",
};

export function effortLabel(value: string | null) {
  return value ? names[value] ?? value : "默认";
}

export interface EffortHandle {
  takePending: () => string | null | undefined;
}

interface Props {
  ref?: Ref<EffortHandle>;
  levels: string[];
  value: string | null;
  scope?: string;
  deferKeyboard?: boolean;
  onChange: (value: string | null, source: "keyboard" | "select") => void;
}

const adjustmentKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End", "PageUp", "PageDown"]);

export function ReasoningEffort({ ref, levels, value, scope, deferKeyboard, onChange }: Props) {
  const steps = [null, ...levels];
  const [gesture, setGesture] = useState<"pointer" | "keyboard" | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const index = preview ?? Math.max(0, steps.indexOf(value));

  const commitKeys = useEffectEvent((position: number) => {
    setPreview(null);
    onChange(steps[position], "keyboard");
  });

  // Compatibility routes restart the runtime. Coalesce consecutive key presses.
  useEffect(() => {
    if (gesture || preview === null) return;
    const timer = window.setTimeout(() => commitKeys(preview), 350);
    return () => window.clearTimeout(timer);
  }, [gesture, preview]);

  function cancel() {
    setGesture(null);
    setPreview(null);
  }

  useImperativeHandle(ref, () => ({
    takePending() {
      if (gesture || preview === null) return;
      setPreview(null);
      return steps[preview];
    },
  }));

  function finish(input: HTMLInputElement, kind: "pointer" | "keyboard") {
    if (gesture !== kind) return;
    setGesture(null);
    if (kind === "keyboard" && deferKeyboard) return;
    setPreview(null);
    onChange(steps[input.valueAsNumber], kind === "keyboard" ? "keyboard" : "select");
  }

  return <div className="effort-control" role="group" aria-label="推理强度">
    <div className="effort-heading">
      <span>推理强度</span>
      {scope && <small>{scope}</small>}
    </div>
    <div className="effort-scale" style={{ marginInline: `${50 / steps.length}%` }}>
      <div className="effort-track" aria-hidden="true">
        <div style={{ width: `${100 * index / levels.length}%` }} />
        {steps.map((level, i) => <i key={level ?? "default"} data-on={i <= index} />)}
      </div>
      <input type="range" aria-label="推理强度" aria-valuetext={effortLabel(steps[index])} min={0} max={levels.length}
        value={index} onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          setGesture("pointer");
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={event => finish(event.currentTarget, "pointer")}
        onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={() => { if (gesture) cancel(); }}
        onKeyDown={event => {
          if (adjustmentKeys.has(event.key)) setGesture("keyboard");
        }}
        onKeyUp={event => {
          if (adjustmentKeys.has(event.key)) finish(event.currentTarget, "keyboard");
        }}
        onChange={event => {
          const next = event.currentTarget.valueAsNumber;
          if (gesture) setPreview(next);
          else onChange(steps[next], "keyboard");
        }} />
    </div>
    <div className="effort-labels">
      {steps.map((level, i) => <button type="button" key={level ?? "default"} title={level ?? "恢复默认"}
        aria-pressed={index === i} onPointerDown={cancel} onClick={() => { cancel(); onChange(level, "select"); }}>{effortLabel(level)}</button>)}
    </div>
  </div>;
}
