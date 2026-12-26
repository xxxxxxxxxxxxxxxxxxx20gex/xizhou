import { describe, expect, it } from "vitest";
import { createChannel, defaultConversation } from "./channels";
import { runtimeChange } from "./gatewayModels";
import { chooseModel, createModelDirectory, modelLabel, threadModelParams } from "./modelDirectory";
import type { Channel, ProviderSettings } from "./types";

const id = "team/Chat-Original";
const a: Channel = {
  ...createChannel("gateway", []), id: "a", name: "Station", baseUrl: "https://first.example/v1",
  catalog: { kind: "gateway", models: [{ id, protocol: "chat" }, { id: "gpt-6-sol", protocol: "responses" }] },
  conversation: { ...defaultConversation(), modelId: id },
};
const b: Channel = { ...a, id: "b", baseUrl: "https://second.example/v1",
  catalog: { kind: "gateway", models: [{ id, protocol: "responses" }] },
  conversation: { ...a.conversation, verbosity: "high", reasoningSummary: "detailed" },
};
const both: ProviderSettings = { schemaVersion: 2, activeChannelId: "a", channels: [a, b] };

describe("cross-channel model directory", () => {
  it("keeps raw native IDs distinct from picker IDs and never rebinds a missing provider", () => {
    const directory = createModelDirectory(both);
    const target = directory.recorded(id, "xz-b").original!;
    expect(threadModelParams(target)).toEqual({ model: id, modelProvider: "xz-b" });
    expect(directory.choices("responses", "xz-b").map(m => m.model)).toEqual(["xz-b/" + id]);
    expect(directory.current(directory.choices("responses")[0].defaults, "responses", "xz-b")).toBeNull();
    expect(createModelDirectory(both, ["a"]).recorded(id, "xz-b").original).toBeNull();
    expect(directory.recorded(id, "xz-missing").original).toBeNull();
    expect(directory.choices("responses", "xz-missing")).toEqual([]);
    expect(threadModelParams(directory.recorded("xz-b/" + id, "codex_shell_gateway").original!))
      .toEqual({ model: "xz-b/" + id, modelProvider: "codex_shell_gateway" });
  });

  it.each([
    ["chat", id],
    ["claude", "claude-opus-5-6"],
    ["gemini", "models/gemini-3.1-pro-preview"],
  ] as const)("keeps the %s wire ID and prompt lookup key stable on restore", (protocol, model) => {
    const site: Channel = { ...a, conversation: { ...a.conversation, modelId: model },
      catalog: { kind: "gateway", models: [{ id: model, protocol }] } };
    const single = createModelDirectory({ ...both, channels: [site] });
    const wire = { model: `xz-a.${protocol}/${model}`, modelProvider: "xizhou_compat" };
    expect(threadModelParams(single.defaultModel)).toEqual(wire);
    const changed: Channel = { ...site, catalog: { kind: "gateway", models: [
      { id: model, protocol: "responses", protocols: ["responses", protocol] },
    ] } };
    const directory = createModelDirectory({ ...both, channels: [changed, b], activeChannelId: "b" });
    expect(threadModelParams(directory.recorded(model, "xz-a").original!)).toEqual({ model, modelProvider: "xz-a" });
    const restored = directory.recorded(wire.model, wire.modelProvider);
    expect(restored.protocol).toBe(protocol);
    expect(restored.original?.route?.channelId).toBe("a");
    expect(threadModelParams(restored.original!)).toEqual(wire);
    expect(directory.recorded(wire.model, "xz-a").original).toBeNull();
    expect(modelLabel(restored.original!)).toBe(model);
  });

  it("offers only the active channel and preserves the original destination of older conversations", () => {
    const directory = createModelDirectory(both);
    const choices = directory.choices();
    expect(choices.map(item => item.model)).toEqual(["xz-a/" + id, "xz-a/gpt-6-sol"]);
    const switched = createModelDirectory({ ...both, activeChannelId: "b" });
    expect(switched.choices().map(item => item.model)).toEqual(["xz-b/" + id]);
    const target = chooseModel(directory.defaultModel, switched.choices()[0]);
    expect(directory.isPrimaryChoice(target)).toBe(false);
    expect(runtimeChange(both, { ...both, activeChannelId: "b" })).toBe(false);
    expect(target).toMatchObject({ modelId: "xz-b/" + id, verbosity: "high", reasoningSummary: "detailed" });
    expect(directory.resolve(target.modelId)).toEqual(target);
    expect(modelLabel(target)).toContain(id);
    expect(modelLabel(target)).not.toContain("xz-");
    expect(directory.defaultModel.route?.channelId).toBe("a");
    expect(b.conversation).not.toHaveProperty("route");
  });

  it("uses the exact route protocol and never guesses ambiguous historical IDs", () => {
    const directory = createModelDirectory(both, ["b"]);
    expect(directory.protocolFor("xz-a/" + id)).toBe("chat");
    expect(directory.protocolFor("xz-b/" + id)).toBe("responses");
    expect(directory.protocolFor(id)).toBeNull();
    expect(directory.protocolFor("gpt-6-sol")).toBe("responses");
    expect(directory.current(directory.resolve("xz-b/" + id)!, "chat")).toBeNull();
  });

  it("does not rebind retired, unknown, ambiguous or uncredentialed historical IDs", () => {
    const onlyB = createModelDirectory({ ...both, routed: true, channels: [b], activeChannelId: "b" });
    const keylessA = createModelDirectory(both, ["b"]);
    expect(keylessA.choices()).toEqual([]);
    expect(keylessA.hasAvailable).toBe(false);
    for (const lookup of [onlyB, keylessA]) {
      for (const missing of [id, "xz-a/" + id, "xz-removed/" + id, "xz-b/" + id.toLowerCase(), "xz-b/unknown"]) {
        expect(lookup.resolve(missing)).toBeNull();
      }
      expect(lookup.resolve("xz-b/" + id)?.route?.channelId).toBe("b");
      expect(lookup.current(createModelDirectory(both).defaultModel)).toBeNull();
    }
  });

  it("honors direct IDs until a second channel is configured and preserves renamed routes without changing ownership", () => {
    const single = { ...both, channels: [a] };
    const original = createModelDirectory(single).defaultModel;
    expect(original.modelId).toBe(id);
    const renamed = { ...both, channels: [{ ...a, name: "New label" }, b] };
    expect(createModelDirectory(renamed).current(original)).toMatchObject({
      modelId: "xz-a/" + id, route: { channelId: "a", originalId: id },
    });
    expect(runtimeChange(both, renamed)).toBe(false);
    expect(runtimeChange(single, both)).toBe(true);
    const singleNative = { ...both, channels: [b] };
    const extra: Channel = { ...b, catalog: { kind: "gateway", models: [{ id, protocol:"responses" }, { id: "other", protocol:"responses" }] } };
    expect(runtimeChange(singleNative, { ...singleNative, channels: [extra] })).toBe(false);
    expect(runtimeChange(both, { ...both, channels: [a, extra] })).toBe(true);
  });

  it("uses an advertised endpoint in a locked conversation and remembers it after switching defaults", () => {
    const relay: Channel = { ...a, catalog: { kind: "gateway", models: [
      { id, protocol: "chat", protocols: ["chat", "responses"] },
    ] } };
    const single = { ...both, channels: [relay] };
    const directory = createModelDirectory(single);
    expect(directory.choices().map(item => item.model)).toEqual(["xz.chat/" + id]);
    expect(directory.choices("gemini")).toEqual([]);
    expect(directory.choices(null)).toEqual([]);
    const alternate = directory.choices("responses")[0].defaults;
    expect(modelLabel(alternate)).toBe(id);
    expect(directory.resolve(alternate.modelId)).toEqual(alternate);
    expect(directory.isPrimaryChoice(alternate)).toBe(false);
    expect(directory.isPrimaryChoice(directory.defaultModel)).toBe(true);
    expect(directory.current(alternate, "chat")).toBeNull();
    const multi = createModelDirectory({ ...both, channels: [relay, b] });
    expect(multi.resolve(alternate.modelId)).toBeNull();
    expect(multi.protocolFor(alternate.modelId)).toBe("responses");
    expect(multi.current(alternate, "responses")?.modelId).toBe("xz-a.responses/" + id);
    expect(multi.protocolFor("xz-a.claude/" + id)).toBeNull();
    const changed: Channel = { ...relay, catalog: { kind: "gateway", models: [
      { id, protocol: "responses", protocols: ["responses", "chat"] },
    ] } };
    expect(createModelDirectory({ ...single, channels: [changed] }).protocolFor(directory.defaultModel.modelId)).toBe("chat");
    expect(runtimeChange(single, { ...single, channels: [a] })).toBe(true);
    const reordered: Channel = { ...relay, catalog: { kind: "gateway", models: [
      { id, protocol: "chat", protocols: ["responses", "chat"] },
    ] } };
    expect(runtimeChange(single, { ...single, channels: [reordered] })).toBe(false);
    expect(runtimeChange(single, { ...single, channels: [{ ...relay, catalog: { kind: "gateway", models: [{id, protocol:"chat"}] } }] })).toBe(true);
  });

  it("does not route a conversation to an unselected replacement or restart for menu-only changes", () => {
    const relay: Channel = { ...a, catalog: { kind: "gateway", models: [
      { id, protocol: "chat", source: "manual", replacementProtocols: ["claude"] },
    ] } };
    const saved = { ...both, channels: [relay] };
    const directory = createModelDirectory(saved);
    expect(directory.choices().map(item => item.protocol)).toEqual(["chat"]);
    expect(directory.choices("claude")).toEqual([]);
    expect(directory.resolve("xz.claude/" + id)).toBeNull();
    const edited: Channel = { ...relay, catalog: { kind: "gateway", models: [
      { id, protocol: "chat", source: "manual", replacementProtocols: ["responses"] },
    ] } };
    expect(runtimeChange(saved, { ...saved, channels: [edited] })).toBe(false);
  });
});
