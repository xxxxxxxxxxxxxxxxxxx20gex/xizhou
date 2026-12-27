import { channelRoot } from "./channels";
import { compatibleProtocols } from "./compatibleServices";
import type { Channel, DiscoveredModel, ModelProtocol, ModelRoute } from "./types";

type Connection = Pick<Channel, "baseUrl" | "vendor">;
export const protocolLabels: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

// Exact model and snapshot IDs from the endpoint tables in docs/model-protocols.md.
// A gateway's prefix, alias or unrelated suffix must not inherit a fixed capability set.
const openAIChat = new Set([
  "gpt-6.3-astra", "gpt-6.2-astra", "gpt-6-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-6.1-terra", "gpt-6-luna",
  "gpt-5.5", "gpt-5.5-2026-04-23", "gpt-5.4", "gpt-5.4-2026-03-05", "gpt-5.3-chat-latest",
  "gpt-5.4-mini", "gpt-5.4-mini-2026-03-17", "gpt-5.4-nano", "gpt-5.4-nano-2026-03-17",
  "gpt-5.2", "gpt-5.2-2025-12-11", "gpt-5.1", "gpt-5.1-2025-11-13", "gpt-5", "gpt-5-2025-08-07",
  "gpt-5-mini", "gpt-5-mini-2025-08-07", "gpt-5-nano", "gpt-5-nano-2025-08-07",
  "gpt-4.1", "gpt-4.1-2025-04-14", "gpt-4.1-mini", "gpt-4.1-mini-2025-04-14", "gpt-4.1-nano", "gpt-4.1-nano-2025-04-14",
  "gpt-4o", "gpt-4o-2024-05-13", "gpt-4o-2024-08-06", "gpt-4o-2024-11-20", "gpt-4o-mini", "gpt-4o-mini-2024-07-18",
  "o1", "o1-2024-12-17", "o3", "o3-2025-04-16", "o4-mini", "o4-mini-2025-04-16",
]);
const responsesOnly = new Set([
  "gpt-5-codex", "gpt-5.1-codex", "gpt-5.1-codex-mini", "gpt-5.1-codex-max", "gpt-5.2-codex", "gpt-5.3-codex",
  "gpt-5-pro", "gpt-5-pro-2025-10-06", "gpt-5.2-pro", "gpt-5.2-pro-2025-12-11", "gpt-5.4-pro", "gpt-5.4-pro-2026-03-05",
  "gpt-5.5-pro", "gpt-5.5-pro-2026-04-23", "o3-pro", "o3-pro-2025-06-10",
]);
const claude = new Set([
  "claude-opus-5-6", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-6", "claude-sonnet-5-5", "claude-sonnet-5",
  "claude-haiku-5-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-4-6",
  "claude-opus-4-5", "claude-opus-4-5-20251101", "claude-haiku-4-5", "claude-haiku-4-5-20251001",
  "claude-fable-5-2", "claude-mythos-5-2", "claude-fable-5-1", "claude-mythos-5-1", "claude-fable-5", "claude-mythos-5",
]);
const gemini = new Set([
  "gemini-helium", "gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash",
  "gemini-3.5-flash-lite", "gemini-3.1-pro-preview", "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3-pro-preview",
  "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite",
]);
const deepseek = new Set(["deepseek-flash", "deepseek-v4-pro", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"]);

export function acceptsModel(protocol: ModelProtocol, id: string) {
  if (protocol !== "gemini") return true;
  const name = id.replace(/^models\//, "");
  return !!name && name !== "." && name !== ".." && !/[/:?#%\\]/.test(name);
}

interface ProtocolRule {
  options: ModelProtocol[];
  verified: boolean;
}

// Unknown IDs may use the configured service paths, but only their selected protocol is registered.
function protocolRule(id: string, root: string): ProtocolRule | undefined {
  if (/^https:\/\/api\.openai\.com(\/v1)?$/i.test(root)) {
    return { options: responsesOnly.has(id) ? ["responses"] : ["responses", "chat"],
      verified: responsesOnly.has(id) || openAIChat.has(id) };
  }
  if (/^https:\/\/api\.deepseek\.com(\/anthropic)?(\/v1)?$/i.test(root)) {
    return { options: root.includes("/anthropic") ? ["claude", "responses", "chat"] : ["responses", "chat", "claude"],
      verified: deepseek.has(id) };
  }
  if (/^https:\/\/api\.anthropic\.com(\/v1)?$/i.test(root)) return { options: ["claude", "chat"], verified: claude.has(id) };
  const googleModel = gemini.has(id.replace(/^models\//, ""));
  if (/^https:\/\/generativelanguage\.googleapis\.com(\/v1|\/v1beta(\/openai)?)?$/i.test(root)) {
    return { options: root.endsWith("/openai") ? ["chat", "gemini"] : ["gemini", "chat"], verified: googleModel };
  }
  const service = compatibleProtocols(root, id);
  if (service) return service;
  if (responsesOnly.has(id)) return { options: ["responses"], verified: true };
  if (openAIChat.has(id)) return { options: ["responses", "chat"], verified: true };
  if (claude.has(id)) return { options: ["claude", "chat"], verified: true };
  if (deepseek.has(id)) return { options: ["responses", "chat", "claude"], verified: true };
  if (googleModel) return { options: ["gemini", "chat"], verified: true };
}

// An unknown alias has one editable default. Never register every menu choice as a usable route.
function defaultProtocol(id: string, connection: Connection, google: boolean): ModelProtocol {
  if (google && acceptsModel("gemini", id)) return "gemini";
  const name = id.slice(id.lastIndexOf("/") + 1).toLowerCase();
  if (/^claude([-.]|$)/.test(name)) return "claude";
  if (/^gemini([-.]|$)/.test(name)) return acceptsModel("gemini", id) ? "gemini" : "chat";
  if (/^(gpt[-.]|chatgpt-|o[134](-|$))/.test(name)) return "responses";
  if (connection.vendor === "deepseek" || connection.vendor === "openai") return "responses";
  return "chat";
}

export function routeFor(item: DiscoveredModel, connection: Connection, override?: ModelProtocol): ModelRoute {
  const { id } = item;
  const root = channelRoot(connection.baseUrl);
  const google = item.googleAuth || id.startsWith("models/") || root.endsWith("/v1beta")
    || /^https:\/\/generativelanguage\.googleapis\.com(\/|$)/i.test(root);
  const rule = protocolRule(id, root);
  const protocols = rule?.options.filter(p => acceptsModel(p, id));
  const protocol = override ?? protocols?.[0] ?? defaultProtocol(id, connection, google);
  const multi = rule?.verified && protocols && protocols.length > 1 && protocols.includes(protocol);
  return {
    id, protocol, source: override ? "manual" : "connection",
    ...(multi && { protocols }),
    ...((protocol === "gemini" || (multi && protocols.includes("gemini"))) && google && { googleAuth: true }),
  };
}

export function protocolOptions(route: ModelRoute, connection: Connection): ModelProtocol[] {
  const options = protocolRule(route.id, channelRoot(connection.baseUrl))?.options ?? (Object.keys(protocolLabels) as ModelProtocol[]);
  return options.filter(p => acceptsModel(p, route.id));
}
