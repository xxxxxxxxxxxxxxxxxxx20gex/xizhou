// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppServerClient } from "./appServerClient";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { writeRule } from "../extensions/pluginPolicy";
import { ThreadRevertHistoryError, useThreadRevert } from "./useThreadRevert";

afterEach(() => { cleanup(); localStorage.clear(); });
const thread = { id: "t", turns: [] } as unknown as Thread;
function setup() {
  const client = {
    extensions: new AppServerClient().extensions,
    serverInfo: { codexHome: "C:/demo" },
    listThreadTurns: vi.fn(async () => ({ data: [{ id: "last", status: "completed", items: [{ type: "userMessage" }] }] })),
    revertThread: vi.fn(async () => ({ thread, turnsBackwardsCursor: "retained" })),
    hydrateThreadHistory: vi.fn(async () => ({ thread })),
    readThreadWithHistory: vi.fn(async () => ({ thread })),
  };
  const props = {
    threadIdRef: { current: "t" as string | null }, threadOperationRef: { current: null as symbol | null },
    ensureActiveThread: async () => ({ client: client as unknown as AppServerClient, threadId: "t" }),
    ensureConnected: async () => client as unknown as AppServerClient,
    isThreadRunning: () => false, dispatch: vi.fn(), setSubmitting: vi.fn(), setError: vi.fn(), refreshHistory: vi.fn(async () => {}),
  };
  return { client, props, ...renderHook(() => useThreadRevert(props)) };
}

it("keeps the original turn if its replacement refers to a removed plugin", async () => {
  const { result, client, props } = setup();
  const plugin = { type: "mention" as const, name: "gone", path: "plugin://gone@xizhou-local" };
  await act(async () => {
    await expect(result.current.revertLastMessage("t", "last", [plugin])).rejects.toThrow("个人插件不可用");
  });
  expect(client.revertThread).not.toHaveBeenCalled();
  expect(props.dispatch).not.toHaveBeenCalled();
  expect(props.threadOperationRef.current).toBeNull();
});

it("checks the replacement against current rules and lets a new turn select a previously excluded package", async () => {
  const { result, client } = setup();
  const home = client.serverInfo.codexHome;
  const plugin = { type: "mention" as const, name: "docs", path: "plugin://docs@xizhou-local" };
  client.extensions.setPackages({ Ok: [{ name: "docs", version: "1", source: "local", digest: "d",
    skills: [], resources: 0, mcpServers: ["proof"] }] });
  client.extensions.track({ thread, cwd: "C:/work", disabledPluginIds: ["docs@xizhou-local"] });
  writeRule(home, "docs", "global", "off");
  await act(async () => {
    await expect(result.current.revertLastMessage("t", "last", [plugin])).rejects.toThrow("已禁用");
  });
  expect(client.revertThread).not.toHaveBeenCalled();
  writeRule(home, "docs", "global", "auto");
  await act(async () => { await result.current.revertLastMessage("t", "last", [plugin]); });
  expect(client.revertThread).toHaveBeenCalledOnce();
});

it("uses the revert cursor once and consumes the local notification without another read", async () => {
  const { client, result } = setup();
  await act(async () => { await result.current.revertLastMessage("t", "last", []); });
  act(() => result.current.onThreadReverted({ threadId: "t" }));
  expect(client.hydrateThreadHistory).toHaveBeenCalledWith(thread, "retained");
  expect(client.readThreadWithHistory).not.toHaveBeenCalled();
});

it.each([false, true])("rejects late hydration after reset on the same thread (new operation=%s)", async busy => {
  const { client, props, result } = setup();
  let finish!: (value: { thread: Thread }) => void;
  client.hydrateThreadHistory.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.revertLastMessage("t", "last", []); });
  await waitFor(() => expect(finish).toBeDefined());
  act(() => result.current.reset());
  const next = Symbol();
  if (busy) props.threadOperationRef.current = next;
  props.dispatch.mockClear(); props.setSubmitting.mockClear();
  await act(async () => { finish({ thread }); await expect(pending).rejects.toThrow("会话状态已变化"); });
  expect(props.dispatch).not.toHaveBeenCalled();
  expect(props.setSubmitting).not.toHaveBeenCalled();
  expect(props.threadOperationRef.current).toBe(busy ? next : null);
});

it("releases submission when a new turn invalidates the history read", async () => {
  const { client, props, result } = setup();
  let finish!: () => void;
  client.hydrateThreadHistory.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ thread }); }));
  let pending!: Promise<void>;
  await act(async () => { pending = result.current.revertLastMessage("t", "last", []); });
  act(() => result.current.invalidate());
  await act(async () => { finish(); await expect(pending).rejects.toThrow("会话状态已变化"); });
  expect(props.setSubmitting).toHaveBeenLastCalledWith(false);
  expect(props.threadOperationRef.current).toBeNull();
});

it("discards notification hydration after a newer turn invalidates it", async () => {
  const { client, props, result } = setup();
  let finish!: (value: { thread: Thread }) => void;
  client.readThreadWithHistory.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  act(() => result.current.onThreadReverted({ threadId: "t" }));
  await waitFor(() => expect(finish).toBeDefined());
  act(() => result.current.invalidate());
  await act(async () => { finish({ thread }); });
  expect(props.dispatch).not.toHaveBeenCalled();
});

it("distinguishes committed revert from hydration failure so a retry cannot delete another turn", async () => {
  const { client, props, result } = setup();
  client.hydrateThreadHistory.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await expect(result.current.revertLastMessage("t", "last", [])).rejects.toBeInstanceOf(ThreadRevertHistoryError); });
  expect(props.dispatch).toHaveBeenCalledWith({ type: "loadThread", thread });
  expect(props.threadOperationRef.current).toBeNull();
});
