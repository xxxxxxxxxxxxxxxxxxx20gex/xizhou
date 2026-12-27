import type { Model } from "../../generated/app-server/v2/Model";
import { compatibleEfforts } from "./compatibleServices";
import type { ModelProtocol } from "./types";

// Exact upstream IDs only. A relay alias does not establish parameter support.
const standard = ["low", "medium", "high"];
const extended = [...standard, "xhigh"];
const withMinimal = ["minimal", ...standard];
const gemini: Record<string, string[]> = {
  "gemini-4-carbon": standard, "gemini-4-neon": extended, "gemini-4-hydrogen": extended,
  "gemini-helium": ["minimal", ...extended], "gemini-3.8-flash": standard,
  "gemini-3.6-flash": withMinimal, "gemini-3.5-flash-lite": withMinimal, "gemini-3.1-flash-lite": withMinimal,
  "gemini-3.1-pro-preview": standard, "gemini-3-flash-preview": withMinimal, "gemini-3-pro-preview": ["low", "high"],
};

function openAIEfforts(id: string, responses: boolean): string[] {
  if (id === "gpt-6.3-astra") return responses ? [...extended, "max"] : extended;
  if (responses && id === "gpt-6-astra") return [...extended, "max"];
  if (["gpt-6-astra", "gpt-6.2-astra", "gpt-6-sol", "gpt-6.1-sol", "gpt-6.2-sol"].includes(id)) return standard;
  if (/^gpt-5(?:-2025-08-07)?$/.test(id)) return withMinimal;
  if (/^gpt-5\.1(?:-2025-11-13)?$/.test(id)) return ["none", ...standard];
  if (/^gpt-5\.(?:2(?:-2025-12-11)?|4(?:-2026-03-05)?|4-mini(?:-2026-03-17)?|5(?:-2026-04-23)?)$/.test(id)) {
    return ["none", ...extended];
  }
  return [];
}

export function modelPreferences(protocol: ModelProtocol, id: string, model?: Model, root = "") {
  const deepSeek = id === "deepseek-flash" || id === "deepseek-v4-pro";
  const responses = protocol === "responses";
  const compatible = compatibleEfforts(root, id, protocol);
  if (compatible) {
    const efforts = responses && model ? model.supportedReasoningEfforts.map(option => option.reasoningEffort) : compatible;
    return { efforts, tiers: [], summary: false, verbosity: false };
  }
  let efforts: string[] = [];
  if (responses) {
    efforts = model?.supportedReasoningEfforts.map(option => option.reasoningEffort) ?? [];
    if (!model) efforts = openAIEfforts(id, true);
    if (!model && deepSeek) efforts = ["none", "low", "high", "max"];
  } else if (deepSeek && (protocol === "chat" || protocol === "claude")) {
    efforts = ["low", "high", "max"];
  } else if (protocol === "claude") {
    if (/^claude-(?:(?:opus|sonnet)-5(?:-[56])?|haiku-5-5|opus-4-[78]|(?:fable|mythos)-5(?:-[12])?)$/.test(id)) {
      efforts = [...extended, "max"];
    } else if (/^claude-(opus|sonnet)-4-6$/.test(id)) efforts = [...standard, "max"];
    else if (/^claude-opus-4-5(?:-20251101)?$/.test(id)) efforts = standard;
  } else if (protocol === "gemini") {
    const name = id.replace(/^models\//, "");
    if (Array.isArray(gemini[name])) efforts = gemini[name];
  } else if (protocol === "chat") {
    efforts = openAIEfforts(id, false);
  }
  const native = responses && !deepSeek;
  const tiers = native ? model?.serviceTiers.filter(tier => tier.id === "priority" || tier.id === "flex") ?? [] : [];
  return { efforts, tiers, summary: native && efforts.length > 0, verbosity: native && efforts.length > 0 && !/^o[134](?:-|$)/.test(id) };
}
