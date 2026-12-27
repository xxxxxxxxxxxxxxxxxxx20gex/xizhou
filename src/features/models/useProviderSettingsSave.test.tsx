// @vitest-environment happy-dom
import { useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { confirm } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { createChannel, defaultConversation } from "./channels";
import type { ProviderSettings } from "./types";
import { useProviderSettingsSave } from "./useProviderSettingsSave";

vi.mock("@tauri-apps/plugin-dialog", () => ({ confirm: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); });

function setup(ready = true) {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  const channels = [createChannel("openai", []), createChannel("deepseek", [])];
  channels[1].conversation.modelId = "custom-id";
  const initial: ProviderSettings = { schemaVersion: 2, channels, activeChannelId: channels[0].id };
  const next = { ...initial, routed: true, channels: [channels[1]], activeChannelId: channels[1].id };
  const release = vi.fn();
  const session = {
    sideChat: { hasContent: vi.fn(() => false) }, conversation: channels[0].conversation,
    acquireRuntimeChange: vi.fn(() => release), restart: vi.fn(async () => true),
  };

  const hook = renderHook(() => {
    const [settings, setSettings] = useState(initial);
    return { settings, ...useProviderSettingsSave(settings, setSettings, session, ready) };
  });
  return { ...hook, session, initial, next, release };
}

it("keeps the chosen native ID alongside the saved default when adding a second channel", async () => {
  const original = createChannel("openai", []);
  original.conversation.modelId = "old-default";
  const initial = { schemaVersion: 2, channels: [original], activeChannelId: original.id };
  const choice = { ...defaultConversation(), modelId: "team/Chosen", route: {
    originalId: "team/Chosen", channelId: original.id, provider: "xz-" + original.id, protocol: "responses" as const,
  } };
  const session = {
    sideChat: { hasContent: vi.fn(() => false) }, conversation: choice,
    acquireRuntimeChange: () => () => {}, restart: async () => true,
  };
  const setSettings = vi.fn();
  const { result } = renderHook(() => useProviderSettingsSave(initial, setSettings, session, true));
  const second = createChannel("gateway", initial.channels);
  second.conversation.modelId = "other";
  await act(() => result.current.save({ ...initial, channels: [original, second] }));
  expect(setSettings.mock.lastCall?.[0]).toMatchObject({
    routed: true, activeChannelId: original.id,
    channels: [{ conversation: { modelId: "old-default" }, catalog: { kind: "gateway", models: [
      { id: "old-default", protocol: "responses" }, { id: "team/Chosen", protocol: "responses" },
    ] } }, second],
  });
  expect(original.catalog.kind).toBe("vendorDefault");
});

it("changes default and order without touching the runtime, but refreshes every changed route", async () => {
  const { result, initial, session } = setup();
  const next = { ...initial, activeChannelId: initial.channels[1].id, channels: [...initial.channels].reverse() };
  await act(() => result.current.save(next));
  expect(session.restart).not.toHaveBeenCalled();
  const catalog = { kind: "gateway" as const, models: [{ id: "other", protocol: "chat" as const }] };
  const changed = { ...next, channels: [next.channels[0], { ...next.channels[1], catalog }] };
  await act(() => result.current.save(changed));
  expect(session.restart).toHaveBeenCalledTimes(1);
});

it("allows cancelling a restart without persisting, dropping chats or blocking the next save", async () => {
  const { result, initial, next, session, release } = setup();
  session.sideChat.hasContent.mockReturnValue(true);
  vi.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await act(async () => { expect(await result.current.save(next)).toBe(false); });
  expect(invoke).not.toHaveBeenCalled();
  expect(session.restart).not.toHaveBeenCalled();
  expect(result.current.settings).toBe(initial);
  expect(result.current.persisted.current).toBeNull();
  expect(result.current.syncFailure).toBeNull();
  expect(release).toHaveBeenCalledOnce();
  await act(async () => { expect(await result.current.save(initial)).toBe(true); });
  expect(confirm).toHaveBeenCalledOnce();
  await act(async () => { expect(await result.current.save(next)).toBe(true); });
  expect(session.restart).toHaveBeenCalledOnce();
  expect(result.current.settings).toEqual(next);
  expect(confirm).toHaveBeenCalledTimes(2);
});

it("commits the destination before restart and blocks overlapping writes", async () => {
  const { result, next, session, release } = setup();
  let finish!: () => void;
  session.restart.mockImplementationOnce(async () => {
    expect(result.current.settings.activeChannelId).toBe(next.activeChannelId);
    return new Promise<boolean>(resolve => { finish = () => resolve(true); });
  });
  let save!: Promise<boolean>;
  await act(async () => { save = result.current.save(next); await Promise.resolve(); });
  expect(release).not.toHaveBeenCalled();
  await expect(result.current.save(next)).rejects.toThrow("正在保存");
  await act(async () => { finish(); await save; });
  expect(release).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});

it("keeps committed settings and retries failed restarts even without another edit", async () => {
  const { result, next, session, release } = setup();
  session.restart.mockResolvedValueOnce(false);
  await act(async () => { await expect(result.current.save(next)).rejects.toThrow("配置已保存"); });
  expect(result.current.settings).toEqual(next);
  expect(result.current.syncFailure?.message).toContain("执行核心重启失败");
  expect(result.current.syncFailure?.settings).toEqual(next);
  expect(release).toHaveBeenCalledOnce();
  await act(() => result.current.save(next));
  expect(session.restart).toHaveBeenCalledTimes(2);
  expect(result.current.syncFailure).toBeNull();
});

it("does not commit if background tasks prevent acquiring the switch", async () => {
  const { result, next, session } = setup();
  session.acquireRuntimeChange.mockImplementationOnce(() => { throw new Error("后台任务运行中"); });
  await expect(result.current.save(next)).rejects.toThrow("后台任务");
  expect(invoke).not.toHaveBeenCalled();
  expect(session.restart).not.toHaveBeenCalled();
});

it("forwards credentials with config and preserves state on failed persistence", async () => {
  const { result, initial, next, release } = setup();
  vi.mocked(invoke).mockRejectedValueOnce(new Error("config failed"));
  const secretChange = { channelId: next.activeChannelId, secret: "test-only-key" };
  await act(async () => { await expect(result.current.save(next, true, secretChange)).rejects.toThrow("config failed"); });
  expect(result.current.settings).toEqual(initial);
  expect(invoke).toHaveBeenCalledWith("save_model_settings", { settings: next, expected: initial, secretChange });
  expect(release).toHaveBeenCalledOnce();
});

it("restarts for other configured channel credentials and refuses unloaded configuration", async () => {
  const { result, initial, next, session } = setup();
  await act(() => result.current.save(initial, false, { channelId: next.activeChannelId, secret: "test-only-key" }));
  expect(session.restart).toHaveBeenCalledOnce();
  const unloaded = setup(false);
  await expect(unloaded.result.current.save(unloaded.next)).rejects.toThrow("尚未成功读取");
});
