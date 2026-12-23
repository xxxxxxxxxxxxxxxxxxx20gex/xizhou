import type { Model } from "../../generated/app-server/v2/Model";
import { compatibleEfforts } from "./compatibleServices";
import type { ModelProtocol } from "./types";

// Exact upstream IDs only. A relay alias does not establish parameter support.
const standard = ["low", "medium", "high"];
const extended = [...standard, "xhigh"];
const flash = ["minimal", ...standard];
const gemini: Record<string, string[]> = {
  "gemini-4-carbon": standard, "gemini-4-neon": extended, "gemini-4-hydrogen": extended,
  "gemini-helium": ["minimal", ...extended], "gemini-3.8-flash": standard,
  "gemini-3.6-flash": flash, "gemini-3.5-flash-lite": flash, "gemini-3.1-flash-lite": flash,
  "gemini-3.1-pro-preview": standard, "gemini-3-flash-preview": flash, "gemini-3-pro-preview": ["low", "high"],
};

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
    if (!model && id === "gpt-6.3-astra") efforts = [...extended, "max"];
    if (!model && deepSeek) efforts = ["none", "low", "high", "max"];
  } else if (deepSeek && (protocol === "chat" || protocol === "claude")) {
    efforts = ["low", "high", "max"];
  } else if (protocol === "claude") {
    if (/^claude-(?:opus-5-[56]|sonnet-5-6|haiku-5-5|opus-4-[78]|fable-5-2|mythos-5-2)$/.test(id)) {
      efforts = [...extended, "max"];
    } else if (/^claude-(opus|sonnet)-4-6$/.test(id)) efforts = [...standard, "max"];
  } else if (protocol === "gemini") {
    const name = id.replace(/^models\//, "");
    if (Array.isArray(gemini[name])) efforts = gemini[name];
  } else if (protocol === "chat") {
    if (id === "gpt-6.3-astra") efforts = extended;
    else if (/^gpt-(?:6(?:\.[12])?-(?:astra|sol)|5\.[45])$/.test(id)) efforts = standard;
  }
  const native = responses && !deepSeek;
  const tiers = native ? model?.serviceTiers.filter(tier => tier.id === "priority" || tier.id === "flex") ?? [] : [];
  return { efforts, tiers, summary: native && efforts.length > 0, verbosity: native && efforts.length > 0 && !/^o[134](?:-|$)/.test(id) };
}
