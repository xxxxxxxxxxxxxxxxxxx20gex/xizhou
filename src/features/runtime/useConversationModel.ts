import { useCallback, useEffect, useState, type Dispatch } from "react";
import { defaultConversation } from "../models/channels";
import type { ModelDirectory } from "../models/modelDirectory";
import type { ModelSettings } from "../models/types";
import { modelSettingsFromThread } from "./authoritativeThreadSettings";
import type { AgentSessionAction, AgentSessionState } from "./sessionState";

const unavailable = "原模型不可用或渠道不明确，请重新选择模型。";

export function useConversationModel(
  initial: ModelSettings, directory: ModelDirectory | undefined,
  { thread, threadSettings }: AgentSessionState, dispatch: Dispatch<AgentSessionAction>,
) {
  // A picker change is local until the next request. Never publish into a running turn.
  const [pending, setPending] = useState(() => new Map<string, { model: ModelSettings; explicitEffort: boolean }>());
  const key = thread?.id ?? "";
  const entry = pending.get(key);
  const choice = entry?.model;
  const selected = !thread && directory && choice?.route?.channelId !== directory.activeChannelId ? undefined : choice;
  const authoritative = threadSettings && "model" in threadSettings ? threadSettings : null;
  const provider = thread?.modelProvider;
  const id = authoritative?.model ?? thread?.model;
  const recorded = directory && thread ? directory.recorded(id ?? "", thread.modelProvider) : undefined;
  const protocol = recorded?.protocol;
  const original = recorded ? recorded.original : initial;
  const previous = original && authoritative ? modelSettingsFromThread(original, authoritative)
    : original && thread?.model ? { ...original, reasoningEffort: thread.reasoningEffort } : original;
  let active = selected ?? previous;
  if (selected && directory) {
    if (!thread && selected.route) {
      // 首发前只固定渠道和型号，协议与参数取当前配置。
      const { channelId, originalId } = selected.route;
      active = directory.resolve(originalId, { channelId, originalId });
      if (entry?.explicitEffort && active?.route?.protocol === "responses") {
        active = { ...active, reasoningEffort: selected.reasoningEffort };
      }
    } else {
      active = directory.current(selected, protocol, provider);
    }
  }
  const value = active && protocol && protocol !== "responses" && active.reasoningEffort
    ? { ...active, reasoningEffort: null } : active;
  let missing = "";
  if (directory && (!value || (!value.modelId && !value.route))) {
    if (protocol === null) missing = "无法确认原会话协议，请恢复原模型或新建对话。";
    else if (thread || selected) missing = unavailable;
    else missing = directory.hasAvailable ? "默认模型不可用，请选择其他模型。" : "请在设置中添加模型和渠道密钥。";
  }
  const target = thread && selected && value?.route;
  const notice = missing || (target && target.channelId !== previous?.route?.channelId
    ? "下次发送会将对话历史交给新渠道。" : "");

  const choose = useCallback((model: ModelSettings | null, explicitEffort = false) => {
    if (directory && model && protocol !== undefined && !directory.current(model, protocol, provider)) return;
    setPending(current => {
      const next = new Map(current);
      next.delete(key);
      if (model) next.set(key, { model, explicitEffort });
      if (next.size > 64) next.delete(next.keys().next().value!);
      return next;
    });
  }, [directory, key, protocol, provider]);

  const discardDraft = useCallback(() => {
    setPending(current => {
      if (!current.has("")) return current;
      const next = new Map(current);
      next.delete("");
      return next;
    });
  }, []);

  useEffect(discardDraft, [directory?.activeChannelId, discardDraft]);

  const accepted = useCallback((threadId: string, model: ModelSettings) => {
    dispatch({ type: "threadModelAccepted", threadId, model });
    if (selected) {
      setPending(current => {
        if (current.get(key) !== entry) return current;
        const next = new Map(current);
        next.delete(key);
        return next;
      });
    }
  }, [dispatch, entry, key, selected]);

  return {
    settings: value ?? defaultConversation(), persisted: id, protocol, notice, missing, choose, accepted, discardDraft,
    pending: !!selected, originalUnavailable: !!thread && !original,
  };
}
