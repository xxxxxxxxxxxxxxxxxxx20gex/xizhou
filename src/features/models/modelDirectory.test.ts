import { describe, expect, it } from "vitest";
import { appendOpenAiBuiltinModels, createChannel, defaultConversation } from "./channels";
import { runtimeChange } from "./gatewayModels";
import { chooseModel, createModelDirectory, modelTitle } from "./modelDirectory";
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
  it("only offers saved IDs, disambiguates duplicate names and restores a nested upstream ID exactly", () => {
    const directory = createModelDirectory(both);
    const choices = directory.choices(appendOpenAiBuiltinModels([]));
    expect(choices.map(item => item.model)).toEqual(["xz-a/" + id, "xz-a/gpt-6-sol", "xz-b/" + id]);
    expect(choices[1].supportedReasoningEfforts.length).toBeGreaterThan(0);
    expect(choices[0].supportedReasoningEfforts).toEqual([]);
    expect(choices[0].defaults?.route?.channelName).not.toBe(choices[2].defaults?.route?.channelName);
    const target = chooseModel(directory.defaultModel, choices[2]);
    expect(target).toMatchObject({ modelId: "xz-b/" + id, verbosity: "high", reasoningSummary: "detailed" });
    expect(directory.resolve(target.modelId)).toEqual(target);
    expect(modelTitle(target)).toContain(id);
    expect(modelTitle(target)).not.toContain("xz-");
    expect(directory.defaultModel.route?.channelId).toBe("a");
    expect(b.conversation).not.toHaveProperty("route");
  });

  it("uses the exact route protocol and never guesses ambiguous historical IDs", () => {
    const directory = createModelDirectory(both, ["b"]);
    expect(directory.protocolFor("xz-a/" + id)).toBe("chat");
    expect(directory.protocolFor("xz-b/" + id)).toBe("responses");
    expect(directory.protocolFor(id)).toBeNull();
    expect(directory.protocolFor("gpt-6-sol")).toBe("responses");
    expect(directory.current(directory.choices([])[2].defaults!, "chat")).toBeNull();
  });

  it("does not rebind retired, unknown, ambiguous or uncredentialed historical IDs", () => {
    const onlyB = createModelDirectory({ ...both, routed: true, channels: [b], activeChannelId: "b" });
    const keylessA = createModelDirectory(both, ["b"]);
    expect(keylessA.choices([]).filter(choice => !choice.needsKey)).toHaveLength(1);
    expect(keylessA.choices([]).filter(choice => choice.needsKey)).toHaveLength(2);
    for (const lookup of [onlyB, keylessA]) {
      for (const missing of [id, "xz-a/" + id, "xz-removed/" + id, "xz-b/" + id.toLowerCase(), "xz-b/unknown"]) {
        expect(lookup.resolve(missing)).toBeNull();
      }
      expect(lookup.resolve("xz-b/" + id)?.route?.channelId).toBe("b");
      expect(lookup.current(createModelDirectory(both).defaultModel)).toBeNull();
    }
  });

  it("honors direct IDs until a second channel is configured and updates renamed labels without changing ownership", () => {
    const single = { ...both, channels: [a] };
    const original = createModelDirectory(single).defaultModel;
    expect(original.modelId).toBe(id);
    const renamed = { ...both, channels: [{ ...a, name: "New label" }, b] };
    expect(createModelDirectory(renamed).current(original)).toMatchObject({
      modelId: "xz-a/" + id, route: { channelName: "New label", originalId: id },
    });
    expect(runtimeChange(both, renamed)).toBe(false);
    expect(runtimeChange(single, both)).toBe(true);
    const singleNative = { ...both, channels: [b] };
    const extra: Channel = { ...b, catalog: { kind: "gateway", models: [{ id, protocol:"responses" }, { id: "other", protocol:"responses" }] } };
    expect(runtimeChange(singleNative, { ...singleNative, channels: [extra] })).toBe(false);
    expect(runtimeChange(both, { ...both, channels: [a, extra] })).toBe(true);
  });
});
