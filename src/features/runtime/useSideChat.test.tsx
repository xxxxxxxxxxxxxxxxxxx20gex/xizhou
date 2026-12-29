// @vitest-environment happy-dom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppServerClient } from "./appServerClient";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { TurnStartedNotification } from "../../generated/app-server/v2/TurnStartedNotification";
import { useSideChat } from "./useSideChat";

import { settings, fakeThread, fakeTurn, sidePermissions, getPermissions } from "./sideChatTestFixtures";

function setup() {
  const markThreadRunning = vi.fn();
  const interruptTurn = vi.fn(async () => ({}));
  const unsubscribeThread = vi.fn(async () => ({ status: "unsubscribed" }));
  const client = {
    connectionStatus: "ready",
    startThread: vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions })),
    interruptTurn,
    unsubscribeThread,
  } as unknown as AppServerClient;
  const ensureConnected = vi.fn(async () => client);
  const clientRef = { current: client };
  const { result } = renderHook(() => useSideChat({
    getPermissions,
    clientRef,
    ensureConnected,
    mainThread: null,
    projectCwd: "C:/work",
    mainTurns: [],
    settings,
    markThreadRunning,
    markThreadStopped: vi.fn(),
  }));
  return { client, ensureConnected, interruptTurn, unsubscribeThread, result, markThreadRunning };
}

it("blocks new side chats until a directory is ready but still restores a retained one", async () => {
  const startThread = vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions }));
  const client = { startThread } as unknown as AppServerClient;
  const connect = vi.fn(async () => client);
  const { result, rerender, unmount } = renderHook((projectCwd: string | null) => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: connect, mainThread: null, mainTurns: [], projectCwd,
    settings, markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }), { initialProps: null as string | null });
  await act(async () => { expect(await result.current.openChat()).toBe(false); });
  expect(connect).not.toHaveBeenCalled();
  rerender("C:/selected");
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(startThread).toHaveBeenCalledWith(expect.objectContaining({ cwd: "C:/selected" }));
  rerender(null);
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(startThread).toHaveBeenCalledOnce();
  unmount();
});

it("forks paginated side chat without requesting copied history", async () => {
  const forkThread = vi.fn(async (params: { excludeTurns?: boolean }) => {
    if (!params.excludeTurns) throw new Error("ephemeral paginated thread/fork requires excludeTurns");
    return { thread: fakeThread(), ...sidePermissions };
  });
  const client = { forkThread } as unknown as AppServerClient;
  const { result } = renderHook(() => useSideChat({
    getPermissions,
    clientRef: { current: client }, ensureConnected: async () => client,
    mainThread: { ...fakeThread(), id: "main", historyMode: "paginated", ephemeral: false },
    mainTurns: [fakeTurn("completed"), { ...fakeTurn("failed"), id: "failed" }, { ...fakeTurn("inProgress"), id: "active" }],
    settings, markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }));
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(forkThread).toHaveBeenCalledWith(expect.objectContaining({ threadId: "main", lastTurnId: "turn-1", ephemeral: true, excludeTurns: true }));
  expect(result.current.inheritedContext).toBe(true);
  expect(result.current.thread?.id).toBe("side-thread");
});

describe("useSideChat", () => {
  it.each(["unchanged", "edited", "restored", "failed"])("preserves draft versions after delayed send: %s", async (scenario) => {
    const { client, result } = setup();
    let finish!: (value: { turn: Turn }) => void;
    let reject!: (error: Error) => void;
    client.startTurn = vi.fn(() => new Promise<{ turn: Turn }>((resolve, fail) => { finish = resolve; reject = fail; }));
    await act(async () => { await result.current.openChat(); });
    act(() => result.current.setDraft("first"));
    let sending!: Promise<boolean>;
    act(() => { sending = result.current.sendDraft(); });
    await act(async () => {});
    expect(client.startTurn).toHaveBeenCalledWith(expect.objectContaining({ clientUserMessageId: expect.any(String) }), undefined);
    expect(result.current.turns[0].items[0]).toMatchObject({ type: "userMessage", clientId: expect.any(String) });
    if (scenario === "edited" || scenario === "restored") act(() => result.current.setDraft("next"));
    if (scenario === "restored") act(() => result.current.setDraft("first"));
    await act(async () => {
      if (scenario === "failed") reject(new Error("offline"));
      else finish({ turn: fakeTurn("inProgress") });
      await sending;
    });
    expect(result.current.draft).toBe(scenario === "unchanged" ? "" : scenario === "edited" ? "next" : "first");
    expect(result.current.turns).toHaveLength(scenario === "failed" ? 0 : 1);
  });

  it.each(["completed", "failed", "interrupted"] as const)("preserves %s when completion precedes the start response in the same batch", async (status) => {
    const { client, result, markThreadRunning } = setup();
    let finish!: (value: { turn: Turn }) => void;
    client.startTurn = vi.fn(() => new Promise<{ turn: Turn }>(r => { finish = r; }));
    await act(async () => { await result.current.openChat(); });
    let sending!: Promise<boolean>;
    await act(async () => { sending = result.current.send("hello"); });
    act(() => result.current.subscriptionHandlers.onTurnStarted({ threadId: "side-thread", turn: fakeTurn("inProgress") }));
    expect(result.current.submitting).toBe(true);
    markThreadRunning.mockClear();
    await act(async () => {
      result.current.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: fakeTurn(status) });
      finish({ turn: fakeTurn("inProgress") });
      expect(await sending).toBe(true);
    });
    expect(result.current.turns[0].status).toBe(status);
    expect(result.current.running).toBe(false);
    expect(result.current.submitting).toBe(false);
    expect(markThreadRunning).not.toHaveBeenCalled();
    client.startTurn = vi.fn(async () => ({ turn: { ...fakeTurn("inProgress"), id: "next" } }));
    await act(async () => { expect(await result.current.send("next input")).toBe(true); });
    expect(result.current.running).toBe(true);
    expect(markThreadRunning).toHaveBeenCalledWith("side-thread", "next", "regular");
  });
  it.each(["reset", "close", "unmount"])("discards late creation after %s", async (action) => {
    let finish!: (value: { thread: Thread }) => void;
    const client = { connectionStatus: "ready", startThread: vi.fn(() => new Promise<{ thread: Thread }>(r => { finish = r; })), unsubscribeThread: vi.fn(async () => ({})) };
    const hook = renderHook(({ mainThread }: { mainThread: Thread | null }) => useSideChat({
      getPermissions,
      clientRef: { current: client as unknown as AppServerClient }, ensureConnected: async () => client as unknown as AppServerClient,
      mainThread, mainTurns: [], projectCwd: "C:/work", settings, markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
    }), { initialProps: { mainThread: null as Thread | null } });
    let opening!: Promise<boolean>;
    await act(async () => { opening = hook.result.current.openChat(); });
    await act(async () => {
      if (action === "reset") hook.result.current.reset();
      if (action === "close") await hook.result.current.close();
      if (action === "unmount") hook.unmount();
    });
    await act(async () => { finish({ thread: fakeThread() }); expect(await opening).toBe(false); });
    expect(client.unsubscribeThread).toHaveBeenCalledWith({ threadId: "side-thread" });
    expect(hook.result.current.thread).toBeNull();
  });

  it("does not let old cleanup clear a reopened thread", async () => {
    const { client, result } = setup();
    await act(async () => { await result.current.openChat(); });
    let finish!: () => void;
    vi.mocked(client.unsubscribeThread).mockImplementationOnce(() => new Promise(r => { finish = () => r({ status: "unsubscribed" }); }));
    let closing!: Promise<void>;
    act(() => { closing = result.current.close(); });
    await act(async () => { await result.current.openChat(); });
    await act(async () => { finish(); await closing; });
    expect(result.current.thread?.id).toBe("side-thread");
  });

  it("interrupts a late submitted turn without restoring closed state", async () => {
    const { client, result } = setup();
    let finish!: (value: { turn: Turn }) => void;
    client.startTurn = vi.fn(() => new Promise<{ turn: Turn }>(r => { finish = r; }));
    await act(async () => { await result.current.openChat(); });
    let sending!: Promise<boolean>;
    await act(async () => { sending = result.current.send("hello"); });
    await act(async () => { await result.current.close(); });
    await act(async () => { finish({ turn: fakeTurn("inProgress") }); expect(await sending).toBe(false); });
    expect(result.current.turns).toEqual([]);
    expect(client.interruptTurn).toHaveBeenCalledWith({ threadId: "side-thread", turnId: "turn-1" });
  });

  it("sends answers via steer while active and start when idle, allowing retry after failure", async () => {
    const { client, result } = setup();
    client.steerTurn = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ turnId: "turn-1" });
    client.startTurn = vi.fn(async () => ({ turn: fakeTurn("inProgress") }));
    await act(async () => { await result.current.openChat(); });
    act(() => result.current.subscriptionHandlers.onTurnStarted({ threadId: "side-thread", turn: fakeTurn("inProgress") }));
    await act(async () => { await expect(result.current.answerQuestions("answer")).rejects.toThrow("offline"); });
    await act(async () => { expect(await result.current.answerQuestions("answer")).toBe(true); });
    expect(client.steerTurn).toHaveBeenLastCalledWith(expect.objectContaining({ threadId: "side-thread", expectedTurnId: "turn-1" }));
    act(() => result.current.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: fakeTurn("completed") }));
    await act(async () => { expect(await result.current.answerQuestions("next answer")).toBe(true); });
    expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({ permissions: ":workspace", approvalPolicy: "on-request" }));
    expect(vi.mocked(client.startTurn).mock.calls[0][0]).not.toHaveProperty("sandboxPolicy");
  });
  it("provides host context when creating a side chat without personalization", async () => {
    const { client, result } = setup();
    await act(async () => { await result.current.openChat(); });
    expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({
      developerInstructions: expect.stringContaining("你当前运行于栖舟"),
    }));
  });

  it("includes host context and personalization when forking a side chat", async () => {
    const client = {
      forkThread: vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions })),
    } as unknown as AppServerClient;
    const { result } = renderHook(() => useSideChat({
      getPermissions,
      clientRef: { current: client },
      ensureConnected: async () => client,
      mainThread: fakeThread(),
      mainTurns: [fakeTurn("completed")],
      settings,
      personalization: { customInstructions: "先给结论", theme: "dark", contentWidth: "wide", smartTitles: true, uiAnimations: true },
      markThreadRunning: vi.fn(),
      markThreadStopped: vi.fn(),
    }));
    await act(async () => { expect(await result.current.openChat()).toBe(true); });
    expect(client.forkThread).toHaveBeenCalledWith(expect.objectContaining({
      developerInstructions: expect.stringContaining("</xizhou_host_context>\n\n先给结论"),
      ephemeral: true,
      permissions: ":workspace",
    }));
  });

  it("interrupts an active turn before unsubscribing on close", async () => {
    const { interruptTurn, unsubscribeThread, result } = setup();
    await act(async () => {
      await result.current.openChat();
    });
    act(() => {
      result.current.subscriptionHandlers.onTurnStarted({
        threadId: "side-thread",
        turn: fakeTurn("inProgress"),
      } as TurnStartedNotification);
    });

    await act(async () => {
      await result.current.close();
    });

    expect(interruptTurn).toHaveBeenCalledWith({ threadId: "side-thread", turnId: "turn-1" });
    expect(unsubscribeThread).toHaveBeenCalledWith({ threadId: "side-thread" });
    expect(interruptTurn.mock.invocationCallOrder[0]).toBeLessThan(unsubscribeThread.mock.invocationCallOrder[0]);
    expect(result.current.thread).toBeNull();
    expect(result.current.turns).toEqual([]);
  });

  it("does not reconnect a stopped Runtime just to close the side chat", async () => {
    const { client, ensureConnected, result } = setup();
    (client as unknown as { connectionStatus: string }).connectionStatus = "stopped";
    await act(async () => {
      await result.current.openChat();
    });
    ensureConnected.mockClear();

    await act(async () => {
      await result.current.close();
    });

    expect(ensureConnected).not.toHaveBeenCalled();
    expect(result.current.thread).toBeNull();
  });

  it("keeps the ephemeral thread when switching away and back", async () => {
    const { client, result, rerender } = (() => {
      const interruptTurn = vi.fn(async () => ({}));
      const unsubscribeThread = vi.fn(async () => ({ status: "unsubscribed" }));
      const client = {
        connectionStatus: "ready",
        startThread: vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions })),
        interruptTurn,
        unsubscribeThread,
      } as unknown as AppServerClient;
      const hook = renderHook(({ mainThread }: { mainThread: Thread | null }) => useSideChat({
        getPermissions,
        clientRef: { current: client },
        ensureConnected: vi.fn(async () => client),
        mainThread,
        mainTurns: [],
        settings,
        markThreadRunning: vi.fn(),
        markThreadStopped: vi.fn(),
      }), { initialProps: { mainThread: { ...fakeThread(), id: "main-a" } as Thread | null } });
      return { client, result: hook.result, rerender: hook.rerender };
    })();

    await act(async () => {
      await result.current.openChat();
    });
    await act(async () => {
      rerender({ mainThread: fakeThread() });
    });

    expect(result.current.thread).toBeNull();
    expect(client.unsubscribeThread).not.toHaveBeenCalled();
    await act(async () => { rerender({ mainThread: { ...fakeThread(), id: "main-a" } }); });
    expect(result.current.thread?.id).toBe("side-thread");
    await act(async () => { expect(await result.current.openChat()).toBe(true); });
    expect(client.startThread).toHaveBeenCalledTimes(1);
  });
});

it("keeps references on failure and returns to normal mode only after leaving plan mode", async () => {
  const { result, client } = setup();
  const start = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ turn: fakeTurn("completed") });
  client.startTurn = start;
  await act(async () => { await result.current.openChat(); });
  act(() => result.current.updateDraft({ mentions: [{ name: "readme", path: "C:/work/readme" }],
    images: [{ name: "chart.png", path: "C:/work/chart.png" }],
    skills: [{ name: "sample", path: "C:/skills/sample/SKILL.md", offset: 0 }], plan: true }));
  expect(result.current.hasContent()).toBe(true);
  await act(async () => { expect(await result.current.sendDraft()).toBe(false); });
  expect(result.current.mentions).toHaveLength(1);
  expect(result.current.skills).toHaveLength(1);
  expect(result.current.images).toHaveLength(1);
  expect(result.current.plan).toBe(true);
  await act(async () => { expect(await result.current.sendDraft()).toBe(true); });
  expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ threadId: "side-thread",
    input: [expect.objectContaining({ text: expect.stringContaining("C:/work/readme") }),
      { type: "skill", name: "sample", path: "C:/skills/sample/SKILL.md" },
      { type: "localImage", path: "C:/work/chart.png" }] }), expect.objectContaining({ mode: "plan" }));
  expect(result.current.plan).toBe(true);
  act(() => result.current.updateDraft({ plan: false }));
  expect(result.current.skills).toEqual([]);
  expect(result.current.images).toEqual([]);
  expect(result.current.mentions).toEqual([]);
  await act(async () => { expect(await result.current.send("next")).toBe(true); });
  expect(start).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ mode: "default" }));
});

it("runs review and compaction on the selected side model without reviving finished turns", async () => {
  const { result, client } = setup();
  const update = vi.fn().mockResolvedValue({});
  client.prepareSideChatCommand = update;
  client.startReview = vi.fn().mockResolvedValue({ turn: fakeTurn("inProgress") });
  client.compactThread = vi.fn().mockImplementation(async () => {
    result.current.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: { ...fakeTurn("completed"), id: "compact" } });
    return {};
  });
  await act(async () => { await result.current.openChat(); });
  act(() => { result.current.setModelOverride({ ...settings, modelId: "side-model" }); result.current.setDraft("kept"); });
  const target = { type: "custom", instructions: "Review this" } as const;
  await act(async () => { expect(await result.current.runThreadCommand(target)).toBe(true); });
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ threadId: "side-thread", model: "side-model" }));
  expect(client.startReview).toHaveBeenCalledWith({ threadId: "side-thread", target });
  expect(result.current.running).toBe(true);
  await act(async () => { expect(await result.current.runThreadCommand()).toBe(false); });
  act(() => result.current.subscriptionHandlers.onTurnCompleted({ threadId: "side-thread", turn: fakeTurn("completed") }));
  await act(async () => { expect(await result.current.runThreadCommand()).toBe(true); });
  expect(client.compactThread).toHaveBeenCalledExactlyOnceWith({ threadId: "side-thread" });
  expect(result.current.running).toBe(false);
  expect(result.current.draft).toBe("kept");
});

it("does not start a command when selection failed or the tab closed during settings update", async () => {
  const { result, client } = setup();
  let finish!: () => void;
  client.prepareSideChatCommand = vi.fn().mockRejectedValueOnce(new Error("model unavailable"))
    .mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  client.compactThread = vi.fn();
  await act(async () => { await result.current.openChat(); });
  await act(async () => { expect(await result.current.runThreadCommand()).toBe(false); });
  expect(result.current.error).toBe("model unavailable");
  let pending!: Promise<boolean>;
  await act(async () => { pending = result.current.runThreadCommand(); });
  await act(async () => { await result.current.close(); finish(); expect(await pending).toBe(false); });
  expect(client.compactThread).not.toHaveBeenCalled();
});
