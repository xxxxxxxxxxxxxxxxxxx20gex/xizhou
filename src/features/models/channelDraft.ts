import { routeFor } from "./modelProtocols";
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
  const catalog = new Map(directory.map(item => [item.id, item]));
  const models = draft.models.map(saved => {
    const item = catalog.get(saved.id);
    if (!item || item.toolOnly) return saved;
    if (!item.protocols.length && (saved.source === "directory" || saved.protocols || saved.replacementProtocols)) {
      return { ...saved, publicOnly: item.publicOnly || undefined };
    }
    const pinned = !saved.source || saved.source === "manual";
    const next = routeFor(item, draft, pinned ? saved.protocol : undefined);
    if (next.replacementProtocols || (pinned && !next.protocols)) {
      return { ...saved, protocols: undefined, replacementProtocols: next.replacementProtocols,
        googleAuth: saved.googleAuth || next.googleAuth, publicOnly: next.publicOnly };
    }
    if (!saved.source) delete next.source;
    if (saved.effort && next.protocol === saved.protocol) next.effort = saved.effort;
    return next;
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
