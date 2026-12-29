// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppServerClient } from "./appServerClient";
import { fakeThread, fakeTurn, settings, sidePermissions, getPermissions } from "./sideChatTestFixtures";
import { useSideChat } from "./useSideChat";

afterEach(cleanup);

const completed = (id: string) => ({ ...fakeTurn("completed"), id });
const response = (id: string) => ({ thread: { ...fakeThread(), id }, ...sidePermissions });

function setup(olderCursor?: string) {
  let next = 0;
  const client = {
    connectionStatus: "ready",
    forkThread: vi.fn(async () => response("side-" + ++next)),
    startThread: vi.fn(async () => response("independent")),
    unsubscribeThread: vi.fn(),
    listThreadTurns: vi.fn(),
  };
  const transport = client as unknown as AppServerClient;
  const main = { ...fakeThread(), id: "main", threadSource: null, ephemeral: false, historyMode: "paginated" as const };
  const hook = renderHook((turnId: string) => useSideChat({
    getPermissions,
    mainThread: main, mainTurns: turnId ? [completed(turnId), fakeTurn("inProgress")] : [fakeTurn("failed")],
    olderCursor, settings, clientRef: { current: transport }, ensureConnected: async () => transport,
    markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }), { initialProps: olderCursor ? "" : "first" });
  return { ...hook, client };
}

it("follows the older cursor only when the loaded tail has no completed turns", async () => {
  const { client, result } = setup("older");
  client.listThreadTurns.mockResolvedValueOnce({ data: [fakeTurn("interrupted")], nextCursor: "last" })
    .mockResolvedValueOnce({ data: [fakeTurn("failed"), completed("latest"), completed("previous")], nextCursor: "unused" });
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(client.listThreadTurns).toHaveBeenNthCalledWith(1, {
    threadId: "main", cursor: "older", sortDirection: "desc", limit: 16, itemsView: "summary",
  });
  expect(client.listThreadTurns).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "last" }));
  expect(client.forkThread).toHaveBeenCalledWith(expect.objectContaining({
    threadId: "main", lastTurnId: "latest", excludeTurns: true, ephemeral: true, permissions: ":workspace", approvalPolicy: "on-request",
  }));
  expect(result.current.inheritedContext).toBe(true);
  expect(result.current.turns).toEqual([]);
  await act(async () => { await result.current.openChat(); });
  expect(client.listThreadTurns).toHaveBeenCalledTimes(2);
  expect(client.startThread).not.toHaveBeenCalled();
});

it("stops on a circular cursor instead of silently discarding context, and allows retry", async () => {
  const { client, result } = setup("older");
  client.listThreadTurns.mockResolvedValueOnce({ data: [fakeTurn("failed")], nextCursor: "older" });
  await act(async () => { expect(await result.current.openChat()).toBe(false); });
  expect(result.current.error).toContain("分页未前进");
  expect(client.startThread).not.toHaveBeenCalled();
  client.listThreadTurns.mockResolvedValueOnce({ data: [fakeTurn("failed")], nextCursor: null });
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(client.startThread).toHaveBeenCalledOnce();
  expect(result.current.inheritedContext).toBe(false);
});

it("starts another tab at the latest completed main reply without replacing the first fork", async () => {
  const { client, result, rerender } = setup();
  await act(async () => { await result.current.openChat(); });
  const first = result.current.tabs[0].id;
  rerender("second");
  await act(async () => { expect(await result.current.addChat()).toBe(true); });
  expect(client.forkThread).toHaveBeenLastCalledWith(expect.objectContaining({ threadId: "main", lastTurnId: "second" }));
  expect(result.current.hasNewContext).toBe(false);
  expect(result.current.thread?.id).toBe("side-2");
  act(() => result.current.selectTab(first));
  expect(result.current.hasNewContext).toBe(true);
  expect(result.current.thread?.id).toBe("side-1");
  expect(client.unsubscribeThread).not.toHaveBeenCalled();
  await act(async () => { await result.current.restartChat(); });
  expect(result.current.activeTabId).toBe(first);
  expect(result.current.tabs).toHaveLength(2);
  expect(client.unsubscribeThread).toHaveBeenCalledExactlyOnceWith({ threadId: "side-1" });
  await act(async () => { await result.current.close(); });
  expect(result.current.thread?.id).toBe("side-2");
});

it("releases a replacement with the wrong permissions without losing the current tab or draft", async () => {
  const { result, client, rerender } = setup();
  await act(async () => { await result.current.openChat(); });
  act(() => result.current.setDraft("keep"));
  rerender("next");
  client.forkThread.mockResolvedValueOnce({ ...response("unexpected"), approvalPolicy: "never" });
  await act(async () => { expect(await result.current.restartChat()).toBe(false); });
  expect(result.current.thread?.id).toBe("side-1");
  expect(result.current.draft).toBe("keep");
  expect(result.current.error).toContain("权限");
  expect(client.unsubscribeThread).toHaveBeenCalledExactlyOnceWith({ threadId: "unexpected" });
});

it("reads a new main reply on request and preserves the old side discussion on failure", async () => {
  const { client, result, rerender } = setup();
  await act(async () => { await result.current.openChat(); });
  expect(client.listThreadTurns).not.toHaveBeenCalled();
  act(() => {
    result.current.setDraft("keep");
    result.current.setModelOverride({ ...settings, modelId: "custom" });
    result.current.subscriptionHandlers.onTurnStarted({ threadId: "side-1", turn: fakeTurn("inProgress") });
  });
  rerender("next");
  expect(result.current.hasNewContext).toBe(true);
  await act(async () => { expect(await result.current.restartChat()).toBe(false); });
  expect(client.forkThread).toHaveBeenCalledOnce();
  act(() => result.current.subscriptionHandlers.onTurnCompleted({ threadId: "side-1", turn: fakeTurn("completed") }));
  client.forkThread.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { expect(await result.current.restartChat()).toBe(false); });
  expect(result.current.error).toBe("offline");
  expect(result.current.turns).toHaveLength(1);
  expect(result.current.thread?.id).toBe("side-1");
  expect(client.unsubscribeThread).not.toHaveBeenCalled();
  await act(async () => { expect(await result.current.restartChat()).toBe(true); });
  expect(client.forkThread).toHaveBeenLastCalledWith(expect.objectContaining({ lastTurnId: "next", model: "custom" }));
  expect(result.current.thread?.id).toBe("side-2");
  expect(result.current.turns).toEqual([]);
  expect(result.current.draft).toBe("keep");
  expect(result.current.modelSettings.modelId).toBe("custom");
  expect(result.current.hasNewContext).toBe(false);
  expect(client.unsubscribeThread).toHaveBeenCalledExactlyOnceWith({ threadId: "side-1" });
});

it("disposes of a late replacement after close without polluting a reopened side chat", async () => {
  const { client, result } = setup();
  await act(async () => { await result.current.openChat(); });
  let finish!: (value: ReturnType<typeof response>) => void;
  client.forkThread.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let pending!: Promise<boolean>;
  await act(async () => { pending = result.current.restartChat(); });
  await act(async () => {
    expect(await result.current.restartChat()).toBe(false);
    await result.current.close();
    await result.current.openChat();
    finish(response("late"));
    expect(await pending).toBe(false);
  });
  expect(client.unsubscribeThread).toHaveBeenCalledWith({ threadId: "late" });
  expect(result.current.thread?.id).toBe("side-2");
});
