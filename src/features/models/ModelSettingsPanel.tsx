import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, X } from "lucide-react";
import type { Model } from "../../generated/app-server/v2/Model";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { useSettingsDialog } from "../../shared/useSettingsDialog";
import { errorMessage } from "../../shared/errors";
import { modelPreferences } from "./modelPreferences";
import { modelLabel, type ModelChoice } from "./modelDirectory";
import { ModelChoices } from "./ModelChoices";
import type { ModelSettings, ProviderSettings, ServiceTier } from "./types";

export interface AdvancedSettings {
  conversation: ModelSettings;
  channelId: string;
  requiresRestart: boolean;
  routeEffort?: string | null;
}

const effortNames: Record<string, string> = {
  none: "关闭", minimal: "极低", low: "低", medium: "中", high: "高", xhigh: "极高", max: "最大",
  ultra: "超强", persistent: "持续",
};

function PreferenceRow<T extends string | null>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; name: string; description?: string }[];
  onChange: (id: T) => void;
}) {
  return <div className="field">
    <span>{label}</span>
    <div className="segmented tier-options" role="group" aria-label={label}>
      {options.map(option => {
        const active = option.id === value;
        return <button key={option.id ?? "default"} aria-pressed={active} className={active ? "active" : ""}
          title={option.description} onClick={() => onChange(option.id)}>
          {active && <Check aria-hidden="true" />}{option.name}
        </button>;
      })}
    </div>
  </div>;
}

interface Props {
  settings: ModelSettings;
  providerSettings: ProviderSettings;
  loadModels: () => ModelChoice[];
  loadMetadata: (provider?: string) => Promise<Model[]>;
  onManageChannels: () => void;
  switchDisabled?: boolean;
  onClose: () => void;
  onSave: (next: AdvancedSettings) => void | Promise<void>;
}

export function ModelSettingsPanel({
  settings,
  providerSettings,
  loadModels, loadMetadata,
  onManageChannels,
  switchDisabled = false,
  onClose,
  onSave,
}: Props) {
  const [draft, setDraft] = useState(settings);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useDismissiblePopover<HTMLDivElement>({ open: choosing, onClose: () => setChoosing(false) });
  const dialogRef = useSettingsDialog(() => { if (!saving) onClose(); });
  useEffect(() => {
    if (!choosing) return;
    const list = picker.current?.querySelector(".model-picker-options");
    (list?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? list?.querySelector("button"))?.focus();
  }, [choosing, picker]);

  const models = useMemo(() => loadModels(), [loadModels]);
  const channelId = draft.route?.channelId ?? providerSettings.activeChannelId ?? "";
  const channel = providerSettings.channels.find(item => item.id === channelId);
  const id = draft.route?.originalId ?? draft.modelId;
  const label = modelLabel(draft);
  const route = channel?.catalog.kind === "gateway" ? channel.catalog.models.find(item => item.id === id) : undefined;
  const selected = models.find(item => item.model === draft.modelId);
  const protocol = selected?.protocol ?? "responses";
  const native = !!selected && protocol === "responses";
  const provider = selected?.defaults.route?.provider;
  const [catalog, setCatalog] = useState<{ models: Model[]; error?: string }>();
  useEffect(() => {
    if (!native || catalog || saving || saveError) return;
    let active = true;
    void loadMetadata(provider).then(items => {
      if (active) setCatalog({ models: items });
    }).catch(loadError => {
      if (active) setCatalog({ models: [], error: `模型参数读取失败：${errorMessage(loadError)}` });
    });
    return () => { active = false; };
  }, [native, provider, catalog, loadMetadata, saving, saveError]);

  const selectedModel = catalog?.models.find(model => model.model === id || model.id === id);
  const { efforts, summary, verbosity, tiers } = modelPreferences(protocol, id, selectedModel, channel?.baseUrl);
  const [editedEffort, setEditedEffort] = useState<string | null>();
  const savedEffort = native ? draft.reasoningEffort : route?.effort ?? null;
  const effort = editedEffort === undefined ? savedEffort : editedEffort;
  const changedRoute = !native && editedEffort !== undefined && effort !== (route?.effort ?? null);
  const error = saveError || (native && catalog?.error);
  const requiresRestart = changedRoute || (verbosity && draft.verbosity !== channel?.conversation.verbosity);
  const restartBlocked = requiresRestart && switchDisabled;
  const restartHint = restartBlocked ? "有任务正在执行，完成后再保存回答偏好。" : "";

  async function save() {
    const normalizedDraft: ModelSettings = {
      modelId: id,
      reasoningEffort: native && (!selectedModel || efforts.includes(effort ?? "")) ? effort : null,
      reasoningSummary: native && (summary || !selectedModel) ? draft.reasoningSummary : null,
      verbosity: verbosity ? draft.verbosity : channel?.conversation.verbosity ?? null,
      serviceTier: native && (!selectedModel || tiers.some(tier => tier.id === draft.serviceTier)) ? draft.serviceTier : "default",
    };
    setSaveError("");
    setSaving(true);
    try {
      await onSave({ conversation: normalizedDraft, channelId, requiresRestart, ...(changedRoute && { routeEffort: effort }) });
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
            <div ref={picker} className="channel-models model-picker-anchor" onKeyDown={event => {
              if (choosing && event.key === "Tab") setChoosing(false);
            }}>
              <button type="button" ref={trigger} className="channel-model-trigger" title={label}
                aria-label={`新对话默认模型：${label}`} aria-haspopup="dialog" aria-expanded={choosing}
                onClick={() => setChoosing(!choosing)}>
                <span>{label}</span><ChevronDown aria-hidden="true" />
              </button>
              {choosing && <div className="model-picker-popover" role="dialog" aria-label="新对话默认模型">
                <ModelChoices items={models} selectedId={draft.modelId} onChoose={model => {
                  if (draft.modelId !== model.model) {
                    setDraft(model.defaults);
                    setEditedEffort(undefined);
                  }
                  setChoosing(false);
                  trigger.current?.focus();
                }} />
              </div>}
            </div>
          </section>
          {(efforts.length > 0 || tiers.length > 0) && <section className="model-settings-group">
            <h3>回答偏好</h3>
            {efforts.length > 0 && <PreferenceRow<string | null> label="推理强度" value={efforts.includes(effort ?? "") ? effort : null}
              options={[{ id: null, name: "默认" }, ...efforts.map(id => ({ id, name: effortNames[id] ?? id, description: id }))]}
              onChange={setEditedEffort} />}
            {summary && <PreferenceRow<ModelSettings["reasoningSummary"]> label="推理摘要" value={draft.reasoningSummary}
              options={[{ id: null, name: "默认" }, { id: "auto", name: "自动" }, { id: "concise", name: "简洁" },
                { id: "detailed", name: "详细" }, { id: "none", name: "关闭" }]}
              onChange={reasoningSummary => setDraft({ ...draft, reasoningSummary })} />}
            {verbosity && <PreferenceRow<ModelSettings["verbosity"]> label="回答详细程度" value={draft.verbosity}
              options={[{ id: null, name: "默认" }, { id: "low", name: "简洁" }, { id: "medium", name: "适中" }, { id: "high", name: "详细" }]}
              onChange={verbosity => setDraft({ ...draft, verbosity })} />}
            {tiers.length > 0 && <PreferenceRow<ServiceTier> label="服务层级"
              value={tiers.some(tier => tier.id === draft.serviceTier) ? draft.serviceTier : "default"}
              options={[{ id: "default", name: "标准" }, ...tiers.map(tier => ({
                id: tier.id as ServiceTier, name: tier.name === "Fast" ? "快速" : tier.name || tier.id, description: tier.description,
              }))]}
              onChange={serviceTier => setDraft({ ...draft, serviceTier })} />}
          </section>}
        </div>
        <footer>
          {!saving && (error || restartHint) && (
            <div className="model-settings-feedback" role={error ? "alert" : "status"}>{error || restartHint}</div>
          )}
          <button className="secondary-button" disabled={saving} onClick={onClose}>取消</button>
          <button className="primary-button" disabled={saving || restartBlocked || !channel || !selected} onClick={() => void save()}>{saving ? "正在保存" : "保存配置"}</button>
        </footer>
      </section>
    </div>
  );
}
