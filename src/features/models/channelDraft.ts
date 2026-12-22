import { defaultConversation } from "./channels";
import type { Channel, DiscoveredModel, ModelProtocol, ModelRoute } from "./types";

export interface ChannelDraft extends Pick<Channel, "id" | "vendor" | "name" | "baseUrl"> {
  modelId: string;
  isNew: boolean;
  protocol: ModelProtocol;
  models: ModelRoute[];
  pending: ModelRoute[];
  directory?: DiscoveredModel[];
}

export function editChannel(channel: Channel): ChannelDraft {
  const { id, vendor, name, baseUrl, catalog, conversation } = channel;
  const models: ModelRoute[] = catalog.kind === "gateway" ? catalog.models
    : conversation.modelId ? [{ id: conversation.modelId, protocol: "responses" }] : [];
  const protocol = models.find(model => model.id === conversation.modelId)?.protocol ?? "responses";
  return { id, vendor, name, baseUrl, modelId: conversation.modelId, isNew: false, models, protocol, pending: [] };
}

// 与 config/gateway.rs 的单段路径限制一致。
export function supportsGeminiId(id: string) {
  const name = id.replace(/^models\//, "");
  return !!name && name !== "." && name !== ".." && !/[/:?#%\\]/.test(name);
}

export function routeFor(item: DiscoveredModel, connection: ModelProtocol): ModelRoute {
  const protocol = item.protocols.length && !item.protocols.includes(connection) ? item.protocols[0] : connection;
  return {
    id: item.id, protocol, source: item.protocols.length ? "directory" : "connection",
    ...(protocol === "gemini" && { googleAuth: true }),
  };
}

export function addSelected(draft: ChannelDraft): ChannelDraft {
  if (!draft.pending.length) return draft;
  return {
    ...draft, models: [...draft.models, ...draft.pending], pending: [],
    modelId: draft.modelId || draft.pending[0].id,
  };
}

export function channelFromDraft(draft: ChannelDraft, existing: Channel | null): Channel {
  const { models, modelId } = addSelected(draft);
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
