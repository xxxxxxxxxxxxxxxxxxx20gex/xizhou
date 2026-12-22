// @vitest-environment happy-dom

import { act, renderHook, waitFor } from "@testing-library/react";
import { useReducer } from "react";
import { expect, it } from "vitest";
import { agentSessionReducer, initialAgentSessionState } from "./sessionState";
import { setup, turn } from "./threadControllerFixtures";
import { useThreadController } from "./useThreadController";

function firstSend() {
  const { client, props } = setup();
  const hook = renderHook(() => {
    const [state, dispatch] = useReducer(agentSessionReducer, initialAgentSessionState);
    const controller = useThreadController({ ...props, dispatch });
    return { controller, state, dispatch };
  });
  return { ...hook, client, props };
}

it.each(["default", "plan"] as const)("shows one %s message before connecting and through both receipts", async mode => {
  const { client, result } = firstSend();
  let acknowledge!: () => void;
  client.startTurn.mockImplementationOnce(() => new Promise(resolve => {
    acknowledge = () => resolve({ turn: turn("real") });
  }));
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.controller.send("first", [], [], mode); });
  const [local] = result.current.state.turns;
  expect(local).toMatchObject({ items: [{ type: "userMessage", clientId: expect.any(String) }] });
  expect(result.current.state.thread).toBeNull();
  expect(client.startThread).not.toHaveBeenCalled();
  await waitFor(() => expect(client.startTurn).toHaveBeenCalledOnce());
  expect(result.current.state.thread?.id).toBe("thread-new");
  expect(result.current.state.thread?.turns).toEqual([]);
  expect(result.current.state.turns).toEqual([local]);
  const { clientUserMessageId } = client.startTurn.mock.calls[0][0] as { clientUserMessageId: string };
  expect(local.id).toBe("local-turn:" + clientUserMessageId);
  const user = { ...local.items[0], id: "confirmed" };
  act(() => result.current.dispatch({ type: "turnStarted", turn: { ...turn("real"), items: [user] }, startedAt: 2 }));
  expect(result.current.state.turns).toMatchObject([{ id: "real", items: [user] }]);
  await act(async () => { acknowledge(); expect(await pending).toBe(true); });
  expect(result.current.state.turns).toMatchObject([{ id: "real", items: [user] }]);
});

it("rolls back an unconfirmed first message on connection failure and permits retry", async () => {
  const { props, result, client } = firstSend();
  props.ensureConnected.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { expect(await result.current.controller.send("retry")).toBe(false); });
  expect(result.current.state.turns).toEqual([]);
  expect(client.startTurn).not.toHaveBeenCalled();
  await act(async () => { expect(await result.current.controller.send("retry")).toBe(true); });
  expect(result.current.state.turns).toHaveLength(1);
  expect(client.startTurn).toHaveBeenCalledOnce();
});

it("does not attach a delayed start to a reset runtime or replay the original submission", async () => {
  const { result, client } = firstSend();
  const start = client.startThread.getMockImplementation()!;
  let finish!: () => void;
  client.startThread.mockImplementationOnce(p => new Promise(resolve => { finish = () => resolve(start(p)); }));
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.controller.send("first"); });
  await waitFor(() => expect(client.startThread).toHaveBeenCalledOnce());
  act(() => result.current.controller.reset());
  await act(async () => { finish(); expect(await pending).toBe(false); });
  expect(client.startTurn).not.toHaveBeenCalled();
  expect(result.current.state).toEqual(initialAgentSessionState);
});
