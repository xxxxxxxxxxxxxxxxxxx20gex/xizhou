// @vitest-environment happy-dom

import { Channel as IpcChannel, invoke } from "@tauri-apps/api/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChannel } from "./channels";
import { ProviderChannelsPanel } from "./ProviderChannelsPanel";
import type { DiscoveredModel } from "./types";

vi.mock("@tauri-apps/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  invoke: vi.fn(),
}));

const first: DiscoveredModel = { id: "first", category: "language", protocols: ["responses", "chat"], toolOnly: false };
const second: DiscoveredModel = { id: "second", category: "language", protocols: ["chat"], toolOnly: false };
const report = (models = [first]) => ({ status: 200, modelCount: models.length, models, message: "已读取模型目录" });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const field = () => screen.getByLabelText("API Key");
const type = (value: string) => fireEvent.change(field(), { target: { value } });

function edit() {
  const channel = createChannel("yunyi", []);
  const save = vi.fn(async () => undefined);
  render(<ProviderChannelsPanel settings={{ schemaVersion: 2, channels: [channel], activeChannelId: channel.id }}
    keyedChannels={[channel.id]} onSave={save} />);
  click("编辑 云驿");
  field().focus();
  return save;
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: { transformCallback: () => 1 } });
  vi.mocked(invoke).mockReset().mockResolvedValue(report());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

describe("channel directory discovery", () => {
  it("waits for the last nonempty edit and does not repeat on back, reopen, or an unchanged saved key", async () => {
    const save = edit();
    await advance(1200);
    type("first-part");
    await advance(400);
    type(" final-fixture ");
    await advance(400);
    expect(invoke).not.toHaveBeenCalled();
    await advance(350);
    expect(invoke).toHaveBeenCalledWith("test_channel_connection", expect.objectContaining({
      baseUrl: "https://gateway.doublell.online/v1", secret: "final-fixture",
    }));
    expect(screen.getByLabelText("first")).toBeTruthy();
    click("返回编辑");
    await advance(1200);
    click("选择模型");
    click("返回编辑");
    click("取消");
    click("编辑 云驿");
    await advance(1200);
    expect(invoke).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["paste", "enter", "click"])("loads once via %s without a second trailing request", async mode => {
    edit();
    fireEvent.input(field(), { target: { value: "fixture" }, inputType: mode === "paste" ? "insertFromPaste" : "insertText" });
    if (mode === "enter") fireEvent.keyDown(field(), { key: "Enter" });
    if (mode === "click") click("获取模型");
    await advance(180);
    expect(screen.getByLabelText("first")).toBeTruthy();
    await advance(1200);
    expect(invoke).toHaveBeenCalledOnce();
  });

  it.each(["erase", "cancel", "change host", "close"])("cancels pending requests on %s", async mode => {
    edit();
    type("fixture");
    if (mode === "erase") type("   ");
    if (mode === "cancel") click("取消");
    if (mode === "change host") fireEvent.change(screen.getByLabelText("Base URL"), { target: { value: "https://other.test" } });
    if (mode === "close") cleanup();
    await advance(1200);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("drops queued automatic work when the window is hidden", async () => {
    edit();
    type("fixture");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event("visibilitychange"));
      await advance(900);
      expect(invoke).not.toHaveBeenCalled();
    } finally {
      hidden.mockRestore();
    }
  });

  it.each(["back", "close", "save"])("cancels the pending supplement on %s", async mode => {
    let finish!: (value: ReturnType<typeof report>) => void;
    vi.mocked(invoke).mockImplementationOnce((_, args) => {
      (args as { onPrimary: IpcChannel<DiscoveredModel[]> }).onPrimary.onmessage([first]);
      return new Promise(resolve => { finish = resolve; });
    });
    edit();
    type("fixture");
    await advance(900);
    if (mode === "back") click("返回编辑");
    if (mode === "close") cleanup();
    if (mode === "save") {
      fireEvent.click(screen.getByLabelText("first"));
      click("保存渠道");
    }
    await act(async () => finish(report([first, second])));
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenLastCalledWith("cancel_channel_probe", { id: 1 });
    expect(screen.queryByLabelText("second")).toBeNull();
  });

  it("shows a failed automatic request once and allows explicit retry", async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error("连接超时"));
    edit();
    type("fixture");
    await advance(2000);
    expect(screen.getByText("连接超时")).toBeTruthy();
    expect(invoke).toHaveBeenCalledOnce();
    click("获取模型");
    await advance(0);
    expect(screen.getByLabelText("first")).toBeTruthy();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("keeps the editor in place if the user has started typing elsewhere", async () => {
    edit();
    type("fixture");
    const name = screen.getByLabelText("名称");
    name.focus();
    fireEvent.change(name, { target: { value: "new name" } });
    await advance(900);
    expect(document.activeElement).toBe(name);
    click("选择模型");
    expect(screen.getByLabelText("first")).toBeTruthy();
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("discards both stages after key replacement, including a delayed preview after completion", async () => {
    let late!: IpcChannel<DiscoveredModel[]>;
    let finish!: (value: ReturnType<typeof report>) => void;
    vi.mocked(invoke).mockImplementationOnce((_, args) => {
      late = (args as { onPrimary: IpcChannel<DiscoveredModel[]> }).onPrimary;
      return new Promise(resolve => { finish = resolve; });
    });
    edit();
    type("old-fixture");
    await advance(900);
    type("new-fixture");
    await act(async () => late.onmessage([second]));
    expect(screen.queryByLabelText("second")).toBeNull();
    await advance(900);
    await act(async () => finish(report([second])));
    expect(invoke).toHaveBeenNthCalledWith(2, "cancel_channel_probe", { id: late.id });
    const current = vi.mocked(invoke).mock.calls[2][1] as { onPrimary: IpcChannel<DiscoveredModel[]> };
    await act(async () => current.onPrimary.onmessage([second]));
    expect(screen.getByLabelText("first")).toBeTruthy();
    expect(screen.queryByLabelText("second")).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it("shows all models when public metadata reclassifies the last item of the current category", async () => {
    vi.mocked(invoke).mockImplementationOnce(async (_, args) => {
      (args as { onPrimary: IpcChannel<DiscoveredModel[]> }).onPrimary.onmessage([first]);
      await new Promise(resolve => window.setTimeout(resolve, 500));
      return report([{ ...first, category: "image" }]);
    });
    edit();
    type("fixture");
    await advance(900);
    expect(screen.getByRole("button", { name: "大语言 1" }).getAttribute("aria-pressed")).toBe("true");
    await advance(500);
    expect(screen.getByRole("button", { name: "全部 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("first")).toBeTruthy();
  });

  it("accepts selection before public data, retaining the query, protocol and selection across enrichment", async () => {
    let finish!: (value: ReturnType<typeof report>) => void;
    const pending = new Promise<ReturnType<typeof report>>(resolve => { finish = resolve; });
    vi.mocked(invoke).mockImplementationOnce(async (_, args) => {
      (args as { onPrimary: IpcChannel<DiscoveredModel[]> }).onPrimary.onmessage([first]);
      return pending;
    });
    const save = edit();
    type("fixture");
    await advance(900);
    fireEvent.click(screen.getByLabelText("first"));
    click("已选 1");
    fireEvent.change(screen.getByLabelText("first 接入方式"), { target: { value: "chat" } });
    fireEvent.change(screen.getByLabelText("搜索或添加模型"), { target: { value: "fir" } });
    expect((screen.getByRole("button", { name: "保存渠道" }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => finish(report([first, second])));
    expect((screen.getByLabelText("搜索或添加模型") as HTMLInputElement).value).toBe("fir");
    expect((screen.getByLabelText("first 接入方式") as HTMLSelectElement).value).toBe("chat");
    expect(screen.getByRole("button", { name: "全部 2" })).toBeTruthy();
    click("保存渠道");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      channels: [expect.objectContaining({ catalog: { kind: "gateway", models: [expect.objectContaining({ id: "first", protocol: "chat" })] } })],
    }), true, expect.anything());
  });
});
