import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { VENDORS, activeChannel, createChannel, generateChannelId, vendorDescriptor } from "./channels";
import { addSelected, channelFromDraft, editChannel, type ChannelDraft } from "./channelDraft";
import type { Channel, ChannelSecretChange, DiscoveredModel, ModelProtocol, ProviderSettings, VendorId } from "./types";
import { GatewayDirectory, protocols } from "./GatewayDirectory";
import { runtimeChange } from "./gatewayModels";
import { SettingsSyncError } from "./useProviderSettingsSave";

interface Props {
  settings: ProviderSettings;
  onSave: (settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange) => Promise<void>;
  keyedChannels?: string[];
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

export function ProviderChannelsPanel({ settings, onSave, switchDisabled = false, syncError, keyedChannels = [] }: Props) {
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<ChannelProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const probeRequest = useRef(0);

  const current = activeChannel(settings);
  const existing = settings.channels.find(channel => channel.id === draft?.id) ?? null;
  const changedAddress = existing && draft && destination(existing.baseUrl) !== destination(draft.baseUrl);
  const needsKey = !!changedAddress && keyedChannels.includes(existing.id) && !apiKey.trim();
  const overLimit = !!draft && draft.models.length + draft.pending.length > 1000;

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
        baseUrl, protocol: draft.protocol,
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
      if (ok && models) {
        const available = new Set(models.filter(model => !model.toolOnly).map(model => model.id));
        setDraft(current => current && { ...current, directory: models, pending: current.pending.filter(item => available.has(item.id)) });
        setRevision(value => value + 1);
      }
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
      setDraft(null);
      setApiKey("");
    } catch (error) {
      if (error instanceof SettingsSyncError) {
        setApiKey("");
        setDraft(null);
      }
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
    const channel = channelFromDraft(draft, existing);
    if (!channel.name) channel.name = hostOf(channel.baseUrl);
    if (!draft.models.length && !draft.pending.length) {
      setStatus("请先添加模型，再保存渠道。");
      return;
    }
    // A new API root is a different destination for old threads, even under the same display name.
    if (changedAddress) channel.id = generateChannelId(channel.vendor, settings.channels);
    const channels = existing
      ? settings.channels.map(item => item.id === existing.id ? channel : item)
      : [...settings.channels, channel];
    // A fresh installation has one OpenAI placeholder without a key. Only supersede that placeholder.
    const firstConnected = apiKey.trim() && !keyedChannels.length && settings.channels.length === 1 &&
      current?.vendor === "openai" && current.catalog.kind === "vendorDefault" &&
      current.baseUrl === vendorDescriptor("openai").defaultBaseUrl;
    const next = { ...settings, channels, activeChannelId: firstConnected || current?.id === existing?.id
      ? channel.id : current?.id ?? channel.id };
    const change = apiKey.trim() ? { channelId: channel.id, secret: apiKey.trim() } : undefined;
    const requiresRestart = runtimeChange(settings, next, change);
    if (requiresRestart && switchDisabled) {
      setStatus("有任务正在执行，请在完成后保存。");
      return;
    }

    if (apiKey && !isTauri()) {
      setStatus("密钥只能在桌面应用中保存");
      return;
    }
    await commit(next, requiresRestart, change);
  }

  async function remove(channel: Channel) {
    if (switchDisabled) {
      setPendingDelete(null);
      setStatus("有任务正在执行，请在完成后删除渠道。");
      return;
    }
    const channels = settings.channels.filter((current) => current.id !== channel.id);
    const activeChannelId = settings.activeChannelId === channel.id
      ? channels.find(item => keyedChannels.includes(item.id))?.id ?? channels[0]?.id ?? null
      : settings.activeChannelId;
    setPendingDelete(null);
    await commit({ ...settings, channels, activeChannelId }, true, { channelId: channel.id, secret: null });
  }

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
      </div> : null}
      {!draft && (
        <section className="preferences-group channel-list" aria-label="已配置渠道">
          {settings.channels.length === 0 && <p className="channel-empty">尚未配置渠道</p>}
          {settings.channels.map((channel) => (
            <article className="channel-row" key={channel.id} aria-label={channel.name}>
              <div className="channel-row-main">
                <div className="channel-row-title">
                  <strong title={channel.name}>{channel.name}</strong>
                  <span>{channel.catalog.kind === "gateway" ? `${channel.catalog.models.length} 个模型` : vendorDescriptor(channel.vendor).label}</span>
                </div>
                <small title={channel.baseUrl}>
                  {hostOf(channel.baseUrl)} · {keyedChannels.includes(channel.id) ? channel.conversation.modelId || "内置目录" : "未保存密钥"}
                </small>
              </div>
              <div className="channel-row-actions">
                {channel.id === current?.id && <span className="channel-active-flag">{syncError ? "待同步" : "新对话默认"}</span>}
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
                  <span>删除渠道和密钥后，历史对话保留，继续发送前需重选模型。</span>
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
              const restored = existing && destination(baseUrl) === destination(existing.baseUrl);
              const models = changed && restored ? editChannel(existing).models : [];
              setDraft({ ...draft, baseUrl, ...(changed && {
                directory: undefined, models, pending: [], modelId: restored ? existing.conversation.modelId : "",
              }) });
            }} /></label>
            <label className="preferences-field"><span>API Key</span><input type="password" value={apiKey} onChange={event => {
              resetProbe();
              setApiKey(event.target.value);
              if (draft.directory) setDraft({ ...draft, directory: undefined, pending: [] });
            }} placeholder={changedAddress || draft.isNew ? "填写此地址的 API Key" : "保留为空则继续使用已保存的密钥"} autoComplete="off" /></label>
            <div className="preferences-field">
              <span>接入方式</span>
              <div className="channel-connection">
                <select aria-label="接入方式" value={draft.protocol} onChange={event => {
                  resetProbe();
                  setDraft({ ...addSelected(draft), protocol: event.target.value as ModelProtocol, directory: undefined });
                }}>
                  {Object.entries(protocols).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select>
                <button type="button" className="secondary-button" disabled={probing || needsKey} onClick={() => void testConnection()}>
                  {probing ? "正在获取…" : draft.directory ? "刷新模型" : "获取模型"}
                </button>
              </div>
            </div>
          </div>
          <GatewayDirectory key={`${draft.id}/${draft.protocol}/${revision}/${!!draft.directory}`} draft={draft} onChange={next => {
            setStatus("");
            setProbe(null);
            setDraft(next);
          }} />
          <div className="channel-editor-actions">
            {status ? <span role="alert" className="form-status">{status}</span>
              : needsKey ? <span role="status">地址已更改，请重新填写 API Key。</span>
              : probe ? <span className={`channel-probe ${probe.ok ? "ok" : "error"}`} role="status">
                {probe.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}{probe.message}</span>
              : <span>密钥保存在 Windows 凭据管理器中</span>}
            <button type="button" className="secondary-button" disabled={busy} onClick={() => openDraft(null)}>取消</button>
            <button type="button" className="primary-button" disabled={busy || probing || needsKey || overLimit} onClick={() => void saveDraft()}>
              {busy ? "正在保存" : draft.pending.length ? "添加并保存" : "保存渠道"}</button>
          </div>
        </section>
      )}
      {status && !draft && !syncError && <div role="alert" className="form-status">{status}</div>}
    </div>
  );
}
