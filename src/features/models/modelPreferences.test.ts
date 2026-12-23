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

  it("shows distinct effort levels for Qwen and GLM without GPT-only controls", () => {
    expect(modelPreferences("responses", "qwen4-max")).toEqual({
      efforts: ["none", "low", "high", "xhigh"], summary: false, verbosity: false, tiers: [],
    });
    expect(modelPreferences("claude", "qwen3.8-flash").efforts).toEqual(["low", "medium", "xhigh"]);
    expect(modelPreferences("chat", "qwen4-max").efforts).toEqual(["none", "low", "high", "xhigh"]);
    expect(modelPreferences("chat", "glm-5.3-flashx").efforts).toEqual(["low", "high", "max"]);
    expect(modelPreferences("chat", "glm-5.4").efforts).toEqual(["low", "high", "max"]);
    expect(modelPreferences("claude", "glm-5.4").efforts).toEqual([]);
    expect(modelPreferences("gemini", "qwen4-max").efforts).toEqual([]);
    expect(modelPreferences("chat", "proxy/qwen4-max").efforts).toEqual([]);
  });

  it("uses the service's own parameter contract when it hosts the same model", () => {
    const bigmodel = "https://open.bigmodel.cn/api/v1/";
    const bailian = "https://dashscope.aliyuncs.com/compatible-mode/v1";
    expect(modelPreferences("chat", "glm-5.2", undefined, bigmodel).efforts).toEqual(["none", "high", "max"]);
    expect(modelPreferences("responses", "glm-5.3", undefined, bigmodel).efforts).toEqual(["high", "max"]);
    expect(modelPreferences("responses", "glm-5.3", undefined, bailian).efforts).toEqual(["low", "high", "max"]);
    expect(modelPreferences("claude", "glm-5.3", undefined, bailian).efforts).toEqual(["low", "high", "max"]);
    expect(modelPreferences("chat", "deepseek-v4-pro", undefined, bailian).efforts).toEqual(["high", "max"]);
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
