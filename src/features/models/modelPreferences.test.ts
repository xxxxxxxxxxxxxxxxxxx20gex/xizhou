import { describe, expect, it } from "vitest";
import { modelPreferences } from "./modelPreferences";

describe("documented model parameters", () => {
  it("keeps protocol-specific limits even with the same upstream ID", () => {
    expect(modelPreferences("chat", "gpt-6.3-astra").efforts).toEqual(["low", "medium", "high", "xhigh"]);
    expect(modelPreferences("responses", "gpt-6.3-astra").efforts).toContain("max");
    expect(modelPreferences("claude", "claude-opus-4-6").efforts).not.toContain("xhigh");
    expect(modelPreferences("claude", "claude-sonnet-5-6").efforts).toContain("xhigh");
    expect(modelPreferences("gemini", "models/gemini-3-pro-preview").efforts).toEqual(["low", "high"]);
    expect(modelPreferences("gemini", "gemini-2.5-pro").efforts).toEqual([]);
  });

  it("does not advertise ineffective controls or infer capabilities from custom aliases", () => {
    expect(modelPreferences("responses", "deepseek-flash")).toEqual({
      efforts: ["none", "low", "high", "max"], summary: false, verbosity: false, tiers: [],
    });
    expect(modelPreferences("chat", "deepseek-v4-pro").efforts).toEqual(["low", "high", "max"]);
    expect(modelPreferences("claude", "relay/claude-sonnet-5-6").efforts).toEqual([]);
    expect(modelPreferences("responses", "unknown").efforts).toEqual([]);
  });
});
