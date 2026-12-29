// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppServerClient } from "./appServerClient";
import { useSideChat } from "./useSideChat";
import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";
import { createModelDirectory } from "../models/modelDirectory";
import type { Channel, ProviderSettings } from "../models/types";
import { fakeThread, fakeTurn, settings, sidePermissions, getPermissions } from "./sideChatTestFixtures";
import { subscribeToSessionEvents } from "./sessionSubscriptions";
import { initialAgentSessionState } from "./sessionState";
import { useAgentSession } from "./useAgentSession";
import { useConversationModel } from "./useConversationModel";

vi.mock("./sessionSubscriptions", () => ({ subscribeToSessionEvents: vi.fn(() => () => {}) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const channels = ["one", "two"].map((id): Channel => ({
  id, vendor: "gateway", name: id, baseUrl: "https://" + id + ".example/v1",
  catalog: { kind: "gateway", models: [{id: settings.modelId, protocol: "responses"}] }, conversation: settings,
}));
const providers: ProviderSettings = { schemaVersion: 2, routed: true, activeChannelId: "one", channels };
const initial = createModelDirectory(providers);
const first = initial.defaultModel;
const other = createModelDirectory({ ...providers, activeChannelId: "two" });
const second = other.defaultModel;

const mixed = createModelDirectory({ ...providers, channels: [...channels, {
  ...channels[0], id: "three", name: "three",
  catalog: { kind: "gateway", models: [{ id: "custom", protocol: "claude" }] },
}] });
const claude = mixed.resolve("xz-three/custom")!;

it("sends an explicit draft effort without changing the channel default", async () => {
  const { result, send } = setup();
  act(() => result.current.selectModel({ ...first, reasoningEffort: "xhigh" }, true));
  await act(async () => { expect(await result.current.send("first")).toBe(true); });
  expect(send.mock.lastCall?.[0].effort).toBe("xhigh");
  expect(initial.defaultModel.reasoningEffort).toBe(settings.reasoningEffort);
});

it("clears a previous native effort once and preserves plan mode and explicit none", async () => {
  const { result, send, finish } = setup();
  for (const effort of ["high", null, "none"] as const) {
    act(() => result.current.selectModel({ ...first, reasoningEffort: effort }, true));
    await act(async () => { expect(await result.current.send("adjust")).toBe(true); });
    expect(send.mock.lastCall?.[0].effort).toBe(effort);
    expect(send.mock.lastCall?.[1]).toEqual(effort === null ? {
      mode: "default", settings: { model: settings.modelId, reasoning_effort: null, developer_instructions: null },
    } : undefined);
    finish();
    if (effort === null) {
      await act(async () => { await result.current.send("unchanged"); });
      expect(send.mock.lastCall?.[1]).toBeUndefined();
      finish();
    }
  }
  act(() => result.current.selectModel({ ...first, reasoningEffort: null }, true));
  await act(async () => { await result.current.send("plan", [], [], "plan"); });
  expect(send.mock.lastCall?.[1]).toMatchObject({ mode: "plan", settings: { reasoning_effort: null } });
});

it("applies a pending native reset before thread operations", async () => {
  const { result, finish, update } = setup();
  await act(async () => { await result.current.send("first"); });
  finish();
  act(() => result.current.selectModel({ ...first, reasoningEffort: null }, true));
  await act(async () => { await result.current.ensureModelThread(); });
  expect(update).toHaveBeenCalledWith(expect.objectContaining({
    model: settings.modelId, effort: null,
    collaborationMode: { mode: "default", settings: { model: settings.modelId, reasoning_effort: null, developer_instructions: null } },
  }));
  expect(result.current.modelPending).toBe(false);
});

function setup() {
  const view = renderHook(directory => useAgentSession(directory.defaultModel, "workspace", "user", "C:/work", undefined, true, undefined, directory),
    { initialProps: initial });
  const [client, events] = vi.mocked(subscribeToSessionEvents).mock.lastCall!;
  const thread = { ...fakeThread(), ephemeral: false, threadSource: null, id: "new", model: settings.modelId };
  vi.spyOn(client, "connectionStatus", "get").mockReturnValue("ready");
  vi.spyOn(client, "readWindowsSandboxReadiness").mockResolvedValue({ status: "ready" });
  vi.spyOn(client, "listThreads").mockResolvedValue({ data: [thread], nextCursor: null, backwardsCursor: null, readStates: null });
  const start = vi.spyOn(client, "startThread").mockImplementation(async params => ({
    thread: Object.assign(params.ephemeral ? fakeThread() : thread, { model: params.model ?? null, modelProvider: params.modelProvider! }),
    model: params.model, modelProvider: params.modelProvider,
    ...sidePermissions,
  } as ThreadStartResponse));
  const send = vi.spyOn(client, "startTurn").mockResolvedValue({ turn: fakeTurn("inProgress") });
  const update = vi.spyOn(client, "updateThreadSettings").mockResolvedValue({});
  const finish = () => act(() => events.onTurnCompleted({ threadId: thread.id, turn: fakeTurn("completed") }));
  return { ...view, client, events, thread, start, send, finish, update };
}

it("binds the original provider, even after activation changes and same-name picks", async () => {
  const { result, send, start, finish, update, rerender } = setup();
  rerender(other);
  act(() => result.current.selectModel(second));
  await act(async () => { expect(await result.current.send("first")).toBe(true); });
  expect(start).toHaveBeenCalledWith(expect.objectContaining({ model: settings.modelId, modelProvider: "xz-two" }));
  expect(send.mock.lastCall?.[0].model).toBe(settings.modelId);
  rerender(initial);
  act(() => result.current.selectModel(first));
  expect(update).not.toHaveBeenCalled();
  expect(result.current.thread?.modelProvider).toBe("xz-two");
  expect(result.current.running).toBe(true);
  finish();
  expect(result.current.modelPending).toBe(false);
  act(() => result.current.selectModel(null));
  expect(result.current.conversation.modelId).toBe(second.modelId);
  act(() => result.current.selectModel(first));
  await act(async () => { expect(await result.current.send("second")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(settings.modelId);
  expect(result.current.thread?.modelProvider).toBe("xz-two");
  expect(result.current.modelPending).toBe(false);
  expect(start).toHaveBeenCalledOnce();
});

it("only changes protocol in a manually opened new conversation", async () => {
  const { result, rerender, send, start, finish } = setup();
  rerender(mixed);
  expect(result.current.modelProtocol).toBeUndefined();
  await act(async () => { await result.current.send("first"); });
  finish();
  expect(result.current.modelProtocol).toBe("responses");
  act(() => result.current.selectModel(claude));
  expect(result.current.conversation.modelId).toBe(first.modelId);
  expect(result.current.modelPending).toBe(false);
  expect(start).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledOnce();
  act(() => result.current.startNewTask());
  const active = createModelDirectory({ ...providers, channels: [
    { ...channels[0], catalog: { kind: "gateway", models: [
      { id: settings.modelId, protocol: "responses" }, { id: "custom", protocol: "claude" },
    ] } }, channels[1],
  ] });
  rerender(active);
  expect(result.current.modelProtocol).toBeUndefined();
  act(() => result.current.selectModel(active.choices()[1].defaults));
  await act(async () => { await result.current.send("independent"); });
  expect(start).toHaveBeenCalledTimes(2);
  expect(start.mock.lastCall?.[0].modelProvider).toBe("xizhou_compat");
  expect(send.mock.lastCall?.[0].model).toBe("xz-one.claude/custom");
  expect(send.mock.lastCall?.[1]).toBeUndefined();
  expect(result.current.modelProtocol).toBe("claude");
});

it("keeps an independent side chat on its first protocol when the draft main model differs", async () => {
  const { result, rerender, start, send } = setup();
  rerender(mixed);
  await act(async () => { await result.current.sideChat.openChat(); });
  expect(result.current.sideChat.protocol).toBeUndefined();
  act(() => result.current.sideChat.setModelOverride(claude));
  await act(async () => { await result.current.sideChat.send("separate"); });
  expect(start.mock.lastCall?.[0].modelProvider).toBe("xizhou_compat");
  expect(send.mock.lastCall?.[0].model).toBe("xz-three.claude/custom");
  expect(result.current.sideChat.protocol).toBe("claude");
  expect(result.current.sideChat.canFollowMain).toBe(false);
  act(() => result.current.sideChat.setModelOverride(null));
  expect(result.current.sideChat.modelSettings.modelId).toBe(claude.modelId);
});

it("forks native side chats on the parent provider when the active channel changed", async () => {
  const forkThread = vi.fn(async () => ({ thread: { ...fakeThread(), modelProvider: "xz-two" }, ...sidePermissions }));
  const client = { forkThread } as unknown as AppServerClient;
  const { result } = renderHook(() => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: async () => client,
    mainThread: { ...fakeThread(), id: "parent", modelProvider: "xz-two", model: settings.modelId },
    mainTurns: [fakeTurn("completed")], settings: second, directory: mixed,
    markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }));
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(forkThread).toHaveBeenCalledWith(expect.objectContaining({ modelProvider: "xz-two", model: settings.modelId }));
  act(() => result.current.setModelOverride(first));
  expect(result.current.modelSettings.route?.channelId).toBe("two");
  expect(result.current.modelNotice).toBe("");
});

it("restricts forked history immediately, using the authoritative parent model", async () => {
  const forkThread = vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions }));
  const client = { forkThread } as unknown as AppServerClient;
  const { result } = renderHook(() => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: async () => client,
    mainThread: { ...fakeThread(), modelProvider: "codex_shell_gateway", id: "parent", model: claude.modelId },
    mainModelId: first.modelId, mainTurns: [fakeTurn("completed")], settings: first, directory: mixed,
    markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }));
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(forkThread).toHaveBeenCalledOnce();
  expect(result.current.protocol).toBe("responses");
  act(() => result.current.setModelOverride(claude));
  expect(result.current.modelSettings.modelId).toBe(first.modelId);
  act(() => result.current.setModelOverride(second));
  expect(result.current.modelSettings.modelId).toBe(second.modelId);
  expect(result.current.modelNotice).toContain("新渠道");
});

it("keeps the history warning when a legacy fork has no recorded channel", async () => {
  const client = { forkThread: async () => ({ thread: fakeThread(), ...sidePermissions }) } as unknown as AppServerClient;
  const { result } = renderHook(() => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: async () => client,
    mainThread: { ...fakeThread(), modelProvider: "codex_shell_gateway", id: "parent", model: settings.modelId },
    mainTurns: [fakeTurn("completed")], settings: second, directory: mixed,
    markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }));
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(result.current.protocol).toBe("responses");
  expect(result.current.modelNotice).toContain("新渠道");
  act(() => result.current.setModelOverride(first));
  expect(result.current.modelNotice).toContain("新渠道");
});

it("only offers a context refresh when the selected side model can inherit the parent", async () => {
  const client = { startThread: async () => ({ thread: fakeThread(), ...sidePermissions }) } as unknown as AppServerClient;
  const { result, rerender } = renderHook((completed: boolean) => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: async () => client,
    mainThread: { ...fakeThread(), modelProvider: "codex_shell_gateway", id: "parent", model: first.modelId },
    mainTurns: completed ? [fakeTurn("completed")] : [], settings: first, directory: mixed,
    markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }), { initialProps: false });
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  act(() => result.current.setModelOverride(claude));
  rerender(true);
  expect(result.current.hasNewContext).toBe(false);
  act(() => result.current.setModelOverride(second));
  expect(result.current.hasNewContext).toBe(true);
});

it("restores the recorded protocol and ignores inherited GPT effort on translated history", () => {
  const { result, rerender } = renderHook((model: string) => useConversationModel(first, mixed, {
    ...initialAgentSessionState, thread: { ...fakeThread(), modelProvider: "codex_shell_gateway", model, reasoningEffort: "medium" },
  }, vi.fn()), { initialProps: claude.modelId });
  expect(result.current.protocol).toBe("claude");
  expect(result.current.settings.reasoningEffort).toBeNull();
  rerender("xz-missing/unavailable");
  expect(result.current.protocol).toBeNull();
  expect(result.current.missing).toContain("新建对话");
  act(() => result.current.choose(second));
  expect(result.current.pending).toBe(false);
});

it("does not send a retired choice or fall back to a same-named model", async () => {
  const { result, rerender, send, start } = setup();
  const updated = createModelDirectory({ ...providers, channels: [
    { ...channels[0], catalog: { kind: "gateway", models: [
      { id: settings.modelId, protocol: "responses" }, { id: "retired", protocol: "responses" },
    ] } }, channels[1],
  ] });
  rerender(updated);
  act(() => result.current.selectModel(updated.choices()[1].defaults));
  rerender(initial);
  await act(async () => { expect(await result.current.send("draft")).toBe(false); });
  expect(result.current.error).toContain("重新选择模型");
  expect(start).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  act(() => result.current.selectModel(first));
  await act(async () => { expect(await result.current.send("draft")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(settings.modelId);
});

it("asks for a choice when only a non-default channel is connected and never sends there implicitly", async () => {
  const { result, rerender, send } = setup();
  rerender(createModelDirectory(providers, ["two"]));
  expect(result.current.modelNotice).toContain("渠道密钥");
  await act(async () => { expect(await result.current.send("draft")).toBe(false); });
  expect(send).not.toHaveBeenCalled();
  rerender(other);
  act(() => result.current.selectModel(second));
  await act(async () => { expect(await result.current.send("draft")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(settings.modelId);
});

it("keeps unsent choices local and falls back to each thread’s recorded model on eviction", () => {
  const dispatch = vi.fn();
  const { result, rerender } = renderHook((id: string) => useConversationModel(first, initial, {
    ...initialAgentSessionState, thread: { ...fakeThread(), modelProvider: "codex_shell_gateway", id, model: first.modelId },
  }, dispatch), { initialProps: "0" });
  for (let i = 0; i <= 64; i++) {
    rerender(String(i));
    expect(result.current.pending).toBe(false);
    act(() => result.current.choose(second));
  }
  rerender("0");
  expect(result.current.pending).toBe(false);
  expect(result.current.settings.modelId).toBe(first.modelId);
  rerender("1");
  expect(result.current.settings.modelId).toBe(second.modelId);
  expect(result.current.notice).toContain("新渠道");
  expect(dispatch).not.toHaveBeenCalled();
});

it("keeps the empty side chat and its draft if changing provider fails", async () => {
  const { result, start, send } = setup();
  await act(async () => { expect(await result.current.sideChat.openChat()).toBe(true); });
  const original = result.current.sideChat.thread;
  act(() => {
    result.current.sideChat.setDraft("private draft");
    result.current.sideChat.setModelOverride(second);
  });
  start.mockRejectedValueOnce(new Error("unavailable"));
  await act(async () => { await result.current.sideChat.sendDraft(); });
  expect(result.current.sideChat.draft).toBe("private draft");
  expect(result.current.sideChat.thread).toBe(original);
  expect(result.current.sideChat.error).toBe("unavailable");
  expect(send).not.toHaveBeenCalled();
});

it("clears the previous side chat effort when following a reset on the main conversation", async () => {
  const { result, send } = setup();
  act(() => result.current.selectModel({ ...first, reasoningEffort: "high" }, true));
  await act(async () => { await result.current.sideChat.openChat(); });
  await act(async () => { await result.current.sideChat.send("high"); });
  expect(send.mock.lastCall?.[0].effort).toBe("high");
  act(() => {
    result.current.sideChat.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: fakeTurn("completed") });
    result.current.selectModel({ ...first, reasoningEffort: null }, true);
  });
  await act(async () => { expect(await result.current.sideChat.send("default")).toBe(true); });
  expect(send.mock.lastCall?.[1]).toMatchObject({ mode: "default", settings: { reasoning_effort: null } });
  expect(result.current.modelPending).toBe(true);
});

it("side chat may select the same upstream ID on a different channel without mutating main", async () => {
  const { result, send, start } = setup();
  await act(async () => { expect(await result.current.sideChat.openChat()).toBe(true); });
  act(() => result.current.sideChat.setModelOverride(second));
  await act(async () => { expect(await result.current.sideChat.send("side")).toBe(true); });
  expect(start.mock.lastCall?.[0].modelProvider).toBe("xz-two");
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ model: settings.modelId, threadId: "side-thread" }), undefined);
  expect(result.current.conversation.modelId).toBe(first.modelId);
  expect(result.current.sideChat.modelSettings.modelId).toBe(second.modelId);
});

it("resets only the draft model on activation and keeps submitted history bound", async () => {
  const { result, rerender, send, finish } = setup();
  act(() => result.current.selectModel(first));
  rerender(other);
  expect(result.current.modelPending).toBe(false);
  expect(result.current.conversation.modelId).toBe(second.modelId);
  await act(async () => { await result.current.send("message"); });
  finish();
  rerender(initial);
  expect(result.current.conversation.modelId).toBe(second.modelId);
  expect(send.mock.lastCall?.[0].model).toBe(settings.modelId);
});

it.each([
  ["chat", "responses", "xz-one", "gpt-6.3-astra"],
  ["responses", "chat", "xizhou_compat", "xz-one.chat/gpt-6.3-astra"],
] as const)("uses a changed %s → %s preference before first send and pins it afterwards", async (before, after, provider, wire) => {
  const { result, rerender, start, send, finish } = setup();
  const directory = (protocol: "chat" | "responses") => createModelDirectory({ ...providers, channels: [
    { ...channels[0], catalog: { kind: "gateway", models: [
      { id: settings.modelId, protocol: "responses" },
      { id: "gpt-6.3-astra", protocol, protocols: ["responses", "chat"] },
    ] } }, channels[1],
  ] });
  const original = directory(before);
  rerender(original);
  act(() => result.current.selectModel(original.choices()[1].defaults));
  const changed = directory(after);
  rerender(changed);
  expect(result.current.conversation).toEqual(changed.choices()[1].defaults);
  await act(async () => { expect(await result.current.send("first")).toBe(true); });
  expect(start.mock.lastCall?.[0]).toMatchObject({ modelProvider: provider, model: wire });
  expect(send.mock.lastCall?.[0].model).toBe(wire);
  finish();
  rerender(original);
  expect(result.current.modelProtocol).toBe(after);
  await act(async () => { expect(await result.current.send("second")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(wire);
  expect(start).toHaveBeenCalledOnce();
});

it("uses the original protocol when switching to a model with another preferred protocol", async () => {
  const { result, rerender, send, finish } = setup();
  const directory = createModelDirectory({ ...providers, channels: [
    { ...channels[0], catalog: { kind: "gateway", models: [
      { id: settings.modelId, protocol: "responses" },
      { id: "shared", protocol: "claude", protocols: ["claude", "responses"] },
    ] } }, channels[1],
  ] });
  rerender(directory);
  await act(async () => { await result.current.send("first"); });
  finish();
  const choices = directory.choices(result.current.modelProtocol);
  act(() => result.current.selectModel(choices[1].defaults));
  await act(async () => { await result.current.send("second"); });
  expect(send.mock.lastCall?.[0].model).toBe("shared");
  expect(send.mock.lastCall?.[1]).toMatchObject({ mode: "default", settings: { model: "shared", reasoning_effort: null } });
  expect(result.current.modelProtocol).toBe("responses");
});

it("routes side approvals and removes only that thread's requests on close", async () => {
  const { result, events } = setup();
  await act(async () => { await result.current.sideChat.openChat(); });
  const sideId = result.current.sideChat.thread!.id;
  expect(result.current.sideChat.approvalSource(sideId)).toBe("侧边聊天");
  const request = (threadId: string) => events.requestInteraction(threadId, { kind: "fileChangeApproval", params: {
    threadId, turnId: "turn", itemId: "item", startedAtMs: 1,
  } });
  void request("other");
  void request(sideId);
  const store = result.current.interactionStore;
  expect(store.getSnapshot().map(item => item.requestId)).toEqual(["other", sideId]);
  act(() => events.onThreadClosed({ threadId: sideId }));
  expect(store.getSnapshot().map(item => item.requestId)).toEqual(["other"]);
});

// Both the draft and each existing thread can have different permissions.
it("uses the draft selection, then follows confirmed parent changes on a retained tab", async () => {
  const { result, start, send, events, finish, client, update, thread } = setup();
  await act(async () => { expect(await result.current.sideChat.openChat()).toBe(true); });
  expect(start).toHaveBeenCalledWith(expect.objectContaining({
    ephemeral: true, permissions: ":workspace", approvalPolicy: "on-request", approvalsReviewer: "user",
  }));
  await act(async () => { await result.current.send("main"); });
  finish();
  const change = (permissions: string, approvalPolicy: string, approvalsReviewer: string) => {
    act(() => events.onThreadSettings({ threadId: thread.id, threadSettings: {
      cwd: thread.cwd, model: settings.modelId, activePermissionProfile: { id: permissions, extends: null },
      approvalPolicy, approvalsReviewer,
    } as ThreadSettings }));
  };
  change(":danger-full-access", "never", "user");
  await act(async () => { expect(await result.current.sideChat.send("edit")).toBe(true); });
  expect(send.mock.lastCall?.[0]).toMatchObject({
    threadId: "side-thread", permissions: ":danger-full-access", approvalPolicy: "never", approvalsReviewer: "user",
  });
  change(":read-only", "on-request", "auto_review");
  expect(update).not.toHaveBeenCalled();
  act(() => result.current.sideChat.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: fakeTurn("completed") }));
  const compact = vi.spyOn(client, "compactThread").mockResolvedValue({});
  await act(async () => { expect(await result.current.sideChat.runThreadCommand()).toBe(true); });
  expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    threadId: "side-thread", permissions: ":read-only", approvalPolicy: "on-request", approvalsReviewer: "auto_review",
  }));
  expect(compact).toHaveBeenCalledExactlyOnceWith({ threadId: "side-thread" });
  expect(start).toHaveBeenCalledTimes(2);
});
