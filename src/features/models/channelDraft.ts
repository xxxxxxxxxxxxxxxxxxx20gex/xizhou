import { defaultConversation } from "./channels";
import type { Channel, DiscoveredModel, ModelProtocol, ModelRoute } from "./types";

export interface ChannelDraft extends Pick<Channel, "id" | "vendor" | "name" | "baseUrl"> {
  modelId: string;
  isNew: boolean;
  models: ModelRoute[];
  directory?: DiscoveredModel[];
}

export function editChannel(channel: Channel): ChannelDraft {
  const { id, vendor, name, baseUrl, catalog, conversation } = channel;
  const models: ModelRoute[] = catalog.kind === "gateway" ? catalog.models
    : conversation.modelId ? [{ id: conversation.modelId, protocol: "responses" }] : [];
  return { id, vendor, name, baseUrl, modelId: conversation.modelId, isNew: false, models };
}

// 与 config/gateway.rs 的单段路径限制一致。
export function supportsGeminiId(id: string) {
  const name = id.replace(/^models\//, "");
  return !!name && name !== "." && name !== ".." && !/[/:?#%\\]/.test(name);
}

export function usesGoogleKey(item: DiscoveredModel, draft: ChannelDraft) {
  return item.googleAuth || item.id.startsWith("models/") || /\/v1beta\/?$/.test(draft.baseUrl.trim())
    || /^https:\/\/generativelanguage\.googleapis\.com(\/|$)/i.test(draft.baseUrl.trim());
}

export function routeFor(item: DiscoveredModel, draft: ChannelDraft): ModelRoute {
  const { id, protocols } = item;
  const name = id.slice(id.lastIndexOf("/") + 1).toLowerCase();
  const google = usesGoogleKey(item, draft);
  const native: ModelProtocol = /^claude([-.]|$)/.test(name) ? "claude"
    : /^gemini([-.]|$)/.test(name) || google ? "gemini"
    : /^(gpt[-.]|chatgpt-|o[134](-|$))/.test(name) || draft.vendor === "deepseek" || draft.vendor === "openai"
      ? "responses" : "chat";
  const eligible = protocols.filter(p => p !== "gemini" || supportsGeminiId(id));
  const protocol = eligible.includes(native) ? native : eligible[0] ?? protocols[0] ?? native;
  return {
    id, protocol, source: protocols.length ? "directory" : "connection",
    ...(protocol === "gemini" && google && { googleAuth: true }),
    ...(item.publicOnly && { publicOnly: true }),
  };
}

export function refreshDirectory(draft: ChannelDraft, directory: DiscoveredModel[]): ChannelDraft {
  const catalog = new Map(directory.map(item => [item.id, item]));
  const models = draft.models.map(saved => {
    const item = catalog.get(saved.id);
    if (!item || item.toolOnly || !saved.source) return saved;
    if (saved.source === "manual" || (saved.source === "directory" && !item.protocols.length)) {
      return { ...saved, publicOnly: item.publicOnly || undefined };
    }
    const next = routeFor(item, draft);
    return next.protocol === "gemini" && !supportsGeminiId(next.id) ? saved : next;
  });
  // Keep selectable models together without reordering the user's saved routes.
  return { ...draft, directory: [...directory.filter(item => !item.toolOnly), ...directory.filter(item => item.toolOnly)], models };
}

export function channelFromDraft(draft: ChannelDraft, existing: Channel | null): Channel {
  const { models, modelId } = draft;
  const conversation = existing?.conversation ?? defaultConversation();
  const previousProtocol = existing?.catalog.kind === "gateway"
    ? existing.catalog.models.find(item => item.id === conversation.modelId)?.protocol
    : "responses";
  const nextProtocol = models.find(item => item.id === modelId)?.protocol;
  const changed = conversation.modelId !== modelId || previousProtocol !== nextProtocol;
  // Merely opening a legacy native preset or refreshing its directory doesn't replace the Core catalog.
  const unchangedNative = existing?.catalog.kind === "vendorDefault" && !changed && models.length === 1 && !models[0].source;
  return {
    id: draft.id, vendor: draft.vendor, name: draft.name.trim(), baseUrl: draft.baseUrl.trim(),
    catalog: unchangedNative ? { kind: "vendorDefault" } : { kind: "gateway", models },
    conversation: {
      ...conversation, modelId,
      ...(changed && { reasoningEffort: null, serviceTier: "default" }),
    },
  };
}
