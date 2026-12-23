import type { Channel, DiscoveredModel, ModelProtocol, ModelRoute } from "./types";

type Connection = Pick<Channel, "baseUrl" | "vendor">;
export const protocolLabels: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

// Order is local preference, never evidence that a gateway exposes an endpoint.
const preferences: Record<ModelProtocol, ModelProtocol[]> = {
  responses: ["responses", "chat", "claude", "gemini"],
  chat: ["chat", "responses", "claude", "gemini"],
  claude: ["claude", "chat", "responses", "gemini"],
  gemini: ["gemini", "chat", "responses", "claude"],
};

export function acceptsModel(protocol: ModelProtocol, id: string) {
  if (protocol !== "gemini") return true;
  const name = id.replace(/^models\//, "");
  return !!name && name !== "." && name !== ".." && !/[/:?#%\\]/.test(name);
}

function preferred(item: DiscoveredModel, connection: Connection, root: string, google: boolean): ModelProtocol {
  if (/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/openai$/i.test(root)) return "chat";
  if (/^https:\/\/(api\.anthropic\.com|api\.deepseek\.com\/anthropic)(\/v1)?$/i.test(root)) return "claude";
  if (/^https:\/\/api\.(openai|deepseek)\.com(\/v1)?$/i.test(root)) return "responses";
  if (google) return "gemini";

  const name = item.id.slice(item.id.lastIndexOf("/") + 1).toLowerCase();
  if (/^claude([-.]|$)/.test(name)) return "claude";
  if (/^gemini([-.]|$)/.test(name)) return "gemini";
  if (/^(gpt[-.]|chatgpt-|o[134](-|$))/.test(name)) return "responses";
  // DeepSeek supports Responses, but a generic relay with no hints may only implement Chat.
  const owner = item.owner?.trim().toLowerCase();
  if (/^deepseek([-.]|$)/.test(name) || owner === "deepseek") {
    return item.protocols.length || connection.vendor === "deepseek" ? "responses" : "chat";
  }
  if (owner === "anthropic") return "claude";
  if (owner === "google" && item.protocols.includes("gemini")) return "gemini";
  if (owner === "openai" || connection.vendor === "openai" || connection.vendor === "deepseek") return "responses";
  return "chat";
}

export function routeFor(item: DiscoveredModel, connection: Connection, override?: ModelProtocol): ModelRoute {
  const { id, protocols } = item;
  const root = connection.baseUrl.trim().replace(/\/+$/, "");
  const google = item.googleAuth || id.startsWith("models/") || root.endsWith("/v1beta")
    || /^https:\/\/generativelanguage\.googleapis\.com(\/|$)/i.test(root);
  const order = preferences[preferred(item, connection, root, google)];
  // A sole incompatible declaration stays visible as unavailable. Never invent a second endpoint.
  const protocol = override ?? order.find(p => (!protocols.length || protocols.includes(p)) && acceptsModel(p, id))
    ?? protocols[0];
  return {
    id, protocol, source: override ? "manual" : protocols.length ? "directory" : "connection",
    ...(protocol === "gemini" && google && { googleAuth: true }),
    ...(item.publicOnly && { publicOnly: true }),
  };
}
