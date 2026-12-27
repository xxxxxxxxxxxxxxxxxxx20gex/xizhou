import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { Channel as IpcChannel, invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AlertTriangle, Check, ExternalLink, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { errorMessage } from "../../shared/errors";
import { CompactIconButton } from "../../shared/CompactIconButton";
import { VENDORS, activeChannel, createChannel, generateChannelId, vendorDescriptor } from "./channels";
import { channelFromDraft, editChannel, refreshDirectory, type ChannelDraft } from "./channelDraft";
import type { Channel, ChannelSecretChange, DiscoveredModel, ProviderSettings, VendorId } from "./types";
import { GatewayDirectory } from "./GatewayDirectory";
import { runtimeChange } from "./gatewayModels";
import { SettingsSyncError } from "./useProviderSettingsSave";

interface Props {
  settings: ProviderSettings;
  onSave: (settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange) => Promise<void>;
  keyedChannels?: string[];
  switchDisabled?: boolean;
  syncError?: string;
  backRef?: Ref<HTMLButtonElement>;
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

const yunyi = vendorDescriptor("yunyi");
const yunyiHome = new URL("/", yunyi.defaultBaseUrl);
const openAiOrigin = new URL(vendorDescriptor("openai").defaultBaseUrl).origin;

function channelAddress(baseUrl: string) {
  try {
    const { host, origin } = new URL(baseUrl);
    return { host, origin, isYunyi: origin === yunyiHome.origin };
  } catch {
    return { host: baseUrl, isYunyi: false };
  }
}

// 旧版改地址后可能留下“OpenAI 官方”。保留用户自定义名称和原渠道身份。
function displayChannel(channel: Channel): Channel {
  const legacyOpenAi = channel.vendor === "openai" && channel.name === "OpenAI 官方";
  const yunyiPreset = channel.vendor === "yunyi" && channel.name === yunyi.label;
  if (!legacyOpenAi && !yunyiPreset) return channel;
  const { origin, host, isYunyi } = channelAddress(channel.baseUrl);
  if (origin === (legacyOpenAi ? openAiOrigin : yunyiHome.origin)) return channel;
  return { ...channel, name: isYunyi ? yunyi.label : host };
}

export function ProviderChannelsPanel({ settings, onSave, switchDisabled = false, syncError, keyedChannels = [], backRef }: Props) {
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<ChannelProbe | null>(null);
  const [probing, setProbing] = useState<"auto" | "manual" | null>(null);
  const probeRequest = useRef<IpcChannel<DiscoveredModel[]> | null>(null);
  const probeTimer = useRef<number | undefined>(undefined);

  const cancelProbe = useCallback(() => {
    window.clearTimeout(probeTimer.current);
    const request = probeRequest.current;
    probeRequest.current = null;
    if (request) void invoke("cancel_channel_probe", { id: request.id })
      .catch(() => console.warn("模型目录请求取消失败"));
  }, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) window.clearTimeout(probeTimer.current); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      cancelProbe();
    };
  }, [cancelProbe]);

  const current = activeChannel(settings);
  const existing = settings.channels.find(channel => channel.id === draft?.id) ?? null;
  const changedAddress = existing && draft && destination(existing.baseUrl) !== destination(draft.baseUrl);
  const hasStoredKey = !!existing && keyedChannels.includes(existing.id);
  const needsKey = !!changedAddress && hasStoredKey && !apiKey.trim();

  function yunyiLink(label: string) {
    return <a className="channel-website" href={yunyiHome.href} title="打开云驿官网" onClick={event => {
      event.preventDefault();
      setStatus("");
      void openUrl(yunyiHome.href).catch(error => setStatus(errorMessage(error)));
    }}>{label}<ExternalLink aria-hidden="true" /></a>;
  }

  function channelDetails(channel: Channel) {
    const { host, isYunyi } = channelAddress(channel.baseUrl);
    const model = keyedChannels.includes(channel.id) ? channel.conversation.modelId || "未选择模型" : "未保存密钥";
    return <small title={channel.baseUrl}>
      {isYunyi && yunyiLink(host)}
      <label htmlFor={`channel-${channel.id}`}>{isYunyi ? "" : host} · {model}</label>
    </small>;
  }

  function resetProbe() {
    cancelProbe();
    setProbing(null);
    setProbe(null);
  }

  function openDraft(next: ChannelDraft | null) {
    setApiKey("");
    resetProbe();
    setStatus("");
    setPendingDelete(null);
    setPicking(false);
    setDraft(next);
  }

  function back() {
    if (!picking) return openDraft(null);
    resetProbe();
    setStatus("");
    setPicking(false);
  }

  function addChannel(preset?: VendorId) {
    const vendor = preset ?? (settings.channels.some(channel => channelAddress(channel.baseUrl).isYunyi) ? "gateway" : "yunyi");
    const channel = createChannel(vendor, settings.channels);
    openDraft({ ...editChannel(channel), name: vendor === "gateway" ? "" : channel.name, isNew: true });
  }

  function changeAddress(baseUrl: string) {
    if (!draft) return;
    resetProbe();
    if (destination(baseUrl) === destination(draft.baseUrl)) {
      setDraft({ ...draft, baseUrl });
      return;
    }
    setApiKey("");
    const restored = existing && destination(baseUrl) === destination(existing.baseUrl);
    const next = { ...draft, baseUrl, directory: undefined,
      models: restored ? editChannel(existing).models : [], modelId: restored ? existing.conversation.modelId : "" };
    if (draft.isNew && draft.vendor === "yunyi" && !channelAddress(baseUrl).isYunyi) {
      next.vendor = "gateway";
      next.id = generateChannelId("gateway", settings.channels);
      if (next.name === yunyi.label) next.name = "";
    }
    setDraft(next);
  }

  function changeKey(value: string, pasted: boolean) {
    setApiKey(value);
    if (!draft || value.trim() === apiKey.trim()) return;
    resetProbe();
    if (draft.directory) setDraft({ ...draft, directory: undefined });
    if (!value.trim() || !draft.baseUrl.trim() || !isTauri()) return;
    probeTimer.current = window.setTimeout(() => {
      if (!document.hidden) void testConnection(value);
    }, pasted ? 120 : 700);
  }

  function selectModels() {
    if (!draft?.directory) return void testConnection();
    setStatus("");
    setPicking(true);
  }

  async function testConnection(typedKey?: string) {
    window.clearTimeout(probeTimer.current);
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
    const request = new IpcChannel<DiscoveredModel[]>(receive);
    probeRequest.current = request;
    setProbing(typedKey ? "auto" : "manual");
    setProbe(null);
    let shown = false;
    function receive(models: DiscoveredModel[]) {
      if (request !== probeRequest.current || !models.length) return;
      setDraft(current => current && refreshDirectory(current, models));
      if (shown) return;
      shown = true;
      setProbing(null);
      // 用户已转去编辑名称或手动选模时，只准备目录，不抢焦点。
      const focus = document.activeElement;
      if (typedKey && focus && focus !== document.body && focus.id !== "channel-key") return;
      setRevision(value => value + 1);
      setPicking(true);
    }
    try {
      const report = await invoke<ChannelProbeReport>("test_channel_connection", {
        baseUrl,
        channelId: draft.isNew ? null : draft.id,
        secret: (typedKey ?? apiKey).trim() || null,
        onPrimary: request,
      });
      if (request !== probeRequest.current) return;
      const ok = report.status >= 200 && report.status < 300 && report.modelCount != null;
      if (ok && report.models?.length) receive(report.models);
      setProbe(ok && report.models?.length === 0
        ? { ok: false, message: !typedKey && draft.directory ? "目录为空，保留上次结果。" : "目录为空，可手动添加模型。" }
        : { ok, message: report.message });
    } catch (error) {
      if (request === probeRequest.current) setProbe({ ok: false, message: errorMessage(error) });
    } finally {
      if (request === probeRequest.current) {
        probeRequest.current = null;
        setProbing(null);
      }
    }
  }

  async function commit(next: ProviderSettings, requiresRestart: boolean, secretChange?: ChannelSecretChange) {
    resetProbe();
    setBusy(true);
    setStatus("");
    try {
      await onSave(next, requiresRestart, secretChange);
      openDraft(null);
    } catch (error) {
      if (error instanceof SettingsSyncError) {
        openDraft(null);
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
    const channel = displayChannel(channelFromDraft(draft, existing));
    if (!channel.name) channel.name = channelAddress(channel.baseUrl).host;
    if (!draft.models.length) {
      setStatus("请先添加模型，再保存渠道。");
      return;
    }
    // A new API root is a different destination for old threads, even under the same display name.
    if (changedAddress) channel.id = generateChannelId(channel.vendor, settings.channels);
    const channels = existing
      ? settings.channels.map(item => item.id === existing.id ? channel : item)
      : [...settings.channels, channel];
    // 兼容旧版首次启动创建的 OpenAI 渠道，保留用户已配置的默认项。
    const firstConnected = apiKey.trim() && settings.channels.length === 1 &&
      (current?.vendor === "yunyi" || current?.vendor === "openai") && current.catalog.kind === "vendorDefault" &&
      current.baseUrl === vendorDescriptor(current.vendor).defaultBaseUrl && !keyedChannels.includes(current.id);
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
        <h3>{picking ? "选择模型" : draft ? (draft.isNew ? "新增渠道" : "编辑渠道") : "模型渠道"}</h3>
        {draft && !picking && channelAddress(draft.baseUrl).isYunyi && yunyiLink("云驿官网")}
        {draft && picking && <>
          <span className="channel-picker-name">{draft.name.trim() || channelAddress(draft.baseUrl).host}</span>
          <button type="button" className="secondary-button" disabled={busy || !!probing} onClick={() => void testConnection()}>
            <RefreshCw aria-hidden="true" />{probing ? "正在获取…" : "刷新模型"}
          </button>
        </>}
        {!draft && <button className="secondary-button" type="button" disabled={busy} onClick={() => addChannel()}>
          <Plus aria-hidden="true" />新增渠道
        </button>}
        {!picking && draft?.isNew && <label className="channel-preset">预设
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
          {settings.channels.map(displayChannel).map(channel => (
            <article className="channel-row" key={channel.id} aria-label={channel.name}>
              <div className="channel-row-main">
                <input id={`channel-${channel.id}`} type="radio" name="active-channel" aria-label={`使用渠道 ${channel.name}`}
                  checked={channel.id === current?.id}
                  disabled={busy || !!syncError || !keyedChannels.includes(channel.id) || !channel.conversation.modelId}
                  onChange={() => {
                    setPendingDelete(null);
                    void commit({ ...settings, activeChannelId: channel.id }, false);
                  }} />
                <span className="channel-row-info">
                  <label className="channel-row-title" htmlFor={`channel-${channel.id}`}>
                    <strong title={channel.name}>{channel.name}</strong>
                    <span>{channel.catalog.kind === "gateway" ? channel.catalog.models.length : Number(!!channel.conversation.modelId)} 个模型</span>
                  </label>
                  {channelDetails(channel)}
                </span>
              </div>
              <div className="channel-row-actions">
                {channel.id === current?.id && syncError && <span className="channel-active-flag">待同步</span>}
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
          {!picking && <div className="channel-fields">
            <label className="preferences-field"><span>名称</span><input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder={draft.vendor === "gateway" ? "留空使用服务地址" : "渠道名称"} /></label>
            <label className="preferences-field"><span>Base URL</span><input value={draft.baseUrl} placeholder="https://example.com/v1" onChange={event => changeAddress(event.target.value)} /></label>
            <div className="preferences-field">
              <label htmlFor="channel-key">API Key</label>
              <div className="channel-connection">
                <input id="channel-key" type="password" value={apiKey}
                  onChange={event => changeKey(event.target.value, (event.nativeEvent as InputEvent).inputType === "insertFromPaste")}
                  onKeyDown={event => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.repeat && !probing && !needsKey) {
                      event.preventDefault();
                      selectModels();
                    }
                  }} placeholder={hasStoredKey && !changedAddress ? "留空则继续使用已保存的密钥" : "填写此地址的 API Key"} autoComplete="off" />
                <button type="button" className="secondary-button" disabled={!!probing || needsKey} autoFocus={!!draft.directory}
                  onClick={selectModels}>
                  {probing ? "正在获取…" : draft.directory ? "选择模型" : "获取模型"}
                </button>
              </div>
            </div>
          </div>}
          <GatewayDirectory key={`${draft.id}/${draft.baseUrl}/${revision}/${picking}`}
            draft={draft} picking={picking} onChange={next => {
              setStatus("");
              setProbe(null);
              setDraft(next);
            }} />
          <div className="channel-editor-actions">
            {status ? <span role="alert" className="form-status">{status}</span>
              : needsKey ? <span role="status">地址已更改，请重新填写 API Key。</span>
              : probe && <span className={`channel-probe ${probe.ok ? "ok" : "error"}`} role="status">
                {probe.ok ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}{probe.message}</span>}
            <button ref={backRef} type="button" className="secondary-button" disabled={busy} onClick={back}>{picking ? "返回编辑" : "取消"}</button>
            <button type="button" className="primary-button" disabled={busy || probing === "manual" || needsKey || (picking && !draft.models.length)} onClick={() => void saveDraft()}>
              {busy ? "正在保存" : "保存渠道"}</button>
          </div>
        </section>
      )}
      {status && !draft && !syncError && <div role="alert" className="form-status">{status}</div>}
    </div>
  );
}
