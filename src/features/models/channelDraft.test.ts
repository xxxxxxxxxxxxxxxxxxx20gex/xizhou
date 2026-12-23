import { describe, expect, it } from "vitest";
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
    expect(refreshDirectory({ ...relay, models }, directory).models).toEqual(models);
  });
});
