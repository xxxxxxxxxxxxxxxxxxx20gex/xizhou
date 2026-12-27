import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";
import { errorMessage } from "../../shared/errors";
import { runtimeChange } from "./gatewayModels";
import type { ChannelSecretChange, ModelSettings, ProviderSettings } from "./types";

export class SettingsSyncError extends Error {}

export type SaveProviderSettings = (
  settings: ProviderSettings, requiresRestart?: boolean, secretChange?: ChannelSecretChange,
) => Promise<boolean>;

export function useProviderSettingsSave(
  settings: ProviderSettings,
  setSettings: Dispatch<SetStateAction<ProviderSettings>>,
  session: {
    conversation: ModelSettings;
    sideChat: { hasContent: () => boolean };
    acquireRuntimeChange: () => () => void;
    restart: (connect: boolean) => Promise<boolean>;
  },
  ready: boolean,
  credentials?: { ids: string[]; set: (ids: string[]) => void },
) {
  const saving = useRef(false);
  const persisted = useRef<ProviderSettings | null>(null);
  const restartRequired = useRef(false);
  const [syncFailure, setSyncFailure] = useState<{ settings: ProviderSettings; message: string } | null>(null);

  async function save(next: ProviderSettings, requiresRestart = false, secretChange?: ChannelSecretChange) {
    if (!ready) throw new Error("模型配置尚未成功读取，请修复配置后重新启动");
    if (saving.current) throw new Error("渠道配置正在保存，请稍后重试");
    if (settings.routed || next.channels.length > 1 || settings.channels.some(old => !next.channels.some(item => item.id === old.id))) {
      next = { ...next, routed: true };
    }
    // A legacy single-site preset exposed Core's whole catalog. Keep its default and
    // the user's current choice when the second channel needs an explicit route table.
    if (!settings.routed && settings.channels.length === 1 && next.channels.length > 1) {
      const original = settings.channels[0];
      const choice = session.conversation.route;
      if (original.catalog.kind === "vendorDefault" && choice?.channelId === original.id && choice.originalId) {
        const modelId = original.conversation.modelId || choice.originalId;
        const ids = [...new Set([modelId, choice.originalId])];
        next = { ...next, channels: next.channels.map(channel => channel.id !== original.id ? channel : {
          ...channel,
          conversation: { ...channel.conversation, modelId },
          catalog: { kind: "gateway", models: ids.map(id => ({ id, protocol: "responses" })) },
        }) };
      }
    }
    const restart = restartRequired.current || requiresRestart || runtimeChange(settings, next, secretChange);
    const keyed = credentials?.ids.filter(id => id !== secretChange?.channelId && next.channels.some(channel => channel.id === id));
    if (secretChange?.secret) keyed?.push(secretChange.channelId);
    const release = restart ? session.acquireRuntimeChange() : () => {};
    saving.current = true;
    let committed = false;
    try {
      if (restart && session.sideChat.hasContent()) {
        const proceed = await confirm("应用更改需要重启执行核心，所有会话的临时侧聊和侧聊草稿都会清空。", {
          title: "清空临时侧聊并继续？", kind: "warning", okLabel: "清空并继续", cancelLabel: "取消",
        });
        if (!proceed) return false;
      }
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("save_model_settings", { settings: next, expected: persisted.current ?? settings, secretChange });
      }
      persisted.current = next;
      committed = true;
      restartRequired.current = restart;
      // Reconnect and restore the displayed thread under the new routing table.
      flushSync(() => {
        setSettings(next);
        if (keyed && secretChange) credentials?.set(keyed);
      });
      const connect = next.channels.some(channel => !keyed || keyed.includes(channel.id));
      if (restart && !await session.restart(connect)) throw new Error("执行核心重启失败");
      restartRequired.current = false;
      setSyncFailure(null);
      return true;
    } catch (error) {
      const message = committed ? `配置已保存，但运行状态同步失败：${errorMessage(error)}。请重试保存。` : errorMessage(error);
      // 重试必须使用已经落盘的渠道快照。
      if (committed) {
        setSyncFailure({ settings: next, message });
        throw new SettingsSyncError(message);
      }
      throw new Error(message);
    } finally {
      saving.current = false;
      release();
    }
  }

  return { save, persisted, syncFailure };
}
