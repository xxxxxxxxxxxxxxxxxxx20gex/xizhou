import { compatibleProtocols } from "./compatibleServices";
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

// Fixed service roots have known sibling endpoints. An arbitrary relay using the
// same model names must supply its own endpoint list.
function officialProtocols(root: string, id: string, declared: ModelProtocol[] = []): ModelProtocol[] | undefined {
  if (/^https:\/\/api\.openai\.com(\/v1)?$/i.test(root)) {
    if (/^gpt-5(?:\.\d+)?-codex(?:-|$)/i.test(id)) return ["responses"];
    return ["responses", "chat"];
  }
  if (/^https:\/\/api\.deepseek\.com(\/anthropic)?(\/v1)?$/i.test(root)) {
    return root.includes("/anthropic") ? ["claude", "responses", "chat"] : ["responses", "chat", "claude"];
  }
  if (/^https:\/\/api\.anthropic\.com(\/v1)?$/i.test(root)) return ["claude", "chat"];
  if (/^https:\/\/generativelanguage\.googleapis\.com(\/v1|\/v1beta(\/openai)?)?$/i.test(root)) {
    return root.endsWith("/openai") ? ["chat", "gemini"] : ["gemini", "chat"];
  }
  return compatibleProtocols(root, id, declared);
}

function preferred(item: DiscoveredModel, connection: Connection, google: boolean): ModelProtocol {
  if (!item.protocols.length && item.catalogProtocol) return item.catalogProtocol;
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
  if (/^(glm[-.]|qwen(?:[0-9.-]|$))/.test(name)) return item.protocols.length ? "responses" : "chat";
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
  const official = officialProtocols(root, id, protocols);
  const order = official ?? preferences[preferred(item, connection, google)];
  const declared = protocols.length ? protocols : official;
  const supported = order.filter(p => (!declared || declared.includes(p)) && acceptsModel(p, id));
  // A sole incompatible Gemini declaration remains visible but cannot be selected.
  const protocol = override ?? supported[0] ?? protocols[0];
  return {
    id, protocol, source: override ? "manual" : protocols.length ? "directory" : "connection",
    ...(declared && (supported.length > 1 || override) && supported.includes(protocol) && { protocols: supported }),
    ...(declared && !supported.includes(protocol) && { replacementProtocols: supported }),
    ...((protocol === "gemini" || supported.includes("gemini")) && google && { googleAuth: true }),
    ...(item.publicOnly && { publicOnly: true }),
  };
}

export function protocolOptions(route: ModelRoute, connection: Connection): ModelProtocol[] {
  if (route.replacementProtocols) return route.replacementProtocols;
  if (route.protocols) return route.protocols;
  const root = connection.baseUrl.trim().replace(/\/+$/, "");
  const official = officialProtocols(root, route.id, route.source === "directory" ? [route.protocol] : []);
  if (route.source === "directory") return !official || official.includes(route.protocol) ? [route.protocol] : [];
  const options = official ?? (Object.keys(protocolLabels) as ModelProtocol[]);
  return options.filter(p => acceptsModel(p, route.id));
}
