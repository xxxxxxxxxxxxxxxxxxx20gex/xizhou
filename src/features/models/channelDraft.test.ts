import { describe, expect, it } from "vitest";
import { routeFor, protocolOptions } from "./modelProtocols";
import { channelFromDraft, editChannel, refreshDirectory } from "./channelDraft";
import { defaultConversation } from "./channels";
import { createModelDirectory } from "./modelDirectory";
import type { Channel, ModelProtocol, ModelRoute } from "./types";

const relay: Channel = {
  id: "relay", vendor: "gateway", name: "", baseUrl: "https://example.test/v1",
  catalog: { kind: "gateway", models: [] }, conversation: defaultConversation(),
};
const select = (id: string, baseUrl = relay.baseUrl) => routeFor({ id, toolOnly: false }, { ...relay, baseUrl });

describe("local protocol rules", () => {
  it.each([
    ["gpt-6.3-astra", ["responses", "chat"]], ["gpt-6-astra", ["responses", "chat"]],
    ["gpt-5.4-2026-03-05", ["responses", "chat"]], ["gpt-5.4-pro", ["responses"]],
    ["gpt-5.3-codex", ["responses"]], ["gpt-5-codex", ["responses"]],
    ["claude-opus-5-6", ["claude", "chat"]], ["gemini-4-carbon", ["gemini", "chat"]],
    ["models/gemini-3.8-flash", ["gemini", "chat"]],
    ["deepseek-flash", ["responses", "chat", "claude"]], ["deepseek-v4-pro", ["responses", "chat", "claude"]],
    ["glm-5.4", ["responses", "chat", "claude"]], ["glm-5.3", ["responses", "chat", "claude"]],
    ["glm-5.2", ["chat", "claude"]], ["qwen4-max", ["responses", "chat", "claude"]],
    ["qwen-plus", ["chat", "claude"]], ["qwen3.8-omni-flash", ["responses", "chat"]],
  ] as const)("uses documented %s capabilities for IDs alone and ignores relay constraints", (id, expected) => {
    const item = { id, protocols: ["chat", "gemini"], owner: "unrelated", toolOnly: false };
    const route = select(id);
    expect(routeFor(item, relay)).toEqual(route);
    expect(route.id).toBe(id);
    expect(route.protocol).toBe(expected[0]);
    expect(protocolOptions(route, relay)).toEqual(expected);
    expect(route.protocols ?? [route.protocol]).toEqual(expected);
    expect(protocolOptions({ id, protocol: "chat", source: "directory", replacementProtocols: ["chat"] }, relay)).toEqual(expected);
  });

  it.each([
    ["https://api.deepseek.com/anthropic/v1", "deepseek-flash", ["claude", "responses", "chat"]],
    ["https://api.openai.com/v1", "gpt-5.2", ["responses", "chat"]],
    ["https://api.anthropic.com", "claude-opus-5-6", ["claude", "chat"]],
    ["https://generativelanguage.googleapis.com/v1beta/openai", "gemini-helium", ["chat", "gemini"]],
    ["https://open.bigmodel.cn/api/paas/v4/", "glm-5.4", ["chat", "responses", "claude"]],
    ["https://open.bigmodel.cn/api/v1", "glm-5.3", ["responses", "chat", "claude"]],
    ["https://open.bigmodel.cn/api/anthropic", "glm-5.2", ["claude", "chat"]],
    ["https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen4-max", ["responses", "chat", "claude"]],
    ["https://dashscope-intl.aliyuncs.com/apps/anthropic", "qwen-plus", ["claude", "chat"]],
    ["https://ws-test.cn-beijing.maas.aliyuncs.com/apps/anthropic/v1", "qwen3.8-omni-flash", ["responses", "chat"]],
    ["https://ws-test.cn-hongkong.maas.aliyuncs.com/compatible-mode/v1", "qwen4-max", ["responses", "chat"]],
    ["https://ws-test.ap-southeast-1.maas.aliyuncs.com/api/v1", "glm-5.2", ["responses", "chat", "claude"]],
  ] as const)("respects the documented service root %s for %s", (root, id, expected) => {
    const route = select(id, root);
    expect(route.protocol).toBe(expected[0]);
    expect(route.protocols).toEqual(expected);
    expect(protocolOptions(route, { ...relay, baseUrl: root })).toEqual(expected);
  });

  it.each(["custom", "gpt-6.3-astra-proxy", "gpt-6.3-astra-2099-01-01", "CLAUDE-OPUS-5-6", "org/gemini-helium"])(
    "keeps an unknown alias editable without registering every option for %s", id => {
      const route = select(id);
      expect(route.protocols).toBeUndefined();
      const choices = protocolOptions({ ...route, source: "directory", protocols: ["chat"] }, relay);
      expect(choices).toEqual(id.includes("/") ? ["responses", "chat", "claude"] : ["responses", "chat", "claude", "gemini"]);
      expect(choices).toContain(route.protocol);
    });

  it("does not rewrite service paths for a similarly named relay or a coding plan", () => {
    for (const baseUrl of ["https://open.bigmodel.cn/api/coding/paas/v4", "https://open.bigmodel.cn.example/api/v1",
      "https://example.test/api/anthropic", "https://dashscope.aliyuncs.com/proxy/compatible-mode/v1"]) {
      expect(select("alias", baseUrl).protocols).toBeUndefined();
      expect(select("glm-5.3", baseUrl).protocol).toBe("responses");
    }
    expect(select("models/Flash", "https://relay.test/v1beta")).toMatchObject({ protocol: "gemini", googleAuth: true });
  });

  it("keeps unknown models on a single selected path even at official endpoints", () => {
    for (const baseUrl of ["https://api.openai.com/v1", "https://generativelanguage.googleapis.com/v1beta",
      "https://api.deepseek.com", "https://api.anthropic.com", "https://open.bigmodel.cn/api/paas/v4",
      "https://dashscope.aliyuncs.com/compatible-mode/v1"]) {
      const route = select("unlisted", baseUrl);
      const options = protocolOptions(route, { ...relay, baseUrl });
      expect(options).toContain(route.protocol);
      expect(options.length).toBeGreaterThan(1);
      expect(route.protocols).toBeUndefined();
    }
  });

  it.each(["Pro", "gemini-3.8-flash"])("uses the same Gemini auth for manually added %s across equivalent roots", id => {
    const root = "https://relay.test/proxy/v1beta";
    const expected = select(id, root);
    expect(expected).toMatchObject({ protocol: "gemini", googleAuth: true });
    for (const baseUrl of [root + " ", "  " + root + "/ ", root + "//"]) {
      const draft = { ...editChannel(relay), baseUrl, modelId: id, models: [select(id, baseUrl)] };
      const saved = channelFromDraft(draft, null);
      expect(saved.catalog).toEqual({ kind: "gateway", models: [expected] });
      expect(protocolOptions(expected, draft)).toEqual(protocolOptions(expected, saved));
    }
    expect(select(id, relay.baseUrl).googleAuth).toBeUndefined();
  });

  it("preserves configured alternatives and effort when undoing an edit", () => {
    const id = "custom";
    const saved: ModelRoute = { id, protocol: "chat", protocols: ["claude", "chat"], effort: "high" };
    const channel: Channel = { ...relay, catalog: { kind: "gateway", models: [saved] } };
    const undo = routeFor({ id, toolOnly: false }, relay, "chat");
    const draft = { ...editChannel(channel), models: [undo] };
    expect(channelFromDraft(draft, channel).catalog).toEqual(channel.catalog);
    const other = channelFromDraft({ ...draft, baseUrl: "https://another.test" }, channel);
    expect(other.catalog).toEqual({ kind: "gateway", models: [undo] });
  });

  it("keeps the Google auth header for a saved Gemini alias after switching the default to Chat", () => {
    const id = "native-alias";
    const saved: ModelRoute = { id, protocol: "gemini", googleAuth: true };
    const channel: Channel = { ...relay, catalog: { kind: "gateway", models: [saved] } };
    const changed = routeFor({ id, toolOnly: false, googleAuth: true }, relay, "chat");
    const updated = channelFromDraft({ ...editChannel(channel), modelId: id, models: [changed] }, channel);
    expect(updated.catalog).toMatchObject({
      models: [{ id, protocol: "chat", protocols: ["chat", "gemini"], googleAuth: true }],
    });
  });

  it.each(["gpt-6.3-astra", "alias"])("keeps the saved %s choice until edited and restores older sessions", id => {
    const saved: ModelRoute = { id, protocol: "chat", source: "directory", effort: "high" };
    const original: Channel = { ...relay, catalog: { kind: "gateway", models: [saved] },
      conversation: { ...defaultConversation(), modelId: id } };
    const draft = refreshDirectory(editChannel(original), [{ id, toolOnly: false }]);
    expect(draft.models).toEqual([saved]);
    expect(refreshDirectory(draft, [{ id: "other", toolOnly: false }]).models).toEqual([saved]);
    const protocol: ModelProtocol = "responses";
    const changed = routeFor({ id, toolOnly: false }, draft, protocol);
    const next = channelFromDraft({ ...draft, models: [changed] }, original);
    const directory = createModelDirectory({ schemaVersion: 2, activeChannelId: relay.id, channels: [next] });
    expect(directory.choices().map(m => m.protocol)).toEqual(["responses"]);
    expect(directory.recorded("xz-relay.chat/" + id, "xizhou_compat").original?.route?.protocol).toBe("chat");
    expect(directory.recorded(id, "xz-relay").original?.route?.protocol).toBe("responses");
    expect(directory.choices("claude")).toEqual([]);
    expect(next.catalog.kind === "gateway" && next.catalog.models[0].effort).toBeUndefined();
    expect(original.catalog).toEqual({ kind: "gateway", models: [saved] });
  });
});
