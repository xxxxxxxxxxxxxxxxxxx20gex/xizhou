import { defaultConversation } from "./channels";
import type { Channel, DiscoveredModel, ModelRoute } from "./types";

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

export function refreshDirectory(draft: ChannelDraft, directory: DiscoveredModel[]): ChannelDraft {
  // Keep selectable models together without reordering the user's saved routes.
  return { ...draft, directory: [...directory.filter(item => !item.toolOnly), ...directory.filter(item => item.toolOnly)] };
}

export function channelFromDraft(draft: ChannelDraft, existing: Channel | null): Channel {
  const { modelId } = draft;
  const previous = existing?.catalog.kind === "gateway" && existing.id === draft.id
    && existing.baseUrl.trim().replace(/\/+$/, "") === draft.baseUrl.trim().replace(/\/+$/, "")
    ? new Map(existing.catalog.models.map(route => [route.id, route])) : undefined;
  // Only previously configured protocols may be needed by existing threads after a manual switch.
  const models = draft.models.map(route => {
    const saved = previous?.get(route.id);
    if (!saved) return route;
    if (saved.protocol === route.protocol) return saved;
    const protocols = new Set([...(route.protocols ?? [route.protocol]), saved.protocol, ...(saved.protocols ?? [])]);
    return { ...route, protocols: [...protocols], ...(saved.googleAuth && { googleAuth: true }) };
  });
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
