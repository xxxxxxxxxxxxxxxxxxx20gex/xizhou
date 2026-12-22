// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ThreadStartResponse } from "../../generated/app-server/v2/ThreadStartResponse";
import { createModelDirectory } from "../models/modelDirectory";
import type { Channel, ProviderSettings } from "../models/types";
import { fakeThread, fakeTurn, settings, sidePermissions } from "./sideChatTestFixtures";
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
const [first, second] = initial.choices([]).map(item => item.defaults!);

function setup() {
  const view = renderHook(directory => useAgentSession(directory.defaultModel, "workspace", "user", "C:/work", undefined, true, undefined, directory),
    { initialProps: initial });
  const [client, events] = vi.mocked(subscribeToSessionEvents).mock.lastCall!;
  const thread = { ...fakeThread(), ephemeral: false, threadSource: null, id: "new", model: first.modelId };
  vi.spyOn(client, "connectionStatus", "get").mockReturnValue("ready");
  vi.spyOn(client, "readWindowsSandboxReadiness").mockResolvedValue({ status: "ready" });
  vi.spyOn(client, "listThreads").mockResolvedValue({ data: [thread], nextCursor: null, backwardsCursor: null, readStates: null });
  const start = vi.spyOn(client, "startThread").mockImplementation(async params => ({
    thread: { ...thread, model: params.model ?? null }, model: params.model,
    activePermissionProfile: { id: ":workspace" }, approvalPolicy: "on-request",
  } as ThreadStartResponse));
  const send = vi.spyOn(client, "startTurn").mockResolvedValue({ turn: fakeTurn("inProgress") });
  const update = vi.spyOn(client, "updateThreadSettings").mockResolvedValue({});
  const finish = () => act(() => events.onTurnCompleted({ threadId: thread.id, turn: fakeTurn("completed") }));
  return { ...view, client, events, thread, start, send, finish, update };
}

it("binds first send, preserves the running request, sends the next turn on the selected site, and supports undo", async () => {
  const { result, send, start, finish, update } = setup();
  act(() => result.current.selectModel(second));
  await act(async () => { expect(await result.current.send("first")).toBe(true); });
  expect(start).toHaveBeenCalledWith(expect.objectContaining({ model: second.modelId }));
  expect(send.mock.lastCall?.[0].model).toBe(second.modelId);
  act(() => result.current.selectModel(first));
  expect(update).not.toHaveBeenCalled();
  expect(result.current.thread?.model).toBe(second.modelId);
  expect(result.current.running).toBe(true);
  finish();
  expect(result.current.modelNotice).toContain("one");
  act(() => result.current.selectModel(null));
  expect(result.current.conversation.modelId).toBe(second.modelId);
  act(() => result.current.selectModel(first));
  await act(async () => { expect(await result.current.send("second")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(first.modelId);
  expect(result.current.thread?.model).toBe(first.modelId);
  expect(result.current.modelPending).toBe(false);
  expect(start).toHaveBeenCalledOnce();
});

it("does not send a retired choice or fall back to a same-named model", async () => {
  const { result, rerender, send, start } = setup();
  act(() => result.current.selectModel(second));
  rerender(createModelDirectory({ ...providers, channels: channels.slice(0, 1) }));
  await act(async () => { expect(await result.current.send("draft")).toBe(false); });
  expect(result.current.error).toContain("重新选择模型");
  expect(start).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  act(() => result.current.selectModel(first));
  await act(async () => { expect(await result.current.send("draft")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(first.modelId);
});

it("asks for a choice when only a non-default channel is connected and never sends there implicitly", async () => {
  const { result, rerender, send } = setup();
  rerender(createModelDirectory(providers, ["two"]));
  expect(result.current.modelNotice).toContain("选择其他模型");
  await act(async () => { expect(await result.current.send("draft")).toBe(false); });
  expect(send).not.toHaveBeenCalled();
  act(() => result.current.selectModel(second));
  await act(async () => { expect(await result.current.send("draft")).toBe(true); });
  expect(send.mock.lastCall?.[0].model).toBe(second.modelId);
});

it("keeps unsent choices local and falls back to each thread’s recorded model on eviction", () => {
  const dispatch = vi.fn();
  const { result, rerender } = renderHook((id: string) => useConversationModel(first, initial, {
    ...initialAgentSessionState, thread: { ...fakeThread(), id, model: first.modelId },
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
  expect(result.current.notice).toContain("two");
  expect(dispatch).not.toHaveBeenCalled();
});

it("side chat may select the same upstream ID on a different channel without mutating main", async () => {
  const { result, send, start } = setup();
  start.mockResolvedValueOnce({ thread: fakeThread(), ...sidePermissions } as ThreadStartResponse);
  await act(async () => { expect(await result.current.sideChat.openChat()).toBe(true); });
  act(() => result.current.sideChat.setModelOverride(second));
  await act(async () => { expect(await result.current.sideChat.send("side")).toBe(true); });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ model: second.modelId, threadId: "side-thread" }));
  expect(result.current.conversation.modelId).toBe(first.modelId);
  expect(result.current.sideChat.modelSettings.modelId).toBe(second.modelId);
});
