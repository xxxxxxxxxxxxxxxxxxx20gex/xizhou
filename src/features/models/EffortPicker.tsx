import { useEffect, useState } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import { errorMessage } from "../../shared/errors";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { modelPreferences } from "./modelPreferences";
import { effortLabel, ReasoningEffort } from "./ReasoningEffort";
import type { ModelSettings, ProviderSettings } from "./types";

interface Props {
  model: ModelSettings;
  settings: ProviderSettings;
  disabled: boolean;
  busy: boolean;
  loadMetadata: (provider?: string) => Promise<Model[]>;
  onOpen: () => void;
  onApply: (value: string | null) => Promise<void>;
}

export function EffortPicker({ model, settings, disabled, busy, loadMetadata, onOpen, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [meta, setMeta] = useState<Model | null>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const root = useDismissiblePopover<HTMLDivElement>({ open, onClose: () => { if (!saving) setOpen(false); } });
  const { originalId: id, protocol, provider, channelId } = model.route!;
  const native = protocol === "responses";
  const channel = settings.channels.find(item => item.id === channelId);
  const route = channel?.catalog.kind === "gateway" ? channel.catalog.models.find(item => item.id === id) : undefined;
  const value = native ? model.reasoningEffort : route?.effort ?? null;
  const { efforts } = modelPreferences(protocol, id, meta ?? undefined, channel?.baseUrl);
  const loading = native && meta === undefined && !error;

  useEffect(() => {
    if (!open || !native || meta !== undefined) return;
    let active = true;
    void loadMetadata(provider).then(models => {
      if (active) setMeta(models.find(item => item.model === id || item.id === id) ?? null);
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [open, native, meta, provider, id, loadMetadata]);

  useEffect(() => {
    if (open) root.current?.querySelector("input")?.focus();
  }, [open, root, loading]);

  if (!channel || (!native && route?.protocol !== protocol) || (!efforts.length && !open)) return null;
  const blocked = disabled || (!native && busy);
  async function apply() {
    setSaving(true);
    try {
      await onApply(draft);
      setOpen(false);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setSaving(false); }
  }

  return <div ref={root}>
    <button type="button" className="effort-trigger" aria-haspopup="dialog" aria-expanded={open}
      disabled={blocked || saving} title={!native && busy ? "任务完成后可调整渠道推理强度" : "推理强度"}
      aria-label={`推理强度：${effortLabel(value)}`} onClick={() => {
        onOpen();
        setError("");
        setDraft(value);
        setOpen(!open);
      }}>{effortLabel(value)}</button>
    {open && <div className="model-picker-popover effort-popup" role="dialog" aria-label={`${id} 推理强度`}>
      <div inert={saving || loading}>
        {efforts.length ? <ReasoningEffort levels={efforts} value={draft} onChange={setDraft} /> : <span>该型号没有可调档位</span>}
      </div>
      {error && <div role="alert">{error}</div>}
      {!!efforts.length && <footer>
        <button type="button" className="primary-button" disabled={loading || saving || blocked || draft === value || (draft !== null && !efforts.includes(draft))}
          onClick={() => void apply()}>{loading ? "读取档位…" : saving ? "保存中…" : native ? "应用到当前对话" : "保存到渠道模型"}</button>
      </footer>}
    </div>}
  </div>;
}
