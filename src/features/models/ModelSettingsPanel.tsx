import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import type { ReasoningSummary } from "../../generated/app-server/ReasoningSummary";
import type { Model } from "../../generated/app-server/v2/Model";
import { useSettingsDialog } from "../../shared/useSettingsDialog";
import { errorMessage } from "../../shared/errors";
import { chooseModel, modelTitle } from "./modelDirectory";
import { ModelChoices } from "./ModelChoices";
import type { ModelSettings, ProviderSettings, ServiceTier, Verbosity } from "./types";

interface Props {
  settings: ModelSettings;
  providerSettings: ProviderSettings;
  loadModels: () => Promise<Model[]>;
  onManageChannels: () => void;
  switchDisabled?: boolean;
  onClose: () => void;
  onSave: (next: { conversation: ModelSettings; channelId: string; requiresRestart: boolean }) => void | Promise<void>;
}

export function ModelSettingsPanel({
  settings,
  providerSettings,
  loadModels,
  onManageChannels,
  switchDisabled = false,
  onClose,
  onSave,
}: Props) {
  const [draft, setDraft] = useState(settings);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const choicesRef = useRef<HTMLDetailsElement>(null);
  const dialogRef = useSettingsDialog(() => { if (!saving) onClose(); });
  const [catalog, setCatalog] = useState<{ models: Model[]; error?: string }>();
  useEffect(() => {
    if (saving || saveError) return;
    let active = true;
    void loadModels().then(models => {
      if (active) setCatalog({ models: models.filter(item => !item.hidden) });
    }).catch(loadError => {
      if (active) setCatalog({ models: [], error: `模型目录读取失败：${errorMessage(loadError)}` });
    });
    return () => { active = false; };
  }, [loadModels, saving, saveError]);

  const channelId = draft.route?.channelId ?? providerSettings.activeChannelId ?? "";
  const channel = providerSettings.channels.find(item => item.id === channelId);
  const error = saveError || catalog?.error;
  const requiresRestart = draft.verbosity !== channel?.conversation.verbosity;
  const restartBlocked = requiresRestart && switchDisabled;
  const restartHint = restartBlocked ? "有任务正在执行，完成后再保存回答详细程度。" : "";
  const selectedModel = catalog?.models.find(model => model.model === draft.modelId);
  const availableServiceTiers = useMemo(
    () => selectedModel?.serviceTiers.filter((tier) => tier.id === "priority" || tier.id === "flex") ?? [],
    [selectedModel],
  );

  async function save() {
    const { route, ...preferences } = draft;
    const normalizedDraft: ModelSettings = {
      ...preferences, modelId: route?.originalId ?? draft.modelId.trim(),
      serviceTier: !selectedModel || draft.serviceTier === "default" || availableServiceTiers.some((tier) => tier.id === draft.serviceTier)
        ? draft.serviceTier
        : "default",
    };
    setSaveError("");
    setSaving(true);
    try {
      await onSave({ conversation: normalizedDraft, channelId, requiresRestart });
    } catch (error) { setSaveError(errorMessage(error)); }
    finally { setSaving(false); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={() => { if (!saving) onClose(); }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="model-settings-title" tabIndex={-1} className="settings-modal" onMouseDown={(event) => event.stopPropagation()}>
        <header><div><h2 id="model-settings-title">模型与回答偏好</h2></div><button className="close-button" disabled={saving} onClick={onClose} aria-label="关闭高级设置" title="关闭高级设置"><X aria-hidden="true" /></button></header>
        <div className="settings-body" inert={saving}>
          <section className="model-settings-group">
            <div className="channel-picker-header"><h3>新对话默认模型</h3>
              <button className="channel-picker-manage secondary-button" onClick={onManageChannels}>管理渠道<ArrowRight aria-hidden="true" /></button>
            </div>
            <details ref={choicesRef} className="field channel-models">
              <summary title={modelTitle(draft)}>{modelTitle(draft)}</summary>
              {catalog ? <ModelChoices items={catalog.models} selectedId={draft.modelId} onChoose={model => {
                setDraft(chooseModel(draft, model));
                const details = choicesRef.current;
                if (details) {
                  details.open = false;
                  details.querySelector("summary")?.focus();
                }
              }} /> : <span className="model-picker-empty" role="status">正在加载模型…</span>}
            </details>
          </section>
          <section className="model-settings-group"><h3>回答偏好</h3>
          <div className="field"><span>推理摘要</span><div className="segmented five"><button aria-pressed={draft.reasoningSummary === null} className={draft.reasoningSummary === null ? "active" : ""} onClick={() => setDraft({ ...draft, reasoningSummary: null })}>默认</button>{(["auto", "concise", "detailed", "none"] as ReasoningSummary[]).map((summary) => <button key={summary} aria-pressed={draft.reasoningSummary === summary} className={draft.reasoningSummary === summary ? "active" : ""} onClick={() => setDraft({ ...draft, reasoningSummary: summary })}>{summary === "auto" ? "自动" : summary === "concise" ? "简洁" : summary === "detailed" ? "详细" : "关闭"}</button>)}</div></div>
          <div className="field"><span>回答详细程度</span><div className="segmented four"><button aria-pressed={draft.verbosity === null} className={draft.verbosity === null ? "active" : ""} onClick={() => setDraft({ ...draft, verbosity: null })}>默认</button>{(["low", "medium", "high"] as Verbosity[]).map((verbosity) => <button key={verbosity} aria-pressed={draft.verbosity === verbosity} className={draft.verbosity === verbosity ? "active" : ""} onClick={() => setDraft({ ...draft, verbosity })}>{verbosity === "low" ? "简洁" : verbosity === "medium" ? "适中" : "详细"}</button>)}</div></div>
          {(availableServiceTiers.length > 0 || draft.serviceTier !== "default") && <div className="field"><span>服务层级</span><div className="segmented tier-options"><button aria-pressed={draft.serviceTier === "default"} className={draft.serviceTier === "default" ? "active" : ""} onClick={() => setDraft({ ...draft, serviceTier: "default" })}>标准</button>{availableServiceTiers.map((tier) => <button key={tier.id} aria-pressed={draft.serviceTier === tier.id} title={tier.description} className={draft.serviceTier === tier.id ? "active" : ""} onClick={() => setDraft({ ...draft, serviceTier: tier.id as ServiceTier })}>{tier.name || tier.id}</button>)}</div></div>}
          </section>
        </div>
        <footer>
          {!saving && (error || restartHint) && (
            <div className="model-settings-feedback" role={error ? "alert" : "status"}>{error || restartHint}</div>
          )}
          <button className="secondary-button" disabled={saving} onClick={onClose}>取消</button>
          <button className="primary-button" disabled={saving || restartBlocked || !channel || !draft.modelId} onClick={() => void save()}>{saving ? "正在保存" : "保存配置"}</button>
        </footer>
      </section>
    </div>
  );
}
