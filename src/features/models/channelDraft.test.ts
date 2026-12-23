import { describe, expect, it } from "vitest";
import { routeFor, protocolOptions } from "./modelProtocols";
import { refreshDirectory, type ChannelDraft } from "./channelDraft";
import type { DiscoveredModel, ModelProtocol } from "./types";

const relay: ChannelDraft = {
  id: "relay", vendor: "gateway", name: "", baseUrl: "https://example.test/v1",
  modelId: "", isNew: true, models: [],
};

function select(id: string, protocols: ModelProtocol[], baseUrl = relay.baseUrl, owner?: string) {
  const item: DiscoveredModel = { id, protocols, owner, toolOnly: false };
  const draft = { ...relay, baseUrl, models: [{ id, protocol: "chat" as const, source: "connection" as const }] };
  return refreshDirectory(draft, [item]).models[0];
}

describe("gateway protocol selection", () => {
  it("retains explicit effort only while the saved protocol remains the same", () => {
    const id = "claude-sonnet-5-6";
    const draft: ChannelDraft = { ...relay, models: [{ id, protocol: "claude", source: "directory", effort: "max" }] };
    const refresh = (protocol: ModelProtocol) => refreshDirectory(draft, [{ id, protocols: [protocol], toolOnly: false }]).models[0];
    expect(refresh("claude").effort).toBe("max");
    expect(refresh("chat").effort).toBeUndefined();
  });

  it.each([
    ["org/GPT-5.2", "responses"], ["deepseek-flash", "responses"],
    ["Claude-Sonnet", "claude"], ["gemini-pro", "gemini"], ["unknown", "chat"],
  ])("selects %s independently of directory order", (id, expected) => {
    const protocols: ModelProtocol[] = ["gemini", "claude", "chat", "responses"];
    expect(select(id, protocols).protocol).toBe(expected);
    expect(select(id, protocols.reverse()).protocol).toBe(expected);
  });

  it("uses only declared protocols, skipping incompatible Gemini paths", () => {
    expect(select("Claude-x", ["responses", "chat"]).protocol).toBe("chat");
    expect(select("gemini-pro", ["claude"]).protocol).toBe("claude");
    expect(select("org/gemini-pro", ["gemini", "chat"]).protocol).toBe("chat");
    expect(select("custom", ["chat", "claude"], relay.baseUrl, "Anthropic").protocol).toBe("claude");
    expect(select("custom", ["gemini", "chat"], relay.baseUrl, "Google").googleAuth).toBeUndefined();
  });

  it("recognizes official compatibility roots without redirecting similar relay paths", () => {
    expect(select("gemini-x", [], "https://generativelanguage.googleapis.com/v1beta/openai/").protocol).toBe("chat");
    expect(select("gemini-x", [], "https://generativelanguage.googleapis.com/v1beta")).toMatchObject({ protocol: "gemini", googleAuth: true });
    expect(select("deepseek-flash", [], "https://api.deepseek.com/anthropic").protocol).toBe("claude");
    expect(select("deepseek-flash", [], "https://api.deepseek.com").protocol).toBe("responses");
    expect(select("deepseek-flash", [], "https://example.test/anthropic").protocol).toBe("chat");
    expect(select("alias", [], "https://api.anthropic.com/v1").protocol).toBe("claude");
    expect(select("alias", [], "https://api.openai.com/v1").protocol).toBe("responses");
  });

  it("preserves manual, legacy and missing entries and stronger previous evidence", () => {
    const models: ChannelDraft["models"] = [
      { id: "gpt-x", protocol: "chat", source: "manual" },
      { id: "gemini-x", protocol: "responses" },
      { id: "missing", protocol: "claude", source: "directory" },
      { id: "alias", protocol: "claude", source: "directory" },
    ];
    const directory: DiscoveredModel[] = [
      { id: "gpt-x", protocols: ["responses"], toolOnly: false },
      { id: "gemini-x", protocols: ["gemini"], toolOnly: false },
      { id: "alias", protocols: [], toolOnly: false },
    ];
    expect(refreshDirectory({ ...relay, models }, directory).models).toEqual([
      { ...models[0], replacementProtocols: ["responses"] },
      { ...models[1], replacementProtocols: ["gemini"] },
      ...models.slice(2),
    ]);
  });

  it("keeps catalog hints separate from endpoint declarations and restricts known services", () => {
    const google = { ...relay, baseUrl: "https://generativelanguage.googleapis.com/v1beta" };
    const model: DiscoveredModel = { id: "models/Flash", protocols: [], catalogProtocol: "gemini", toolOnly: false };
    expect(routeFor(model, google).protocols).toEqual(["gemini", "chat"]);
    expect(routeFor({ ...model, protocols: ["gemini"] }, google).protocols).toBeUndefined();
    expect(routeFor(model, relay).protocols).toBeUndefined();
    const openai = { ...relay, baseUrl: "https://api.openai.com/v1" };
    const incompatible = routeFor({ ...model, id: "gpt-5-codex", protocols: ["chat"] }, openai);
    expect(protocolOptions(incompatible, openai)).toEqual([]);
    expect(select("gpt-5.2", [], "https://api.openai.com/v1").protocols).toEqual(["responses", "chat"]);
    const codex = select("gpt-5-codex", [], "https://api.openai.com/v1");
    expect(protocolOptions(codex, { ...relay, baseUrl: "https://api.openai.com/v1" })).toEqual(["responses"]);
    expect(select("claude-x", [], "https://api.anthropic.com").protocols).toEqual(["claude", "chat"]);
    expect(select("deepseek-x", [], "https://api.deepseek.com").protocols).toEqual(["responses", "chat", "claude"]);
    expect(select("claude-x", ["responses", "claude"]).protocols).toEqual(["claude", "responses"]);
    expect(select("claude-x", ["responses", "claude"], "https://api.anthropic.com").protocols).toBeUndefined();
    expect(select("gemini-x", [], "https://relay.test/v1").protocols).toBeUndefined();
  });

  it("enriches a saved manual choice on refresh without losing its effort or inventing capabilities", () => {
    const id = "claude-x";
    const models: ChannelDraft["models"] = [{ id, protocol: "chat", source: "manual", effort: "high" }];
    const refreshed = refreshDirectory({ ...relay, models }, [{ id, protocols: ["chat", "claude"], toolOnly: false }]);
    expect(refreshed.models).toEqual([{ ...models[0], protocols: ["claude", "chat"] }]);
    expect(refreshDirectory(refreshed, [{ id, protocols: [], toolOnly: false }]).models).toEqual(refreshed.models);
    expect(refreshDirectory(refreshed, [{ id, protocols: ["responses"], toolOnly: false }]).models)
      .toEqual([{ ...models[0], replacementProtocols: ["responses"] }]);
  });

  it("keeps a withdrawn preference separate from the protocols available for a new choice", () => {
    const item: DiscoveredModel = { id: "claude-x", protocols: ["chat", "claude"], toolOnly: false };
    const saved = { ...routeFor(item, relay, "chat"), effort: "high" };
    const changed = refreshDirectory({ ...relay, models: [saved] }, [{ ...item, protocols: ["claude"] }]);
    expect(changed.models[0]).toMatchObject({ protocol: "chat", effort: "high", source: "manual" });
    expect(changed.models[0].protocols).toBeUndefined();
    expect(protocolOptions(changed.models[0], changed)).toEqual(["claude"]);
    const missing = refreshDirectory(changed, [{ ...item, protocols: [] }]);
    expect(protocolOptions(missing.models[0], missing)).toEqual(["claude"]);
    const restored = refreshDirectory(missing, [item]);
    expect(restored.models).toEqual([saved]);
  });

  it("filters replacements by official endpoint and model path constraints without enabling fallback protocols", () => {
    const id = "org/model";
    const saved: ChannelDraft = { ...relay, models: [{ id, protocol: "chat", source: "manual" }] };
    const narrowed = refreshDirectory(saved, [{ id, protocols: ["claude", "gemini", "responses"], toolOnly: false }]);
    expect(protocolOptions(narrowed.models[0], narrowed)).toEqual(["responses", "claude"]);
    const direct = refreshDirectory({ ...saved, baseUrl: "https://api.openai.com/v1" },
      [{ id, protocols: ["claude", "responses"], toolOnly: false }]);
    expect(protocolOptions(direct.models[0], direct)).toEqual(["responses"]);
    const fixed = routeFor({ id: "gpt-5-codex", protocols: [], toolOnly: false }, direct, "chat");
    expect(fixed.replacementProtocols).toEqual(["responses"]);
    const none = refreshDirectory(narrowed, [{ id, protocols: ["gemini"], toolOnly: false }]);
    expect(protocolOptions(none.models[0], none)).toEqual([]);
  });

  it("drops older alternatives when none of the new declarations fit an automatically selected route", () => {
    const id = "org/model";
    const initial = select(id, ["chat", "claude"]);
    const updated = refreshDirectory({ ...relay, models: [initial] }, [{ id, protocols: ["gemini"], toolOnly: false }]);
    expect(updated.models[0].protocol).toBe(initial.protocol);
    expect(updated.models[0].protocols).toBeUndefined();
    expect(protocolOptions(updated.models[0], updated)).toEqual([]);
  });

  it.each([
    ["https://api.deepseek.com/anthropic/v1", "deepseek-flash", ["claude", "responses", "chat"]],
    ["https://open.bigmodel.cn/api/paas/v4/", "glm-5.4", ["chat", "responses", "claude"]],
    ["https://open.bigmodel.cn/api/v1", "glm-5.3", ["responses", "chat", "claude"]],
    ["https://open.bigmodel.cn/api/anthropic", "glm-5.2", ["claude", "chat"]],
    ["https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen4-max", ["responses", "chat", "claude"]],
    ["https://dashscope-intl.aliyuncs.com/apps/anthropic", "qwen-plus", ["claude", "chat"]],
    ["https://ws-test.cn-beijing.maas.aliyuncs.com/apps/anthropic/v1", "qwen3.8-omni-flash", ["responses", "chat"]],
    ["https://ws-test.cn-hongkong.maas.aliyuncs.com/compatible-mode/v1", "qwen4-max", ["responses", "chat"]],
    ["https://ws-test.ap-southeast-1.maas.aliyuncs.com/api/v1", "glm-5.3", ["responses", "chat", "claude"]],
  ] as const)("maps %s and %s to the documented endpoints", (root, id, supported) => {
    const route = select(id, [], root);
    expect(route.protocol).toBe(supported[0]);
    expect(route.protocols).toEqual(supported);
  });

  it("preserves a station's last declaration until an explicit change replaces it", () => {
    const id = "qwen4-max";
    const baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
    const models = [select(id, ["chat", "claude"], baseUrl)];
    const changed = refreshDirectory({ ...relay, baseUrl, models }, [{ id, protocols: ["chat"], toolOnly: false }]);
    expect(changed.models).toEqual([{ id, protocol: "chat", source: "directory" }]);
    const withoutHints = refreshDirectory(changed, [{ id, protocols: [], toolOnly: false }]);
    expect(withoutHints.models).toEqual(changed.models);
  });

  it("keeps relay declarations separate from vendor capabilities and coding plans", () => {
    for (const id of ["glm-5.4", "qwen4-max", "deepseek-flash"]) {
      expect(select(id, ["chat"])).toMatchObject({ protocol: "chat", source: "directory" });
      expect(select(id, ["chat"]).protocols).toBeUndefined();
      expect(select(id, ["chat", "claude", "responses"]).protocols).toEqual(["responses", "chat", "claude"]);
      expect(select(id, []).protocols).toBeUndefined();
    }
    for (const baseUrl of ["https://open.bigmodel.cn/api/coding/paas/v4", "https://open.bigmodel.cn.example/api/v1",
      "https://example.test/api/anthropic", "https://relay.ws-test.cn-beijing.maas.aliyuncs.com/api/v1",
      "https://dashscope.aliyuncs.com/proxy/compatible-mode/v1"]) {
      expect(select("glm-5.3", [], baseUrl).protocols).toBeUndefined();
    }
    expect(select("qwen4-max", ["chat"], "https://dashscope.aliyuncs.com/compatible-mode/v1").protocols).toBeUndefined();
  });
});
