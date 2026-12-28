// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AppServerClient } from "./appServerClient";
import { FakeTransport } from "./appServerClientTestSupport";
import { workspaceChange, workspaceParams } from "./projectWorkspace";
import { setup, thread } from "./threadControllerFixtures";
import { fakeThread, fakeTurn, settings, sidePermissions } from "./sideChatTestFixtures";
import { useSideChat } from "./useSideChat";
import { useThreadController } from "./useThreadController";
import { useWorkspaceFiles } from "./useWorkspaceFiles";

const cwd = "C:\\work";
const roots = ["D:/资料", cwd];
const folders = (path: string) => roots.includes(path) ? roots : undefined;
const environment = (runtimeWorkspaceRoots: string[]) => ({ environmentId: "local", cwd, runtimeWorkspaceRoots });

it("serializes workspace roots on creation and local environment changes on a loaded thread", async () => {
  const transport = new FakeTransport();
  const client = new AppServerClient(transport);
  await client.start();
  const start = client.startThread({ cwd, ...workspaceParams(cwd, folders) });
  const first = transport.sent[transport.sent.length - 1]!;
  expect(first).toMatchObject({ method: "thread/start", params: { cwd, runtimeWorkspaceRoots: roots } });
  transport.emit({ id: first.id, result: {} });
  await start;
  const loaded = thread("t", { environments: [environment(roots)] });
  const change = client.updateThreadSettings(workspaceChange(loaded, () => undefined)!);
  const update = transport.sent[transport.sent.length - 1]!;
  expect(update).toMatchObject({ method: "thread/settings/update", params: { threadId: "t", environments: [environment([cwd])] } });
  transport.emit({ id: update.id, result: {} });
  await change;
});

it("does not replace the environment selection of remote or multi-environment threads", () => {
  const remote = { ...environment([cwd]), environmentId: "remote" };
  for (const environments of [[], [remote], [remote, environment([cwd])]]) {
    expect(workspaceChange(thread("external", { environments }), folders)).toBeUndefined();
  }
});

it("passes sources without changing the draft cwd or injecting extra user input", async () => {
  const { client, props } = setup();
  const { result } = renderHook(() => useThreadController({ ...props, getProjectFolders: folders }));
  await act(async () => { expect(await result.current.send("check")).toBe(true); });
  expect(client.startThread).toHaveBeenCalledWith(expect.objectContaining({ cwd, runtimeWorkspaceRoots: roots, permissions: ":workspace" }));
  expect(client.startTurn.mock.calls[0][0]).toMatchObject({ input: [{ type: "text", text: "check" }] });
  expect(client.updateThreadSettings).not.toHaveBeenCalled();
});

it("keeps history reads local and resumes with the selected thread's latest scope, including removal", async () => {
  const { client, props } = setup();
  const activeThread = thread("thread-a", { status: { type: "notLoaded" } });
  client.readThread.mockResolvedValueOnce({ thread: activeThread });
  const { result } = renderHook(() => useThreadController({
    ...props, activeThread, projectCwd: "D:/资料", getProjectFolders: path => path === cwd ? undefined : roots,
  }));
  await act(async () => { await result.current.openThread(activeThread.id); });
  expect(client.resumeThread).not.toHaveBeenCalled();
  await act(async () => { await Promise.all([result.current.ensureActiveThread(), result.current.ensureActiveThread()]); });
  expect(client.resumeThread).toHaveBeenCalledExactlyOnceWith({ threadId: activeThread.id, excludeTurns: true, runtimeWorkspaceRoots: [cwd] });
});

it("updates only changed roots before execution and forks with the active project instead of the draft", async () => {
  const { client, props } = setup();
  const activeThread = thread("thread-a", { environments: [environment([cwd])] });
  const { result, rerender } = renderHook((selected) => useThreadController({
    ...props, activeThread: selected, projectCwd: "E:/unrelated", getProjectFolders: folders,
  }), { initialProps: activeThread });
  await act(async () => { await result.current.openThread(activeThread.id); });
  await act(async () => { await Promise.all([result.current.ensureActiveThread(), result.current.ensureActiveThread()]); });
  expect(client.updateThreadSettings).toHaveBeenCalledExactlyOnceWith({ threadId: activeThread.id, environments: [environment(roots)] });
  rerender({ ...activeThread, environments: [environment(["d:\\资料", "c:/WORK/"])] });
  await act(async () => { await result.current.ensureActiveThread(); });
  expect(client.updateThreadSettings).toHaveBeenCalledOnce();
  await act(async () => { expect(await result.current.forkThread(activeThread.id)).toBe(true); });
  expect(client.forkThread).toHaveBeenCalledWith(expect.objectContaining({ threadId: activeThread.id, runtimeWorkspaceRoots: roots }));
});

it("keeps an unsent message out of a stale writable scope if Core rejects removal", async () => {
  const { client, props } = setup();
  const activeThread = thread("thread-a", { environments: [environment(roots)] });
  const { result } = renderHook(() => useThreadController({ ...props, activeThread, getProjectFolders: () => undefined }));
  await act(async () => { await result.current.openThread(activeThread.id); });
  client.updateThreadSettings.mockRejectedValueOnce(new Error("workspace update failed"));
  await act(async () => { expect(await result.current.send("edit")).toBe(false); });
  expect(client.startTurn).not.toHaveBeenCalled();
  expect(props.setError).toHaveBeenCalledWith("workspace update failed");
});

it("retains read-only side chat restrictions and resets a retained tab after detaching a source", async () => {
  const forkThread = vi.fn(async () => ({ thread: fakeThread(), ...sidePermissions }));
  const startTurn = vi.fn(async () => ({ turn: fakeTurn("completed") }));
  const client = { forkThread, startTurn } as unknown as AppServerClient;
  let sources: string[] | undefined = roots;
  const { result } = renderHook(() => useSideChat({
    clientRef: { current: client }, ensureConnected: async () => client, getProjectFolders: () => sources,
    mainThread: thread("main"), mainTurns: [fakeTurn("completed")], settings, markThreadRunning: vi.fn(), markThreadStopped: vi.fn(),
  }));
  await act(async () => { expect(await result.current.openChat()).toBe(true); });
  expect(forkThread).toHaveBeenCalledWith(expect.objectContaining({ cwd, permissions: ":read-only", approvalPolicy: "never", runtimeWorkspaceRoots: roots }));
  sources = undefined;
  act(() => result.current.setDraft("check"));
  await act(async () => { await result.current.sendDraft(); });
  expect(startTurn).toHaveBeenCalledWith(expect.objectContaining({ runtimeWorkspaceRoots: [cwd] }), undefined);
});

it("only browses cwd until the user searches, then queries all sources in one request", async () => {
  const readDirectory = vi.fn(async () => ({ entries: [] }));
  const fuzzyFileSearch = vi.fn(async () => ({ files: [] }));
  const client = { readDirectory, fuzzyFileSearch } as unknown as AppServerClient;
  const { result } = renderHook(() => useWorkspaceFiles(async () => client, cwd, folders));
  await result.current.searchFiles("");
  expect(readDirectory).toHaveBeenCalledExactlyOnceWith({ path: cwd });
  expect(fuzzyFileSearch).not.toHaveBeenCalled();
  await result.current.searchFiles("doc");
  expect(fuzzyFileSearch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    query: "doc", roots, cancellationToken: "xizhou-composer-file-search",
  }));
  await result.current.searchFiles("doc", "explorer");
  expect(fuzzyFileSearch).toHaveBeenLastCalledWith(expect.objectContaining({
    query: "doc", roots, cancellationToken: "xizhou-explorer-file-search",
  }));
});
