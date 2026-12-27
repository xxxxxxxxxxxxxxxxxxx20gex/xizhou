import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { Model } from "../../generated/app-server/v2/Model";
import { errorMessage } from "../../shared/errors";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { modelPreferences } from "./modelPreferences";
import { effortLabel, ReasoningEffort, type EffortHandle } from "./ReasoningEffort";
import type { ModelSettings, ProviderSettings } from "./types";

interface Props {
  model: ModelSettings;
  settings: ProviderSettings;
  disabled: boolean;
  busy: boolean;
  loadMetadata: (provider?: string) => Promise<Model[]>;
  onOpen: () => void;
  onApply: (value: string | null) => Promise<boolean>;
}

export function EffortPicker({ model, settings, disabled, busy, loadMetadata, onOpen, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [meta, setMeta] = useState<Model | null>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dismissAfterSave = useRef(false);
  const control = useRef<EffortHandle>(null);
  const root = useDismissiblePopover<HTMLDivElement>({ open, onClose: dismiss });
  const restoreFocus = useRef<HTMLElement | null>(null);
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
    if (!open || loading || saving) return;
    const target = restoreFocus.current ?? root.current?.querySelector("input");
    restoreFocus.current = null;
    if (target?.isConnected && (document.activeElement === document.body || root.current?.contains(document.activeElement))) {
      target.focus({ preventScroll: true });
    }
  }, [open, root, loading, saving]);

  if (!channel || (!native && route?.protocol !== protocol) || (!efforts.length && !open)) return null;
  const blocked = disabled || (!native && busy);
  const needsSave = (next: string | null) => next !== value || !!error;

  function dismiss(reason: "escape" | "outside") {
    const pending = reason === "outside" ? control.current?.takePending() : undefined;
    if (saving) dismissAfterSave.current = true;
    else if (pending !== undefined && !blocked && needsSave(pending)) {
      dismissAfterSave.current = true;
      void apply(pending);
    } else setOpen(false);
  }

  async function apply(next: string | null) {
    if (blocked || saving || loading || !needsSave(next)) return;
    // Inert drops focus during a slow save. Tab may already have moved off the slider.
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && root.current?.contains(focused)) restoreFocus.current = focused;
    setSaving(true);
    try {
      if (!await onApply(next)) return;
      setError("");
      if (dismissAfterSave.current) setOpen(false);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      dismissAfterSave.current = false;
      setSaving(false);
    }
  }

  return <div ref={root}>
    <button type="button" className="effort-trigger" aria-haspopup="dialog" aria-expanded={open}
      disabled={blocked || saving} title={!native && busy ? "任务完成后可调整渠道推理强度" : "推理强度"}
      aria-label={`推理强度：${effortLabel(value)}`} onClick={() => {
        if (open) return dismiss("outside");
        onOpen();
        restoreFocus.current = null;
        setError("");
        setOpen(true);
      }}><SlidersHorizontal aria-hidden="true" />{effortLabel(value)}</button>
    {open && <div className="model-picker-popover effort-popup" role="dialog" aria-label={`${id} 推理强度`}>
      <div inert={blocked || saving || loading} aria-busy={saving || loading}>
        {efforts.length ? <ReasoningEffort ref={control} levels={efforts} value={value} onChange={apply} deferKeyboard={!native}
          scope={saving ? "正在应用…" : loading ? "正在读取…" : native ? "当前对话" : "渠道共用"} />
          : <span>该型号没有可调档位</span>}
      </div>
      {error && <div role="alert">{error}</div>}
    </div>}
  </div>;
}
