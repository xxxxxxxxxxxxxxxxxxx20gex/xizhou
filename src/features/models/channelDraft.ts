import { defaultConversation } from "./channels";
import type { Channel, DiscoveredModel, ModelRoute } from "./types";

export interface DirectoryRow extends ModelRoute {
  enabled: boolean;
  inferred?: boolean;
  manual?: boolean;
}

export interface ChannelDraft extends Pick<Channel, "id" | "vendor" | "name" | "baseUrl"> {
  modelId: string;
  isNew: boolean;
  rows?: DirectoryRow[];
  tools?: string[];
  missing?: DirectoryRow[];
}

export function editChannel(channel: Channel): ChannelDraft {
  const { id, vendor, name, baseUrl, catalog, conversation } = channel;
  return {
    id, vendor, name, baseUrl, modelId: conversation.modelId, isNew: false,
    rows: catalog.kind === "gateway" ? catalog.models.map(item => ({ ...item, enabled: true })) : undefined,
  };
}

// Keep the editor's Gemini option aligned with the single path segment accepted by config/gateway.rs.
export function supportsGeminiId(id: string) {
  const name = id.replace(/^models\//, "");
  return !!name && name !== "." && name !== ".." && !/[/:?#%\\]/.test(name);
}

export function refreshDirectory(draft: ChannelDraft, models: DiscoveredModel[]): ChannelDraft {
  const previous = new Map(draft.missing?.map(row => [row.id, row]));
  for (const row of draft.rows ?? []) previous.set(row.id, row);
  const tools: string[] = [];
  const rows: DirectoryRow[] = [];
  for (const model of models) {
    const { id, protocol } = model;
    if (model.toolOnly) {
      tools.push(id);
      continue;
    }
    const known = previous.get(id);
    previous.delete(id);
    if (known && !known.inferred) {
      rows.push(known);
      continue;
    }
    // A saved subset doesn't tell us which unlisted IDs the user intentionally excluded.
    const native = !draft.rows && id === draft.modelId.trim();
    rows.push({
      id, protocol: protocol ?? known?.protocol ?? (native ? "responses" : "chat"),
      inferred: !protocol,
      enabled: (known?.enabled ?? !draft.rows) && (protocol !== "gemini" || supportsGeminiId(id)),
    });
  }
  const missing = [];
  for (const row of previous.values()) {
    if (row.manual && !tools.includes(row.id)) rows.push(row);
    else if (row.enabled) missing.push(row);
  }
  return { ...draft, rows, tools, missing, modelId: draft.modelId.trim() || rows.find(row => row.enabled)?.id || "" };
}

export function channelFromDraft(draft: ChannelDraft, existing: Channel | null, active: boolean): Channel {
  const modelId = draft.modelId.trim();
  const manual = draft.vendor === "gateway" || draft.vendor === "yunyi";
  const models: ModelRoute[] = draft.rows
    ? draft.rows.filter(row => row.enabled).map(({ id, protocol }) => ({ id, protocol }))
    : manual && modelId ? [{ id: modelId, protocol: "responses" }] : [];
  const conversation = existing?.conversation ?? defaultConversation();
  const previousProtocol = existing?.catalog.kind === "gateway"
    ? existing.catalog.models.find(item => item.id === conversation.modelId)?.protocol
    : "responses";
  const nextProtocol = models.find(item => item.id === modelId)?.protocol;
  const changed = conversation.modelId !== modelId || previousProtocol !== nextProtocol;
  // Inactive Responses routes are calibrated against the target Core catalog upon activation.
  const clearOverrides = changed && nextProtocol && (active || nextProtocol !== "responses");
  return {
    id: draft.id,
    vendor: draft.vendor,
    name: draft.name.trim(),
    baseUrl: draft.baseUrl.trim(),
    catalog: models.length ? { kind: "gateway", models } : { kind: "vendorDefault" },
    conversation: {
      ...conversation, modelId,
      ...(clearOverrides && { reasoningEffort: null, serviceTier: "default" }),
    },
  };
}
