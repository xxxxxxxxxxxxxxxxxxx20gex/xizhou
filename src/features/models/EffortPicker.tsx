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
  const trigger = useRef<HTMLButtonElement>(null);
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
    if (open && (loading || saving)) return;
    const target = restoreFocus.current ?? (open ? root.current?.querySelector("input") : null);
    restoreFocus.current = null;
    if (target?.isConnected && (document.activeElement === document.body || root.current?.contains(document.activeElement))) {
      target.focus({ preventScroll: true });
    }
  }, [open, root, loading, saving]);

  if (!channel || (!native && route?.protocol !== protocol) || (!efforts.length && !open)) return null;
  const blocked = disabled || (!native && busy);
  function dismiss(reason: "escape" | "outside") {
    if (saving) return;
    const pending = reason === "outside" ? control.current?.takePending() : undefined;
    if (pending === undefined || blocked) setOpen(false);
    else void apply(pending, "outside");
  }

  async function apply(next: string | null, source: "keyboard" | "select" | "outside") {
    if (blocked || saving || loading) return;
    if (next !== value || error) {
      // Inert drops focus during a slow save. Tab may already have moved off the slider.
      const focused = document.activeElement;
      if (source === "keyboard" && focused instanceof HTMLElement && root.current?.contains(focused)) {
        restoreFocus.current = focused;
      }
      setSaving(true);
      try {
        if (!await onApply(next)) return;
        setError("");
      } catch (reason) {
        setError(errorMessage(reason));
        return;
      } finally { setSaving(false); }
    }
    if (source !== "keyboard") {
      restoreFocus.current = source === "select" ? trigger.current : null;
      setOpen(false);
    }
  }

  return <div ref={root}>
    <button ref={trigger} type="button" className="effort-trigger" aria-haspopup="dialog" aria-expanded={open}
      disabled={blocked || saving} title={!native && busy ? "任务完成后可调整渠道推理强度" : "推理强度"}
      aria-label={`推理强度：${effortLabel(value)}`} onClick={() => {
        if (open) return dismiss("outside");
        onOpen();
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
