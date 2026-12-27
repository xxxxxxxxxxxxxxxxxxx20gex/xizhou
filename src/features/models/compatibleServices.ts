import services from "./compatibleServices.json";
import { channelRoot } from "./channels";
import type { ModelProtocol } from "./types";

// Model Studio publishes separate compatibility lists for Responses and Messages.
// Keep exact snapshots: some variants of the same family support different APIs.
const bailianBoth = new Set([
  "qwen4-max", "qwen4-35b-a3b", "qwen3.8-max", "qwen3.8-max-0902", "qwen3.8-flash", "qwen3.8-2.4t-a95b", "qwen3.8-27b",
  "qwen3.7-max", "qwen3.7-max-2026-05-20", "qwen3.7-max-2026-06-08", "qwen3.7-plus", "qwen3.7-plus-2026-05-26",
  "qwen3.7-flash", "qwen3.7-flash-2026-07-15", "qwen3.6-plus", "qwen3.6-plus-2026-04-02",
  "qwen3.6-flash", "qwen3.6-flash-2026-04-16", "qwen3.5-plus", "qwen3.5-plus-2026-04-20",
  "qwen3.5-plus-2026-02-15", "qwen3.5-flash", "qwen3.5-flash-2026-02-23",
  "qwen3.5-397b-a17b", "qwen3.5-122b-a10b", "qwen3.5-27b", "qwen3.5-35b-a3b",
  "deepseek-v4.1-flash", "deepseek-v4.1-flash-1017", "deepseek-v4.1-flash-1214",
  "deepseek-v4-pro", "deepseek-v4-pro-0813", "deepseek-v4-flash-0731", "glm-5.3", "glm-5.2", "kimi-k3", "kimi-k3.1-pro",
]);
const bailianResponses = new Set(["qwen3.8-omni-flash", "qwen3.7-max-preview", "qwen3.7-max-2026-05-17", "qwen3.6-35b-a3b"]);
const bailianMessages = new Set([
  "qwen-plus", "qwen-plus-latest", "qwen-flash", "qwen-flash-2025-07-28", "qwen3-coder-flash", "qwen3-vl-plus",
  "qwen3.6-27b", "glm-5", "glm-5.1", "kimi-k2.7-code", "kimi-k2.6", "kimi-k2.5", "MiniMax-M2.5",
]);

// Match a service only at a documented root. Coding plans and relay paths are separate contracts.
function compatibleService(root: string) {
  const match = /^https:\/\/([a-zA-Z0-9.-]+)(\/.*)?$/.exec(root);
  if (!match) return;
  const host = match[1].toLowerCase();
  const path = match[2] ?? "";
  const dot = host.indexOf(".");
  const domain = dot > 0 ? host.slice(dot + 1) : "";
  const workspace = services.bailian.workspaceDomains.includes(domain);
  const service = services.bigmodel.hosts.includes(host) ? services.bigmodel
    : workspace || services.bailian.hosts.includes(host) ? services.bailian : undefined;
  if (!service) return;
  const { chat, responses, claude } = service.paths;
  let preferred: ModelProtocol;
  if (path === claude || path === claude.replace(/\/v1$/, "")) preferred = "claude";
  else if (path === responses) preferred = "responses";
  else if (path === chat || !path) preferred = "chat";
  else if (path === service.catalog) preferred = "responses";
  else return;
  return { service, preferred, domain };
}

// The same ID can have different compatibility on the original service and on Model Studio.
function glmProtocols(id: string, order: ModelProtocol[]) {
  if (id === "glm-5.4" || id === "glm-5.3") return order;
  if (id === "glm-5.2") return order.filter(p => p !== "responses");
}

function bailianProtocols(id: string, order: ModelProtocol[]) {
  if (bailianBoth.has(id)) return order;
  if (bailianResponses.has(id)) return order.filter(p => p !== "claude");
  if (bailianMessages.has(id)) return order.filter(p => p !== "responses");
}

export function compatibleProtocols(root: string, id: string) {
  const entry = compatibleService(root);
  if (!entry) {
    const order: ModelProtocol[] = ["responses", "chat", "claude"];
    const options = id.startsWith("qwen") ? bailianProtocols(id, order) : glmProtocols(id, order);
    return options && { options, verified: true };
  }
  const { service, preferred } = entry;
  const order: ModelProtocol[] = preferred === "claude" ? ["claude", "responses", "chat"]
    : preferred === "responses" ? ["responses", "chat", "claude"] : ["chat", "responses", "claude"];
  if (service === services.bigmodel) {
    const known = glmProtocols(id, order);
    return { options: known ?? order, verified: !!known };
  }
  // Model Studio currently lists Hong Kong for OpenAI compatibility only.
  const available = entry.domain === "cn-hongkong.maas.aliyuncs.com"
    ? order.filter(p => p !== "claude") : order;
  const known = bailianProtocols(id, available);
  return { options: known ?? available, verified: !!known };
}

export function compatibleEfforts(root: string, id: string, protocol: ModelProtocol): string[] | undefined {
  if (protocol === "gemini") return;
  const responses = protocol === "responses";
  if (id === "qwen4-max" || id === "qwen3.8-max" || id === "qwen3.8-flash") {
    const levels = ["low", id === "qwen4-max" ? "high" : "medium", "xhigh"];
    return protocol === "claude" ? levels : ["none", ...levels];
  }
  if ((protocol === "chat" && id === "qwen3.6-flash")
    || (protocol !== "claude" && ["qwen3.8-max-0902", "qwen3.8-2.4t-a95b", "qwen3.8-27b"].includes(id))) {
    return ["none", "low", "medium", "xhigh"];
  }
  const service = compatibleService(channelRoot(root))?.service;
  if (service === services.bailian && responses && ["deepseek-v4-flash-0731", "deepseek-v4-pro-0813", "deepseek-v4.1-flash"].includes(id)) {
    return ["none", "low", "high", "max"];
  }
  if (service === services.bailian && !responses && id === "kimi-k3.1-pro") return ["low", "medium", "high", "max"];
  if (protocol === "chat") {
    if (id === "glm-5.3-flash" || id === "glm-5.3-flashx") return ["low", "high", "max"];
    if (id === "glm-5.2" && service === services.bigmodel) return ["none", "high", "max"];
  }
  if (service === services.bailian && (id === "deepseek-v4-pro" || id === "glm-5.2")) {
    return responses ? ["none", "high", "max"] : ["high", "max"];
  }
  if (id === "glm-5.3" || id === "glm-5.4") {
    if (protocol === "chat" || (service === services.bailian && id === "glm-5.3")) return ["low", "high", "max"];
    if (responses && service === services.bigmodel) return ["high", "max"];
    return [];
  }
}
