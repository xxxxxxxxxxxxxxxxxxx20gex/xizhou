import { useMemo } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import type { ModelProtocol, ModelSettings } from "./types";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { ModelChoices } from "./ModelChoices";
import { chooseModel, modelLabel, type ModelChoice } from "./modelDirectory";
import { CompactIconButton } from "../../shared/CompactIconButton";

interface Props {
  settings: ModelSettings;
  protocol?: ModelProtocol | null;
  modelProvider?: string;
  loadModels: (protocol?: ModelProtocol | null, provider?: string) => ModelChoice[];
  onChange: (settings: ModelSettings) => void;
  onAdvanced?: () => void;
  followMain?: { scope: string; active: boolean; select: () => void };
  onClose: () => void;
}

export function ModelQuickPicker({ settings, protocol, modelProvider, loadModels, onChange, onAdvanced, onClose, followMain }: Props) {
  const provider = protocol ? modelProvider ?? settings.route?.provider : undefined;
  const models = useMemo(() => loadModels(protocol, provider), [loadModels, protocol, provider]);
  const rootRef = useDismissiblePopover<HTMLDivElement>({
    open: true,
    onClose,
    isInside: (target): boolean => Boolean(rootRef.current?.closest(".model-picker-anchor")?.contains(target)),
  });
  const followButton = followMain && <button type="button" aria-pressed={followMain.active} onClick={followMain.select}>
    跟随主对话{followMain.active && <Check size={16} aria-hidden="true" />}
  </button>;

  return (
    <div ref={rootRef} className="model-picker-popover" role="dialog" aria-label={`${followMain?.scope ?? ""}模型选择`}>
      <div className="model-picker-section">
        <span className="model-picker-label" title={modelLabel(settings)}>模型</span>
        <ModelChoices items={models} selectedId={followMain?.active ? undefined : settings.modelId}
          onChoose={model => {
            onChange(chooseModel(settings, model));
            rootRef.current?.closest(".model-picker-anchor")?.querySelector<HTMLButtonElement>(".model-button")?.focus();
            onClose();
          }}>
          {followButton}
        </ModelChoices>
      </div>
      {onAdvanced && <button type="button" className="model-picker-advanced" onClick={onAdvanced}>高级设置 <ChevronRight aria-hidden="true" /></button>}
      <CompactIconButton className="model-picker-close" label="关闭模型选择" icon={<X aria-hidden="true" />} onClick={onClose} />
    </div>
  );
}
