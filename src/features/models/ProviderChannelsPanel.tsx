import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { VENDORS, activeChannel, createChannel, vendorDescriptor } from "./channels";
import { channelFromDraft, editChannel, refreshDirectory, type ChannelDraft } from "./channelDraft";
import type { Channel, ChannelSecretChange, DiscoveredModel, ProviderSettings, VendorId } from "./types";
import { GatewayDirectory } from "./GatewayDirectory";
import { routingChanged } from "./gatewayModels";

interface Props {
  settings: ProviderSettings;
  onSave: (settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange) => Promise<void>;
  /** 有回合正在执行时禁止切换渠道：切换必然重启执行核心。 */
  switchDisabled?: boolean;
  syncError?: string;
}

/** 目录可读不代表拥有模型调用权限。 */
interface ChannelProbeReport {
  status: number;
  modelCount: number | null;
  models?: DiscoveredModel[];
  message: string;
}

interface ChannelProbe {
  ok: boolean;
  message: string;
}

function isTauri() {
  return "__TAURI_INTERNALS__" in window;
}

function destination(url: string) {
  return url.trim().replace(/\/+$/, "");
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

export function ProviderChannelsPanel({ settings, onSave, switchDisabled = false, syncError }: Props) {
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [keyedChannels, setKeyedChannels] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<ChannelProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const probeRequest = useRef(0);
  const [presenceError, setPresenceError] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke<string[]>("channel_secret_presence")
      .then((ids) => { if (active) { setKeyedChannels(ids); setPresenceError(""); } })
      .catch((error) => { if (active) setPresenceError(errorMessage(error)); });
    return () => { active = false; };
  }, [syncError]);

  const current = activeChannel(settings);
  const existing = settings.channels.find(channel => channel.id === draft?.id) ?? null;
  const changedAddress = existing && draft && destination(existing.baseUrl) !== destination(draft.baseUrl);
  const needsKey = !!changedAddress && keyedChannels.includes(existing.id) && !apiKey.trim();

  function resetProbe() {
    probeRequest.current++;
    setProbing(false);
    setProbe(null);
  }

  function openDraft(next: ChannelDraft | null) {
    if (busy) return;
    setApiKey("");
    resetProbe();
    setStatus("");
    setPendingDelete(null);
    setDraft(next);
  }

  function addChannel(vendor: VendorId) {
    const channel = createChannel(vendor, settings.channels);
    openDraft({ ...editChannel(channel), name: vendor === "gateway" ? "" : channel.name, isNew: true });
  }

  async function testConnection() {
    if (!draft) return;
    const baseUrl = draft.baseUrl.trim();
    if (!baseUrl) {
      setProbe({ ok: false, message: "请先填写 Base URL" });
      return;
    }
    if (!isTauri()) {
      setProbe({ ok: false, message: "连接测试只能在桌面应用中运行" });
      return;
    }
    setStatus("");
    const request = ++probeRequest.current;
    setProbing(true);
    setProbe(null);
    try {
      const report = await invoke<ChannelProbeReport>("test_channel_connection", {
        baseUrl,
        channelId: draft.isNew ? null : draft.id,
        secret: apiKey.trim() ? apiKey : null,
      });
      if (request !== probeRequest.current) return;
      const ok = report.status >= 200 && report.status < 300 && report.modelCount != null;
      const models = report.models;
      if (ok && models && !models.some(model => !model.toolOnly)) {
        setProbe({ ok: false, message: "未找到对话模型，原配置已保留。" });
        return;
      }
      setProbe({ ok, message: report.message });
      if (ok && models) setDraft(current => current && refreshDirectory(current, models));
    } catch (error) {
      if (request === probeRequest.current) setProbe({ ok: false, message: errorMessage(error) });
    } finally {
      if (request === probeRequest.current) setProbing(false);
    }
  }

  async function commit(next: ProviderSettings, requiresRestart: boolean, secretChange?: ChannelSecretChange) {
    resetProbe();
    setBusy(true);
    setStatus("");
    try {
      await onSave(next, requiresRestart, secretChange);
      if (secretChange) setKeyedChannels((ids) => secretChange.secret === null
        ? ids.filter((id) => id !== secretChange.channelId)
        : [...new Set([...ids, secretChange.channelId])]);
      setDraft(null);
      setApiKey("");
    } catch (error) {
      setStatus(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft || busy) return;
    if ((!draft.name.trim() && draft.vendor !== "gateway") || !draft.baseUrl.trim()) {
      setStatus("渠道名称与 Base URL 不能为空");
      return;
    }
    const channel = channelFromDraft(draft, existing, draft.id === current?.id);
    if (!channel.name) channel.name = hostOf(channel.baseUrl);
    if ((draft.rows || draft.vendor === "gateway" || draft.vendor === "yunyi") &&
        (channel.catalog.kind !== "gateway" || !channel.catalog.models.some(m => m.id === channel.conversation.modelId))) {
      setStatus(draft.rows ? "请在列表中选择默认模型。" : "请获取模型，或手动填写模型 ID。");
      return;
    }
    const channels = existing
      ? settings.channels.map((current) => (current.id === channel.id ? channel : current))
      : [...settings.channels, channel];
    const activeChannelId = current?.id ?? channel.id;
    const baseUrlChanged = Boolean(existing) && existing?.baseUrl !== channel.baseUrl;
    const requiresRestart = activeChannelId === channel.id && (Boolean(apiKey) || !existing || baseUrlChanged || routingChanged(existing?.catalog, channel.catalog));

    if (requiresRestart && switchDisabled) {
      setStatus("有回合正在执行，完成或中断后再修改会重启执行核心的渠道");
      return;
    }

    if (apiKey && !isTauri()) {
      setStatus("密钥只能在桌面应用中保存");
      return;
    }
    await commit({ ...settings, channels, activeChannelId }, requiresRestart, apiKey ? { channelId: channel.id, secret: apiKey } : undefined);
  }

  async function remove(channel: Channel) {
    if (switchDisabled && settings.activeChannelId === channel.id) {
      setPendingDelete(null);
      setStatus("有回合正在执行，完成或中断后再删除当前生效的渠道");
      return;
    }
    const channels = settings.channels.filter((current) => current.id !== channel.id);
    const activeChannelId = settings.activeChannelId === channel.id
      ? channels[0]?.id ?? null
      : settings.activeChannelId;
    setPendingDelete(null);
    await commit({ ...settings, channels, activeChannelId }, settings.activeChannelId === channel.id, { channelId: channel.id, secret: null });
  }

  const defaultMissing = draft?.rows && !draft.rows.some(row => row.enabled && row.id === draft.modelId);
  const hasNativeCatalog = draft?.vendor === "openai" || draft?.vendor === "deepseek";
  return (
    <div className="preferences-section preferences-providers">
      <header className="channels-heading">
        <h3>{draft ? (draft.isNew ? "新增渠道" : "编辑渠道") : "模型渠道"}</h3>
        {!draft && <button className="secondary-button" type="button" disabled={busy} onClick={() => addChannel("gateway")}>
          <Plus aria-hidden="true" />新增渠道
        </button>}
        {draft?.isNew && <label className="channel-preset">预设
          <select aria-label="渠道预设" disabled={busy} value={draft.vendor} onChange={e => addChannel(e.target.value as VendorId)}>
            {VENDORS.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.label}</option>)}
          </select>
        </label>}
      </header>
      {!draft && syncError ? <div className="channel-sync-failure">
        <span role="alert">{status || syncError}</span>
        <button type="button" className="secondary-button" disabled={busy || switchDisabled} onClick={() => void commit(settings, false)}>{busy ? "同步中…" : "重试同步"}</button>
      </div> : !draft && <p>一个渠道可切换多个模型。切换渠道会重启执行核心。</p>}
      {!draft && (
        <section className="preferences-group channel-list" aria-label="已配置渠道">
          {settings.channels.length === 0 && <p className="channel-empty">尚未配置渠道</p>}
          {settings.channels.map((channel) => (
            <article className={`channel-row ${channel.id === current?.id ? "active" : ""}`} key={channel.id} aria-label={channel.name}>
              <div className="channel-row-main">
                <div className="channel-row-title">
                  <strong title={channel.name}>{channel.name}</strong>
                  <span>{channel.catalog.kind === "gateway" ? `${channel.catalog.models.length} 个模型` : vendorDescriptor(channel.vendor).label}</span>
                </div>
                <small title={channel.baseUrl}>
                  {hostOf(channel.baseUrl)} · {channel.conversation.modelId || "目录默认模型"} · {keyedChannels.includes(channel.id) ? "已保存密钥" : "未保存密钥"}
                </small>
              </div>
              <div className="channel-row-actions">
                {channel.id === current?.id
                  ? <span className="channel-active-flag">{busy ? "同步中" : syncError ? "待同步" : <><Check aria-hidden="true" />当前</>}</span>
                  : <button
                      className="secondary-button"
                      type="button"
                      disabled={busy || switchDisabled}
                      title={switchDisabled ? "有回合正在执行，完成或中断后再切换渠道" : `切换到 ${channel.name}`}
                      onClick={() => void commit({ ...settings, activeChannelId: channel.id }, true)}
                    >激活</button>}
                <CompactIconButton
                  label={`编辑 ${channel.name}`}
                  icon={<Pencil aria-hidden="true" />}
                  title="编辑渠道"
                  disabled={busy}
                  onClick={() => openDraft(editChannel(channel))}
                />
                <CompactIconButton disabled={busy} label={`删除 ${channel.name}`} title="删除渠道" className="danger"
                  icon={<Trash2 aria-hidden="true" />} onClick={() => setPendingDelete(channel.id)} />
              </div>
              {pendingDelete === channel.id && (
                <div className="channel-confirm">
                  <span>删除后该渠道的密钥也会移除，历史对话不受影响。</span>
                  <button type="button" className="secondary-button" onClick={() => setPendingDelete(null)}>取消</button>
                  <button type="button" disabled={busy} className="secondary-button danger-button" onClick={() => void remove(channel)}>确认删除</button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}
      {draft && (
        <section className="channel-editor" inert={busy} onChange={() => setStatus("")}>
          <div className="channel-fields">
            <label className="preferences-field"><span>名称</span><input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder={draft.vendor === "gateway" ? "留空使用服务地址" : "渠道名称"} /></label>
            <label className="preferences-field"><span>Base URL</span><input value={draft.baseUrl} placeholder="https://example.com/v1" onChange={event => {
              resetProbe();
              const baseUrl = event.target.value;
              const changed = destination(baseUrl) !== destination(draft.baseUrl);
              if (changed) setApiKey("");
              setDraft({ ...draft, baseUrl, ...(changed && {
                rows: undefined, tools: undefined, missing: undefined, modelId: "",
              }) });
            }} /></label>
            <label className="preferences-field"><span>API Key</span><input type="password" value={apiKey} onChange={event => {
              resetProbe();
              setApiKey(event.target.value);
              if (draft.tools) {
                const saved = existing && !changedAddress ? editChannel(existing) : null;
                setDraft({ ...draft, rows: saved?.rows, modelId: saved?.modelId ?? "", tools: undefined, missing: undefined });
              }
            }} placeholder={changedAddress || draft.isNew ? "填写此地址的 API Key" : "保留为空则继续使用已保存的密钥"} autoComplete="off" /></label>
            <div className="channel-connection">
              {probe ? <small className={`channel-probe ${probe.ok ? "ok" : "error"}`} role="status">
                {probe.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}{probe.message}
              </small> : <small className="preferences-hint">{needsKey ? "地址已更改，请重新填写 API Key。" : "密钥保存在 Windows 凭据管理器中。"}</small>}
              <button type="button" className="secondary-button" disabled={probing || needsKey} onClick={() => void testConnection()}>{probing ? "正在获取…" : "获取模型"}</button>
            </div>
          </div>
          {draft.rows ? <GatewayDirectory
            rows={draft.rows} modelId={draft.modelId} tools={draft.tools}
            onChange={(rows, modelId) => {
              setStatus("");
              setDraft({ ...draft, rows, modelId, missing: draft.missing?.filter(row => row.id !== modelId) });
            }}
            onUseNative={hasNativeCatalog ? () => {
              setStatus("");
              resetProbe();
              setDraft({ ...draft, rows: undefined, modelId: "", tools: undefined, missing: undefined });
            } : undefined}
          /> : <div className="channel-manual">
            <label className="preferences-field"><span>模型 ID</span><input value={draft.modelId} maxLength={256}
              onChange={event => setDraft({ ...draft, modelId: event.target.value })}
              placeholder={hasNativeCatalog ? "留空使用内置目录的默认模型" : "获取模型，或手动输入模型 ID"} /></label>
            {draft.modelId.trim() && <button type="button" className="secondary-button" onClick={() => {
              const id = draft.modelId.trim();
              setDraft({ ...draft, modelId: id, rows: [{ id, protocol: "responses", enabled: true, manual: true }] });
            }}>添加到列表</button>}
          </div>}
          <div className="channel-editor-actions">
            {status ? <span role="alert" className="form-status">{status}</span>
              : defaultMissing ? <span role="alert">{draft.modelId ? `原默认模型 ${draft.modelId} 不可用，请重新选择。` : "请调整协议后选择默认模型。"}</span>
              : draft.missing?.length ? <span role="status">保存将移除 {draft.missing.length} 个已不在对话目录中的模型。</span>
              : draft.rows?.some(item => item.enabled && item.protocol !== "responses") && <span>部分模型使用本机协议转换</span>}
            <button type="button" className="secondary-button" disabled={busy} onClick={() => openDraft(null)}>取消</button>
            <button type="button" className="primary-button" disabled={busy || probing || needsKey || defaultMissing} onClick={() => void saveDraft()}>{busy ? "正在保存" : "保存渠道"}</button>
          </div>
        </section>
      )}
      {!draft && presenceError && <div role="alert" className="form-status">{presenceError}</div>}
      {status && !draft && !syncError && <div role="alert" className="form-status">{status}</div>}
    </div>
  );
}
