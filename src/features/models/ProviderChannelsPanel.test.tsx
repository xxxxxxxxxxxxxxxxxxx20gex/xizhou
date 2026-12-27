// @vitest-environment happy-dom

import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderChannelsPanel } from "./ProviderChannelsPanel";
import { createChannel } from "./channels";
import type { Channel, DiscoveredModel, ProviderSettings } from "./types";

vi.mock("@tauri-apps/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  invoke: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn(async () => undefined) }));

const yunyi = createChannel("yunyi", []);

const openAiChannel: Channel = {
  id: "openai-1",
  vendor: "openai",
  name: "OpenAI 官方",
  baseUrl: "https://api.openai.com/v1",
  catalog: { kind: "vendorDefault" },
  conversation: { modelId: "gpt-test", reasoningEffort: null, reasoningSummary: null, verbosity: null, serviceTier: "default" },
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

function createOnSave() {
  return vi.fn<(settings: ProviderSettings, requiresRestart?: boolean) => Promise<void>>(async () => undefined);
}

function savedSettings(onSave: ReturnType<typeof createOnSave>) {
  return onSave.mock.calls[0][0];
}

beforeEach(() => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: { transformCallback: () => 1 } });
  vi.mocked(invoke).mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const input = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const directory: DiscoveredModel[] = [
  { id: "org/Shared", category: "language", protocols: ["chat", "responses"], toolOnly: false },
  { id: "plain-ID", category: "language", protocols: [], toolOnly: false },
  { id: "Claude", category: "language", protocols: ["claude"], toolOnly: false },
  { id: "image", category: "image", protocols: [], toolOnly: true },
];
function report(models: DiscoveredModel[] = directory) {
  vi.mocked(invoke).mockResolvedValueOnce({ status: 200, models, modelCount: models.length, message: "读取完成" });
}
function panel(settings = providerSettings, busy = false, keys = ["openai-1"]) {
  const onSave = createOnSave();
  render(<ProviderChannelsPanel settings={settings} keyedChannels={keys} switchDisabled={busy} onSave={onSave} />);
  return onSave;
}

function addChannel() {
  click("新增渠道");
  input("Base URL", "https://example.test/v1");
  input("API Key", "test-only-key");
}

describe("ProviderChannelsPanel", () => {
  it("configures the built-in Yunyi endpoint with the user's first selected model", async () => {
    const save = panel({ schemaVersion: 2, activeChannelId: yunyi.id, channels: [yunyi] }, false, []);
    expect((screen.getByLabelText("使用渠道 云驿") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("link", { name: "gateway.doublell.online" }));
    expect(openUrl).toHaveBeenCalledWith("https://gateway.doublell.online/");
    expect(save).not.toHaveBeenCalled();
    click("编辑 云驿");
    expect((screen.getByLabelText("Base URL") as HTMLInputElement).value).toBe("https://gateway.doublell.online/v1");
    expect((screen.getByLabelText("API Key") as HTMLInputElement).placeholder).toBe("填写此地址的 API Key");
    expect(screen.getByRole("link", { name: "云驿官网" }).getAttribute("href")).toBe("https://gateway.doublell.online/");
    expect(invoke).not.toHaveBeenCalled();
    input("API Key", "test-only-key");
    report();
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("plain-ID"));
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(savedSettings(save)).toMatchObject({
      activeChannelId: yunyi.id,
      channels: [{ id: yunyi.id, catalog: { kind: "gateway", models: [{ id: "plain-ID" }] }, conversation: { modelId: "plain-ID" } }],
    });
    expect(save).toHaveBeenCalledWith(savedSettings(save), true, { channelId: yunyi.id, secret: "test-only-key" });
  });

  it("identifies an old renamed endpoint and offers Yunyi separately without reusing its key", async () => {
    const relay = { ...openAiChannel, baseUrl: "https://relay.test/v1" };
    const save = panel({ ...providerSettings, channels: [relay] });
    expect(screen.queryByText("OpenAI 官方")).toBeNull();
    click("编辑 relay.test");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("relay.test");
    expect((screen.getByLabelText("Base URL") as HTMLInputElement).value).toBe(relay.baseUrl);
    expect(screen.getByPlaceholderText("留空则继续使用已保存的密钥")).toBeTruthy();
    click("取消");
    click("新增渠道");
    expect((screen.getByLabelText("渠道预设") as HTMLSelectElement).value).toBe("yunyi");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("云驿");
    expect((screen.getByLabelText("Base URL") as HTMLInputElement).value).toBe(yunyi.baseUrl);
    expect(screen.getByPlaceholderText("填写此地址的 API Key")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    input("API Key", "new-fixture");
    report();
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("plain-ID"));
    expect(invoke).toHaveBeenCalledWith("test_channel_connection", {
      onPrimary: expect.anything(),
      baseUrl: yunyi.baseUrl, channelId: null, secret: "new-fixture",
    });
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const next = savedSettings(save);
    expect(next.channels[0]).toEqual(relay);
    expect(next.activeChannelId).toBe(relay.id);
    expect(next.channels[1]).toMatchObject({ vendor: "yunyi", name: "云驿", baseUrl: yunyi.baseUrl });
  });

  it("drops the preset identity and key when changing the suggested Yunyi address", () => {
    panel({ schemaVersion: 2, activeChannelId: null, channels: [] }, false, []);
    click("新增渠道");
    input("API Key", "fixture");
    input("Base URL", "https://gateway.doublell.online.example.test/v1");
    expect((screen.getByLabelText("渠道预设") as HTMLSelectElement).value).toBe("gateway");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("API Key") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("recognizes Yunyi by its address and keeps a custom name", () => {
    const channel = { ...openAiChannel, name: "我的网关", baseUrl: yunyi.baseUrl + "/" };
    panel({ ...providerSettings, channels: [channel] });
    expect(screen.getByText("我的网关")).toBeTruthy();
    click("新增渠道");
    expect((screen.getByLabelText("渠道预设") as HTMLSelectElement).value).toBe("gateway");
  });

  it("opens only the official site for existing gateways without selecting them or linking lookalikes", async () => {
    const relay: Channel = { ...yunyi, vendor: "gateway", baseUrl: yunyi.baseUrl + "/", conversation: openAiChannel.conversation };
    const save = panel({ ...providerSettings, channels: [openAiChannel, relay] }, false, [openAiChannel.id, relay.id]);
    vi.mocked(openUrl).mockRejectedValueOnce(new Error("无法打开浏览器"));
    fireEvent.click(screen.getByRole("link"));
    expect((await screen.findByRole("alert")).textContent).toContain("无法打开浏览器");
    expect(openUrl).toHaveBeenCalledWith("https://gateway.doublell.online/");
    expect(save).not.toHaveBeenCalled();
    click("编辑 云驿");
    input("Base URL", "https://gateway.doublell.online.example.test/v1");
    expect(screen.queryByRole("link")).toBeNull();
    click("取消");
    expect(save).not.toHaveBeenCalled();
  });

  it("shows the active station without numbering, disables unkeyed stations and never reads secrets", () => {
    panel();
    expect(screen.queryByText("激活")).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.queryByText(/#\d/)).toBeNull();
    expect((screen.getByLabelText("使用渠道 OpenAI 官方") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("使用渠道 DeepSeek 官方") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/未保存密钥/)).toBeTruthy();
    click("编辑 OpenAI 官方");
    expect((screen.getByLabelText("API Key") as HTMLInputElement).value).toBe("");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("activates a configured station without restarting the engine or looking up models", async () => {
    const onSave = panel(providerSettings, true, ["openai-1", "deepseek-2"]);
    fireEvent.click(screen.getByLabelText("使用渠道 DeepSeek 官方"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ...providerSettings, activeChannelId: "deepseek-2" }, false, undefined));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("fetches without asking for a protocol, persists only checked IDs and keeps choices across refresh", async () => {
    const onSave = panel();
    addChannel();
    expect(screen.queryByLabelText("接入方式")).toBeNull();
    report();
    click("获取模型");
    await screen.findByText("读取完成");
    expect(invoke).toHaveBeenCalledWith("test_channel_connection", {
      onPrimary: expect.anything(),
      baseUrl: "https://example.test/v1", channelId: null, secret: "test-only-key",
    });
    expect(screen.getByRole("button", { name: "大语言 3" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("image")).toBeNull();
    click("全部 4");
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(screen.getByLabelText("image").hasAttribute("disabled")).toBe(true);
    input("搜索或添加模型", "shared");
    click("全选匹配");
    expect((screen.getByLabelText("org/Shared") as HTMLInputElement).checked).toBe(true);
    report([directory[1], { ...directory[0], protocols: ["responses"] }]);
    click("刷新模型");
    await screen.findByText("读取完成");
    fireEvent.click(screen.getByLabelText("plain-ID"));
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const saved = savedSettings(onSave);
    expect(saved.activeChannelId).toBe("openai-1");
    expect(saved.channels[2].catalog).toEqual({ kind: "gateway", models: [
      { id: "org/Shared", protocol: "responses", source: "directory" },
      { id: "plain-ID", protocol: "chat", source: "connection" },
    ] });
    expect(saved.channels[2].conversation.modelId).toBe("org/Shared");
    expect(JSON.stringify(saved)).not.toContain("test-only-key");
    expect(onSave).toHaveBeenCalledWith(saved, true, { channelId: saved.channels[2].id, secret: "test-only-key" });
  });

  it("scopes search and batch changes to the current category while retaining the default and hidden selections", async () => {
    const save = panel();
    addChannel();
    report([...directory,
      { id: "custom", owner: "org", category: "other", protocols: [], toolOnly: false },
      { id: "emb", owner: "org", category: "other", protocols: [], toolOnly: true },
      { id: "clip", category: "video", protocols: [], toolOnly: true },
      { id: "speech", category: "audio", protocols: [], toolOnly: true },
    ]);
    click("获取模型");
    await screen.findByRole("button", { name: "全部 8" });
    input("搜索或添加模型", "ORG");
    click("全选匹配");
    click("其他 2");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    click("全选匹配");
    expect((screen.getByLabelText("custom") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("emb") as HTMLInputElement).disabled).toBe(true);
    click("取消匹配");
    click("已选 1");
    expect(screen.getByRole("button", { name: "org/Shared 默认模型" })).toBeTruthy();
    input("搜索或添加模型", "");
    click("视频 1");
    expect(screen.getByLabelText("clip").hasAttribute("disabled")).toBe(true);
    click("音频 1");
    expect(screen.getByLabelText("speech").hasAttribute("disabled")).toBe(true);
    click("大语言 3");
    input("搜索或添加模型", "IMAGE");
    expect(screen.queryByText(/手动添加/)).toBeNull();
    click("查看全部匹配 1");
    fireEvent.keyDown(screen.getByLabelText("搜索或添加模型"), { key: "Enter" });
    expect(screen.getByLabelText("image").hasAttribute("disabled")).toBe(true);
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const next = savedSettings(save).channels[2];
    expect(next.conversation.modelId).toBe("org/Shared");
    expect(next.catalog).toMatchObject({ models: [{ id: "org/Shared", protocol: "chat", protocols: ["chat", "responses"] }] });
    expect(JSON.stringify(next.catalog)).not.toContain("category");
  });

  it("reveals the exact ID in another category before toggling a case variant", async () => {
    panel();
    addChannel();
    report([
      { id: "Demo", category: "language", protocols: ["chat"], toolOnly: false },
      { id: "demo", category: "other", protocols: ["responses"], toolOnly: false },
    ]);
    click("获取模型");
    await screen.findByLabelText("Demo");
    input("搜索或添加模型", "demo");
    const enter = () => fireEvent.keyDown(screen.getByLabelText("搜索或添加模型"), { key: "Enter" });
    enter();
    expect((screen.getByLabelText("Demo") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("button", { name: "全部 2" }).getAttribute("aria-pressed")).toBe("true");
    enter();
    expect((screen.getByLabelText("demo") as HTMLInputElement).checked).toBe(true);
  });

  it("never toggles a longer ID when manually adding its prefix and prefers an exact match on Enter", async () => {
    panel();
    addChannel();
    report([
      { id: "gpt-4o-mini", category: "language", protocols: ["chat"], toolOnly: false },
      { id: "org/claude-sonnet-4", category: "language", protocols: ["claude"], toolOnly: false, owner: "Acme" },
    ]);
    click("获取模型");
    await screen.findByLabelText("gpt-4o-mini");
    const enter = () => fireEvent.keyDown(screen.getByLabelText("搜索或添加模型"), { key: "Enter" });
    input("搜索或添加模型", "gpt-4o");
    enter();
    expect((screen.getByLabelText("gpt-4o-mini") as HTMLInputElement).checked).toBe(false);
    click("手动添加 gpt-4o");
    input("搜索或添加模型", "gpt-4o");
    enter();
    expect(screen.getByRole("button", { name: "已选 0" })).toBeTruthy();
    input("搜索或添加模型", "Acme");
    expect(screen.getByRole("button", { name: "手动添加 Acme" })).toBeTruthy();
    input("搜索或添加模型", "claude-sonnet-4");
    click("手动添加 claude-sonnet-4");
    expect((screen.getByLabelText("claude-sonnet-4") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("org/claude-sonnet-4") as HTMLInputElement).checked).toBe(false);
  });

  it("opens media-only catalogs for browsing without selecting any model or losing the list on empty refresh", async () => {
    const save = panel();
    addChannel();
    report([directory[3]]);
    click("获取模型");
    await screen.findByRole("button", { name: "图片 1" });
    expect(screen.queryByRole("button", { name: /大语言/ })).toBeNull();
    expect(screen.getByRole("button", { name: "全部 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "全选" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "保存渠道" }).hasAttribute("disabled")).toBe(true);
    report([]);
    click("刷新模型");
    await screen.findByText("目录为空，保留上次结果。");
    expect(screen.getByLabelText("image").hasAttribute("disabled")).toBe(true);
    click("返回编辑");
    click("取消");
    expect(save).not.toHaveBeenCalled();
  });

  it("selects the advertised native protocols once per ID and keeps public entries distinct", async () => {
    const save = panel();
    addChannel();
    report([
      { id: "relay/GPT-x", protocols: ["chat", "responses", "claude"], toolOnly: false },
      { id: "Claude-x", protocols: ["chat", "claude"], toolOnly: false, publicOnly: true, owner: "Anthropic" },
      { id: "gemini-x", protocols: ["chat", "gemini"], toolOnly: false, publicOnly: true },
      { id: "deepseek-flash", protocols: ["chat","responses"], toolOnly: false },
      directory[3],
    ]);
    click("获取模型");
    await screen.findByRole("button", { name: "全部 5" });
    click("全选");
    expect(screen.queryByText("权限待确认")).toBeNull();
    input("搜索或添加模型", "Anthropic");
    click("取消匹配");
    expect(screen.getByRole("button", { name: "已选 3" })).toBeTruthy();
    click("全选匹配");
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(savedSettings(save).channels[2].catalog).toEqual({ kind: "gateway", models: [
      { id: "relay/GPT-x", protocol: "responses", protocols: ["responses", "chat", "claude"], source: "directory" },
      { id: "gemini-x", protocol: "gemini", protocols: ["gemini", "chat"], source: "directory", publicOnly: true },
      { id: "deepseek-flash", protocol: "responses", protocols: ["responses", "chat"], source: "directory" },
      { id: "Claude-x", protocol: "claude", protocols: ["claude", "chat"], source: "directory", publicOnly: true },
    ] });
  });

  it("returns to the same editor and reopens the cached list without saving or fetching", async () => {
    const save = panel();
    addChannel();
    input("名称", "我的渠道");
    report();
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("plain-ID"));
    fireEvent.click(screen.getByLabelText("Claude"));
    click("Claude 设为默认");
    expect(screen.queryByLabelText("API Key")).toBeNull();
    click("返回编辑");
    expect((screen.getByLabelText("名称") as HTMLInputElement).value).toBe("我的渠道");
    expect((screen.getByLabelText("API Key") as HTMLInputElement).value).toBe("test-only-key");
    expect(screen.queryByLabelText("org/Shared")).toBeNull();
    expect(screen.getByRole("button", { name: "Claude 默认模型" })).toBeTruthy();
    click("选择模型");
    expect(screen.getByLabelText("org/Shared")).toBeTruthy();
    expect(invoke).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    click("返回编辑");
    input("API Key", "changed");
    expect(screen.queryByRole("button", { name: "选择模型" })).toBeNull();
    click("取消");
    expect(save).not.toHaveBeenCalled();
  });

  it("ignores a late refresh after returning and keeps the cached directory for manual additions", async () => {
    const save = panel();
    addChannel();
    report();
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("plain-ID"));
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    click("刷新模型");
    click("返回编辑");
    await act(async () => finish({ status: 200, models: [directory[1]], modelCount: 1, message: "late" }));
    expect(screen.queryByText("late")).toBeNull();
    input("搜索或添加模型", "image");
    expect(screen.getByRole("button", { name: "非对话模型" }).hasAttribute("disabled")).toBe(true);
    input("搜索或添加模型", "org/Shared");
    click("手动添加 org/Shared");
    click("选择模型");
    expect(screen.getByRole("button", { name: "全部 4" })).toBeTruthy();
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(savedSettings(save).channels[2].catalog).toMatchObject({ models: [
      { id: "plain-ID" }, { id: "org/Shared", protocols: ["chat", "responses"] },
    ] });
  });

  it("commits only checked rows when saving straight from search results", async () => {
    const save = panel();
    addChannel();
    report();
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("plain-ID"));
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const next = savedSettings(save).channels[2];
    expect(next.catalog).toEqual({ kind: "gateway", models: [{ id: "plain-ID", source: "connection", protocol: "chat" }] });
    expect(next.conversation.modelId).toBe("plain-ID");
  });

  it("only corrects the chosen saved model and never drops missing routes", async () => {
    const models = Array.from({ length: 11 }, (_, index) => ({ id: "relay-" + index, protocol: "claude" as const }));
    const channel = { ...openAiChannel, baseUrl: "https://relay.test/v1", catalog: { kind: "gateway" as const, models },
      conversation: { ...openAiChannel.conversation, modelId: "relay-0" } };
    const onSave = panel({ ...providerSettings, channels: [channel] });
    click("编辑 relay.test");
    report([{ id: "relay-8", protocols: ["claude", "responses"], toolOnly: false }]);
    click("获取模型");
    await screen.findByText("读取完成");
    click("已选 11");
    expect(Array.from((screen.getByLabelText("relay-8 接入方式") as HTMLSelectElement).options, o => o.value)).toEqual(["responses", "claude"]);
    input("relay-8 接入方式", "responses");
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const expected = models.map((model, i) => i === 8 ? { ...model, protocol: "responses", protocols: ["responses", "claude"], source: "manual" } : model);
    expect(savedSettings(onSave).channels[0].catalog).toEqual({ kind: "gateway", models: expected });
  });

  it("keeps a withdrawn choice visible but offers only declared replacements after saving and reopening", async () => {
    const id = "Claude-x";
    const saved: Channel = { ...openAiChannel, baseUrl: "https://relay.test/v1",
      conversation: { ...openAiChannel.conversation, modelId: id },
      catalog: { kind: "gateway", models: [
        { id, protocol: "chat", protocols: ["claude", "chat"], source: "manual", effort: "high" },
      ] } };
    const onSave = panel({ ...providerSettings, channels: [saved] });
    click("编辑 relay.test");
    report([{ id, protocols: ["claude"], toolOnly: false }]);
    click("获取模型");
    await screen.findByText("读取完成");
    click("已选 1");
    function checkOptions() {
      const select = screen.getByLabelText("Claude-x 接入方式") as HTMLSelectElement;
      expect(select.value).toBe("chat");
      expect(Array.from(select.options).filter(o => !o.disabled).map(o => o.value)).toEqual(["claude"]);
    }
    checkOptions();
    click("返回编辑");
    checkOptions();
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const next = savedSettings(onSave);
    cleanup();
    const replace = panel(next);
    click("编辑 relay.test");
    checkOptions();
    input("Claude-x 接入方式", "claude");
    expect(screen.queryByLabelText("Claude-x 接入方式")).toBeNull();
    expect(screen.getByText("Claude Messages")).toBeTruthy();
    click("保存渠道");
    await waitFor(() => expect(replace).toHaveBeenCalledOnce());
    expect(savedSettings(replace).channels[0].catalog).toEqual({
      kind: "gateway", models: [{ id, protocol: "claude", protocols: ["claude"], source: "manual" }],
    });
  });

  it.each([openAiChannel, yunyi])("selects the first connected channel over an unused $vendor preset without a directory call", async preset => {
    const onSave = panel({ schemaVersion: 2, activeChannelId: preset.id, channels: [preset] }, false, ["removed-channel"]);
    addChannel();
    input("Base URL", "https://example.test/v1beta");
    input("API Key", "test-only-key");
    for (const id of ["models/Flash", "Pro"]) {
      input("搜索或添加模型", id);
      fireEvent.keyDown(screen.getByLabelText("搜索或添加模型"), { key: "Enter" });
    }
    click("Pro 设为默认");
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const saved = savedSettings(onSave);
    expect(saved.activeChannelId).toBe(saved.channels[1].id);
    expect(saved.channels[1].conversation.modelId).toBe("Pro");
    expect(saved.channels[1].catalog).toMatchObject({ models: [
      { id: "models/Flash", protocol: "gemini", source: "connection", googleAuth: true },
      { id: "Pro", protocol: "gemini", source: "connection", googleAuth: true },
    ] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("keeps an explicit default and uses Gemini credentials for new routes advertised by another directory", async () => {
    const save = panel(providerSettings, false, []);
    addChannel();
    report([{ id: "models/Flash", protocols: ["gemini"], toolOnly: false }]);
    click("获取模型");
    fireEvent.click(await screen.findByLabelText("models/Flash"));
    click("保存渠道");
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const saved = savedSettings(save);
    expect(saved.activeChannelId).toBe("openai-1");
    expect(saved.channels[2].catalog).toMatchObject({ models: [
      { id: "models/Flash", protocol: "gemini", source: "directory", googleAuth: true },
    ] });
  });

  it("drops late results after changing the credential and the editor", async () => {
    panel();
    addChannel();
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    click("获取模型");
    input("API Key", "new-fixture");
    await act(async () => finish({ status: 200, models: directory, modelCount: directory.length, message: "late" }));
    expect(screen.queryByText("late")).toBeNull();
    expect(screen.queryByText("plain-ID")).toBeNull();
    click("取消");
    click("编辑 OpenAI 官方");
    expect((screen.getByLabelText("API Key") as HTMLInputElement).value).toBe("");
  });

  it("rotates identity for changed endpoints and requires a new key", async () => {
    const onSave = panel();
    click("编辑 OpenAI 官方");
    input("Base URL", "https://api.openai.com/other/v1");
    expect(screen.getByRole("button", { name: "获取模型" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "保存渠道" }).hasAttribute("disabled")).toBe(true);
    input("API Key", "other");
    input("搜索或添加模型", "new-id");
    fireEvent.click(screen.getByRole("button", { name: /手动添加 new-id/ }));
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const saved = savedSettings(onSave);
    expect(saved.activeChannelId).toBe(saved.channels[0].id);
    expect(saved.channels[0].id).not.toBe("openai-1");
    expect(saved.channels[0].conversation.modelId).toBe("new-id");
  });

  it("retains the saved subset when the server fails or returns only tools", async () => {
    const onSave = panel();
    click("编辑 OpenAI 官方");
    vi.mocked(invoke).mockRejectedValueOnce(new Error("连接超时"));
    click("获取模型");
    await screen.findByText("连接超时");
    report([directory[3]]);
    click("获取模型");
    expect((await screen.findByLabelText("image")).hasAttribute("disabled")).toBe(true);
    click("已选 1");
    expect(screen.getByLabelText("gpt-test")).toBeTruthy();
    click("保存渠道");
    await waitFor(() => expect(savedSettings(onSave).channels[0]).toEqual(openAiChannel));
  });

  it("confirms removal and prevents deleting any configured route during work", () => {
    const onSave = panel(providerSettings, true);
    click("删除 DeepSeek 官方");
    expect(onSave).not.toHaveBeenCalled();
    click("确认删除");
    expect(screen.getByRole("alert").textContent).toContain("任务正在执行");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("removes the selected destination and its key together", async () => {
    const onSave = panel();
    click("删除 DeepSeek 官方");
    click("确认删除");
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ ...providerSettings, channels: [openAiChannel] }, true,
      { channelId: "deepseek-2", secret: null }));
  });

  it("permits renaming while busy but refuses a restart for key changes", async () => {
    const onSave = panel(providerSettings, true);
    click("编辑 OpenAI 官方");
    input("API Key", "replacement");
    click("保存渠道");
    await screen.findByText(/有任务正在执行/);
    input("API Key", "");
    input("名称", "Renamed");
    click("保存渠道");
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0][1]).toBe(false);
  });

  it("keeps validation feedback local to a draft", () => {
    const onSave = panel();
    addChannel();
    click("保存渠道");
    expect(screen.getByRole("alert").textContent).toContain("请先添加模型");
    click("取消");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });
});
