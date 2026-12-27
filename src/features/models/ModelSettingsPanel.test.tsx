// @vitest-environment happy-dom

import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Model } from "../../generated/app-server/v2/Model";
import type { Channel, ProviderSettings } from "./types";
import { createModelDirectory } from "./modelDirectory";
import { EffortPicker } from "./EffortPicker";
import { ModelSettingsPanel } from "./ModelSettingsPanel";

afterEach(cleanup);

it("reads native levels on demand and keeps default distinct from disabled", async () => {
  const channel = { ...openAiChannel, conversation: { ...conversation, modelId: "gpt-5.4" } };
  const settings = { ...providerSettings, channels: [channel] };
  const model = createModelDirectory(settings).defaultModel;
  const read = vi.fn(async () => [{ ...(await loadModels())[0], model: "gpt-5.4" }]);
  const apply = vi.fn(async () => true);
  render(<EffortPicker model={model} settings={settings} disabled={false} busy={false}
    onOpen={vi.fn()} loadMetadata={read} onApply={apply} />);
  expect(read).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "推理强度：关闭" })));
  expect(read).toHaveBeenCalledWith("xz-openai-1");
  expect(screen.queryByTitle("medium")).toBeNull();
  expect(screen.queryByText("应用到当前对话")).toBeNull();
  await act(async () => fireEvent.click(screen.getByTitle("恢复默认")));
  expect(apply).toHaveBeenCalledWith(null);
  expect(apply).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("honors an outside click during a slow save without submitting twice", async () => {
  const channel: Channel = { ...openAiChannel, catalog: { kind: "gateway", models: [
    { id: "claude-opus-5-6", protocol: "claude" },
  ] }, conversation: { ...conversation, modelId: "claude-opus-5-6" } };
  const settings = { ...providerSettings, channels: [channel] };
  let finish!: () => void;
  const apply = vi.fn(() => new Promise<boolean>(resolve => { finish = () => resolve(true); }));
  render(<EffortPicker model={createModelDirectory(settings).defaultModel} settings={settings} disabled={false}
    busy={false} onOpen={vi.fn()} loadMetadata={vi.fn()} onApply={apply} />);
  fireEvent.click(screen.getByRole("button", { name: "推理强度：默认" }));
  fireEvent.click(screen.getByTitle("high"));
  fireEvent.pointerDown(document.body);
  await act(async () => finish());
  expect(apply).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("skips unchanged levels, keeps cancelled changes unapplied and permits retries", async () => {
  const channel: Channel = { ...openAiChannel, catalog: { kind: "gateway", models: [
    { id: "claude-opus-5-6", protocol: "claude", effort: "low" },
  ] }, conversation: { ...conversation, modelId: "claude-opus-5-6" } };
  const settings = { ...providerSettings, channels: [channel] };
  const model = createModelDirectory(settings).defaultModel;
  const apply = vi.fn(async () => true).mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("渠道保存失败"));
  const view = render(<EffortPicker model={model} settings={settings} disabled={false} busy={false}
    onOpen={vi.fn()} loadMetadata={vi.fn()} onApply={apply} />);
  const trigger = screen.getByRole("button", { name: "推理强度：低" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByTitle("low"));
  expect(apply).not.toHaveBeenCalled();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await act(async () => fireEvent.click(screen.getByTitle("max")));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByTitle("low").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByTitle("max"));
  expect((await screen.findByRole("alert")).textContent).toContain("渠道保存失败");
  expect(screen.getByTitle("low").getAttribute("aria-pressed")).toBe("true");
  await act(async () => fireEvent.click(screen.getByTitle("max")));
  expect(apply.mock.calls).toEqual([["max"], ["max"], ["max"]]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(<EffortPicker model={model} settings={settings} disabled={false} busy
    onOpen={vi.fn()} loadMetadata={vi.fn()} onApply={apply} />);
  expect(trigger.hasAttribute("disabled")).toBe(true);
});

const conversation = {
  modelId: "custom-model",
  reasoningEffort: "none" as const,
  reasoningSummary: null,
  verbosity: null,
  serviceTier: "default" as const,
};

const openAiChannel: Channel = {
  id: "openai-1",
  vendor: "openai",
  name: "OpenAI 官方",
  baseUrl: "https://api.openai.com/v1",
  catalog: { kind: "vendorDefault" },
  conversation,
};

const deepSeekChannel: Channel = {
  id: "deepseek-2",
  vendor: "deepseek",
  name: "DeepSeek 官方",
  baseUrl: "https://api.deepseek.com",
  catalog: { kind: "vendorDefault" },
  conversation: { modelId: "deepseek-flash", reasoningEffort: null, reasoningSummary: null, verbosity: null, serviceTier: "default" },
};

const providerSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: openAiChannel.id,
  channels: [openAiChannel, deepSeekChannel],
};

const loadModels = vi.fn(async (): Promise<Model[]> => [{
  id: "custom-model",
  model: "custom-model",
  upgrade: null,
  upgradeInfo: null,
  availabilityNux: null,
  availableAccessPrograms: null,
  displayName: "Custom model",
  description: "",
  modelSpecialty: null,
  hidden: false,
  supportedReasoningEfforts: [{ reasoningEffort: "none", description: "" }, { reasoningEffort: "high", description: "" }],
  defaultReasoningEffort: "none",
  inputModalities: ["text"],
  supportsPersonality: false,
  multiAgentVersion: null,
  additionalSpeedTiers: [],
  serviceTiers: [{ id: "priority", name: "Fast", description: "Faster, increased usage" }],
  defaultServiceTier: null,
  isDefault: true,
}]);

function renderPanel(overrides: Partial<ComponentProps<typeof ModelSettingsPanel>> = {}) {
  const onSave = vi.fn();
  render(
    <ModelSettingsPanel
      settings={conversation}
      providerSettings={providerSettings}
      loadModels={() => [{ model: conversation.modelId, protocol: "responses", defaults: conversation }]}
      loadMetadata={loadModels}
      onManageChannels={vi.fn()}
      onClose={vi.fn()}
      onSave={onSave}
      {...overrides}
    />,
  );
  return { onSave };
}

describe("ModelSettingsPanel", () => {
  it("sets one saved model as the new-chat default, retaining the original ID and allowing active work", async () => {
    const directory = createModelDirectory({ ...providerSettings, channels: [
      { ...openAiChannel, catalog: { kind: "gateway", models: [
        { id: conversation.modelId, protocol: "responses" }, { id: "deepseek-flash", protocol: "responses" },
      ] } }, deepSeekChannel,
    ] });
    const { onSave } = renderPanel({ settings: directory.defaultModel, loadModels: directory.choices, switchDisabled: true });
    expect(screen.queryByLabelText("渠道选择")).toBeNull();
    const trigger = screen.getByRole("button", { name: "新对话默认模型：custom-model" });
    fireEvent.click(trigger);
    expect(screen.queryByText("OpenAI 官方")).toBeNull();
    expect(screen.queryByLabelText("筛选渠道")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: /deepseek-flash/ }));
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    expect(onSave).toHaveBeenCalledWith({ conversation: deepSeekChannel.conversation, channelId: openAiChannel.id, requiresRestart: false });
  });

  it("dismisses the model list before the settings dialog and keeps unsaved preferences", async () => {
    const onClose = vi.fn();
    const { onSave } = renderPanel({ onClose });
    fireEvent.click(await screen.findByTitle("high"));
    const trigger = screen.getByRole("button", { name: "新对话默认模型：custom-model" });
    trigger.focus();
    fireEvent.click(trigger);
    const selected = screen.getByRole("button", { name: "custom-model" });
    expect(document.activeElement).toBe(selected);
    fireEvent.keyDown(selected, { key: "Escape" });
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("dialog", { name: "新对话默认模型" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTitle("high").getAttribute("aria-pressed")).toBe("true");
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("ignores late catalog failures while saving and keeps the real failure on screen", async () => {
    let rejectRead!: (error: Error) => void;
    let rejectSave!: (error: Error) => void;
    const read = vi.fn(() => new Promise<Model[]>((_, reject) => { rejectRead = reject; }));
    renderPanel({
      loadMetadata: read,
      onSave: () => new Promise<void>((_, reject) => { rejectSave = reject; }),
    });
    expect(screen.getByText("新对话默认模型")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    await act(async () => rejectRead(new Error("app-server 已停止")));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => rejectSave(new Error("重启失败")));
    expect(screen.getByRole("alert").textContent).toBe("重启失败");
    expect(read).toHaveBeenCalledOnce();
  });

  it("reports a genuine catalog error only for its own channel", async () => {
    renderPanel({ loadMetadata: async () => { throw new Error("连接失败"); } });
    expect((await screen.findByRole("alert")).textContent).toContain("连接失败");
  });

  it("keeps the draft and reports restart failures", async () => {
    const onClose = vi.fn();
    renderPanel({ onClose, onSave: vi.fn(async () => { throw new Error("重启失败"); }) });
    fireEvent.click(await screen.findByRole("button", { name: "适中" }));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    expect(await screen.findByText("重启失败")).toBeTruthy();
    expect(screen.getByRole("button", { name: "适中" }).getAttribute("aria-pressed")).toBe("true");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("blocks verbosity restarts if a task starts while the editor is open", async () => {
    const { onSave } = renderPanel({ switchDisabled: true });
    fireEvent.click(await screen.findByRole("button", { name: "适中" }));
    expect(screen.getByRole("button", { name: "保存配置" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    expect(await screen.findByText(/完成后再保存回答偏好/)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "默认" })[2]);
    expect(screen.queryByText(/完成后再保存回答偏好/)).toBeNull();
    expect(screen.getByRole("button", { name: "保存配置" }).hasAttribute("disabled")).toBe(false);
  });
  it("saves native reasoning summary and catalog-declared service tier without restarting", async () => {
    const { onSave } = renderPanel();

    await waitFor(() => expect(screen.getByRole("button", { name: "快速" })).toBeTruthy());
    fireEvent.click(screen.getByTitle("high"));
    fireEvent.click(screen.getAllByRole("button", { name: "详细" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "快速" }));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      conversation: { ...conversation, reasoningEffort: "high", reasoningSummary: "detailed", serviceTier: "priority" },
      channelId: openAiChannel.id,
      requiresRestart: false,
    }));
  });

  it("restarts only when an app-server startup parameter changes", async () => {
    const { onSave } = renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "适中" }));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      conversation: { ...conversation, verbosity: "medium" },
      channelId: openAiChannel.id,
      requiresRestart: true,
    }));
  });

  it("labels the extended effort levels without changing the submitted value", async () => {
    const model = { ...(await loadModels())[0], supportedReasoningEfforts: ["ultra", "persistent"].map(reasoningEffort => ({ reasoningEffort, description: "" })) };
    const { onSave } = renderPanel({ loadMetadata: async () => [model] });
    expect((await screen.findByTitle("ultra")).textContent).toBe("超强");
    fireEvent.click(screen.getByRole("button", { name: "持续" }));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      conversation: { ...conversation, reasoningEffort: "persistent" },
    })));
  });

  it("omits the tier picker when there is no alternative or saved override", async () => {
    const models = [{ ...(await loadModels())[0], serviceTiers: [] }];
    renderPanel({ loadMetadata: vi.fn(async () => models) });
    expect(screen.queryByText("服务层级")).toBeNull();
  });

  it("does not persist a service tier that the selected model does not declare", async () => {
    const { onSave } = renderPanel({
      settings: { ...conversation, serviceTier: "priority" },
      loadMetadata: vi.fn(async () => [{ ...(await loadModels())[0], serviceTiers: [] }]),
    });

    await screen.findByText("推理强度");
    expect(screen.queryByText("服务层级")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      conversation: { ...conversation, serviceTier: "default" },
      channelId: openAiChannel.id,
      requiresRestart: false,
    }));
  });


  it.each([
    ["claude", "claude-sonnet-5-6", "max"], ["gemini", "models/gemini-3-flash-preview", "minimal"],
    ["chat", "gpt-6.3-astra", "xhigh"], ["chat", "glm-5.3", "max"], ["claude", "qwen4-max", "xhigh"],
  ] as const)("uses only explicit %s route effort, without loading Core", (protocol, id, level) => {
    const channel: Channel = { ...openAiChannel, catalog: { kind: "gateway", models: [{ id, protocol, effort: "low" }] },
      conversation: { ...conversation, modelId: id, reasoningEffort: null } };
    const provider = { ...providerSettings, channels: [channel] };
    const directory = createModelDirectory(provider);
    const loadMetadata = vi.fn();
    const { onSave } = renderPanel({ providerSettings: provider, settings: directory.defaultModel, loadModels: directory.choices, loadMetadata });
    expect(loadMetadata).not.toHaveBeenCalled();
    expect(screen.queryByText(/推理摘要|回答详细程度|服务层级/)).toBeNull();
    expect(screen.getByTitle("low").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTitle(level));
    fireEvent.click(screen.getByText("保存配置"));
    expect(onSave).toHaveBeenCalledWith({ conversation: channel.conversation, channelId: channel.id, requiresRestart: true, routeEffort: level });
  });
});
