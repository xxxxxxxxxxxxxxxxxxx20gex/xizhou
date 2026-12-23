import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import type { Model } from "../../generated/app-server/v2/Model";
import type { ModelProtocol, ModelSettings } from "./types";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { ModelChoices } from "./ModelChoices";
import { chooseModel, modelTitle, type ModelChoice } from "./modelDirectory";
import { CompactIconButton } from "../../shared/CompactIconButton";

interface Props {
  settings: ModelSettings;
  protocol?: ModelProtocol | null;
  loadModels: () => Promise<Model[]>;
  onChange: (settings: ModelSettings) => void;
  onAdvanced?: () => void;
  followMain?: { scope: string; active: boolean; select: () => void };
  onClose: () => void;
}

export function ModelQuickPicker({ settings, protocol, loadModels, onChange, onAdvanced, onClose, followMain }: Props) {
  const [catalog, setCatalog] = useState<ModelChoice[] | null>(null);
  const models = useMemo(() => protocol === undefined || !catalog ? catalog
    : catalog.filter(item => item.protocol === protocol), [catalog, protocol]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const rootRef = useDismissiblePopover<HTMLDivElement>({
    open: true,
    onClose,
    isInside: (target): boolean => Boolean(rootRef.current?.closest(".model-picker-anchor")?.contains(target)),
  });
  useEffect(() => {
    let active = true;
    setCatalog(null);
    setFailed(false);
    void loadModels().then((items) => {
      if (active) setCatalog(items.filter((model) => !model.hidden));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [loadModels, attempt]);

  const selected = useMemo(() => models?.find((model) => model.model === settings.modelId || model.id === settings.modelId), [models, settings.modelId]);
  const efforts = selected?.supportedReasoningEfforts
    ?? (settings.reasoningEffort ? [{ reasoningEffort: settings.reasoningEffort, description: settings.reasoningEffort }] : []);

  const followButton = followMain && <button type="button" aria-pressed={followMain.active} onClick={followMain.select}>
    跟随主对话{followMain.active && <Check size={16} aria-hidden="true" />}
  </button>;

  return (
    <div ref={rootRef} className="model-picker-popover" role="dialog" aria-label={`${followMain?.scope ?? ""}模型选择`}>
      <div className="model-picker-section">
        <span className="model-picker-label" title={modelTitle(settings)}>模型{models && models.length > 6 && settings.modelId && ` · ${modelTitle(settings)}`}</span>
        {models ? <ModelChoices items={models} selectedId={followMain?.active ? undefined : selected?.id}
          onChoose={model => onChange(chooseModel(settings, model))}>
          {followButton}
        </ModelChoices> : <div className="model-picker-options">
          {followButton}
          {failed ? <button type="button" onClick={() => setAttempt(value => value + 1)}>目录加载失败，点击重试</button>
            : <span className="model-picker-empty" role="status">正在加载模型…</span>}
        </div>}
      </div>
      {efforts.length > 0 && <div className="model-picker-section">
        <span className="model-picker-label">推理强度</span>
        <div className="model-picker-options compact">
          {efforts.map((option) => <button type="button" key={option.reasoningEffort} title={option.description} aria-pressed={settings.reasoningEffort === option.reasoningEffort} className={settings.reasoningEffort === option.reasoningEffort ? "active" : ""} onClick={() => onChange({ ...settings, reasoningEffort: option.reasoningEffort })}>{option.reasoningEffort}</button>)}
        </div>
      </div>}
      {onAdvanced && <button type="button" className="model-picker-advanced" onClick={onAdvanced}>高级设置 <ChevronRight aria-hidden="true" /></button>}
      <CompactIconButton className="model-picker-close" label="关闭模型选择" icon={<X aria-hidden="true" />} onClick={onClose} />
    </div>
  );
}
