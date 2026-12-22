import { useCallback, useState, type Dispatch } from "react";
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
  const [pending, setPending] = useState(() => new Map<string, ModelSettings>());
  const key = thread?.id ?? "";
  const selected = pending.get(key);
  const authoritative = threadSettings && "model" in threadSettings ? threadSettings : null;
  const persisted = authoritative?.model ?? thread?.model;
  const original = !directory || !thread ? initial : persisted ? directory.resolve(persisted) : null;
  const previous = original && authoritative ? modelSettingsFromThread(original, authoritative)
    : original && thread?.model ? { ...original, reasoningEffort: thread.reasoningEffort } : original;
  const value = selected ? (directory ? directory.current(selected) : selected) : previous;
  let missing = "";
  if (directory && (!value || (!value.modelId && !value.route))) {
    if (thread || selected) missing = unavailable;
    else missing = directory.hasAvailable ? "默认模型不可用，请选择其他模型。" : "请在设置中添加模型和渠道密钥。";
  }
  const target = thread && selected && value?.route;
  const notice = missing || (target && target.channelId !== previous?.route?.channelId
    ? `下次发送时，「${target.channelName}」将收到此对话的历史。` : "");

  const choose = useCallback((model: ModelSettings | null) => {
    setPending(current => {
      const next = new Map(current);
      next.delete(key);
      if (model) next.set(key, model);
      if (next.size > 64) next.delete(next.keys().next().value!);
      return next;
    });
  }, [key]);

  const discardDraft = useCallback(() => {
    setPending(current => {
      if (!current.has("")) return current;
      const next = new Map(current);
      next.delete("");
      return next;
    });
  }, []);

  const accepted = useCallback((threadId: string, model: ModelSettings) => {
    dispatch({ type: "threadModelAccepted", threadId, model });
    if (selected) {
      setPending(current => {
        if (current.get(key) !== selected) return current;
        const next = new Map(current);
        next.delete(key);
        return next;
      });
    }
  }, [dispatch, key, selected]);

  return {
    settings: value ?? defaultConversation(), notice, missing, choose, accepted, discardDraft,
    pending: !!selected, originalUnavailable: !!thread && !original,
  };
}
