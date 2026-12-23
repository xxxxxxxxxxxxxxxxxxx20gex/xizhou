import { ChevronDown, Link2 } from "lucide-react";
import { useRef, useState } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import type { ModelProtocol, ModelSettings } from "./types";
import { modelLabel, modelTitle } from "./modelDirectory";
import { ModelQuickPicker } from "./ModelQuickPicker";

interface Props {
  scope: string;
  settings: ModelSettings;
  loadModels: () => Promise<Model[]>;
  followsMain: boolean;
  protocol?: ModelProtocol | null;
  canFollowMain?: boolean;
  onChange: (model: ModelSettings | null) => void;
  disabled?: boolean;
  running?: boolean;
}

export function ScopedModelPicker({ scope, settings, loadModels, followsMain, protocol, canFollowMain = true, onChange, disabled, running }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const model = modelLabel(settings);
  const title = [followsMain ? "跟随主对话" : `仅当前${scope}`, modelTitle(settings), settings.reasoningEffort, running && "下轮生效"].filter(Boolean).join(" · ");
  return <div className="model-picker-anchor" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button type="button" className="model-button" ref={trigger} disabled={disabled}
      title={title} aria-label={`${scope}模型：${title}`} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(value => !value)}>
      {followsMain && <Link2 aria-hidden="true" size={14} />}
      <span>{model}</span>{settings.route && !followsMain && <small className="model-source">{settings.route.channelName}</small>}{settings.reasoningEffort && <small>{settings.reasoningEffort}</small>}
      <ChevronDown className="chevron-icon" aria-hidden="true" />
    </button>
    {open && <ModelQuickPicker settings={settings} protocol={protocol} loadModels={loadModels}
      onChange={onChange} onClose={() => setOpen(false)}
      followMain={canFollowMain ? { scope, active: followsMain, select: () => {
        onChange(null);
        setOpen(false);
        trigger.current?.focus();
      } } : undefined} />}
  </div>;
}
