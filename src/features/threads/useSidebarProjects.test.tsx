// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import { afterEach, expect, it, vi } from "vitest";
import { thread } from "../runtime/threadControllerFixtures";
import { project, projectClient } from "./projectFixtures";
import { useSidebarProjects } from "./useSidebarProjects";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); vi.resetAllMocks(); });

it("promotes a local project once and keeps its old history, position and pin across primary changes", async () => {
  const client = projectClient();
  const key = "codex-shell.sidebar-projects:home";
  localStorage.setItem(key, JSON.stringify({ added: ["d:/main"], removed: [],
    configured: [{ name: "发布", folders: ["D:/main", "E:/notes"] }] }));
  const { result, unmount } = renderHook(() => useSidebarProjects("home", client));
  await act(async () => {
    result.current.move("D:/main", "D:/other", false, ["D:/other", "D:/main"]);
    result.current.togglePin("D:/main");
    await result.current.configure("d:/main", "发布", ["E:/notes", "D:/main"]);
  });
  expect(result.current.order).toEqual(["id:1", "d:/other"]);
  expect(result.current.pinned).toEqual(["id:1"]);
  expect(result.current.index.get("d:/main")?.name).toBe("发布");
  act(() => result.current.remove("id:1"));
  expect(result.current.removed).toEqual(["id:1", "e:/notes", "d:/main"]);
  unmount();
  const next = renderHook(() => useSidebarProjects("home", client));
  await waitFor(() => expect(next.result.current.index.has("id:1")).toBe(true));
  await act(async () => { expect(await next.result.current.select("D:/MAIN")).toBe("1"); });
  expect(next.result.current.added).toEqual(["id:1"]);
  expect(next.result.current.removed).toEqual([]);
  await act(async () => { await next.result.current.configure("id:1", "", ["D:/main"]); });
  expect(next.result.current.index.has("e:/notes")).toBe(false);
  expect(next.result.current.pinned).toEqual(["id:1"]);
  expect(client.createProject).toHaveBeenCalledOnce();
  expect(client.updateProject).toHaveBeenCalledOnce();
  expect(next.result.current.error).toBe("");
});

it("accepts shared sources, deduplicates within a project and never lends another project's roots", async () => {
  const client = projectClient([project("a", "wave", ["D:/main", "D:/private"])]);
  const { result } = renderHook(() => useSidebarProjects("home", client));
  await waitFor(() => expect(result.current.index.has("id:a")).toBe(true));
  await act(async () => {
    await result.current.configure("e:/stats", "网关消费展示", ["D:/main", "d:/MAIN/", "E:/stats"]);
  });
  expect(result.current.added).toEqual(["id:a", "id:2"]);
  const resolve = result.current.getProjectFolders;
  expect(resolve("D:/main", "a")).toEqual(["D:/main", "D:/private"]);
  expect(resolve("D:/main", "2")).toEqual(["D:/main", "E:/stats"]);
  expect(resolve("D:/main", "missing")).toBeUndefined();
  expect(resolve("D:/main")).toBeUndefined();
  expect(resolve("E:/stats")).toEqual(["D:/main", "E:/stats"]);
  act(() => { result.current.togglePin("id:2"); result.current.remove("id:2"); });
  expect(result.current.added).toEqual(["id:a"]);
  expect(result.current.removed).toEqual(["id:2", "e:/stats"]);
  vi.mocked(open).mockResolvedValue("D:/main");
  await act(async () => { await result.current.add(); });
  expect(result.current.added).toEqual(["id:a", "id:2"]);
  await act(async () => { await result.current.configure("id:2", "网关消费展示", ["E:/stats", "E:/new"]); });
  expect(resolve("D:/main", "2")).toBeUndefined();
  expect(resolve("D:/main", "a")).toEqual(["D:/main", "D:/private"]);
  expect(result.current.pinned).toEqual(["id:2"]);
});

it("creates a distinct project on repeated add and leaves existing sources untouched on failed save", async () => {
  const client = projectClient([project("1", "wave", ["D:/wave"])]);
  const { result } = renderHook(() => useSidebarProjects("home", client));
  await waitFor(() => expect(result.current.index.has("id:1")).toBe(true));
  vi.mocked(open).mockResolvedValue("D:/wave");
  await act(async () => { await result.current.add(); });
  expect(result.current.index.get("id:2")?.name).toBe("wave (2)");
  client.updateProject.mockRejectedValueOnce(new Error("写入失败"));
  await act(async () => { await result.current.configure("id:1", "wave", ["D:/changed"]); });
  expect(result.current.error).toContain("写入失败");
  expect(result.current.index.get("id:1")?.folders).toEqual(["D:/wave"]);
});

it("persists pins without altering manual order and rejects cross-pin moves", () => {
  const { result, unmount } = renderHook(() => useSidebarProjects("pins"));
  act(() => result.current.move("d:/b", "d:/a", false, ["d:/a", "d:/b"]));
  act(() => result.current.togglePin("D:/A"));
  act(() => result.current.move("d:/a", "d:/b", false, ["d:/a", "d:/b"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => { result.current.remove("d:/a"); result.current.enroll("d:/a"); });
  expect(result.current.pinned).toEqual(["d:/a"]);
  unmount();
  const next = renderHook(() => useSidebarProjects("pins"));
  expect(next.result.current.pinned).toEqual(["d:/a"]);
  act(() => next.result.current.togglePin("d:/a"));
  expect(next.result.current.pinned).toEqual([]);
  expect(next.result.current.order).toEqual(["d:/b", "d:/a"]);
});

it("persists project order across scopes, membership changes and remount", () => {
  const { result, rerender, unmount } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "C:/CS" } });
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => { result.current.remove("D:/b"); result.current.enroll("D:/b"); });
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => result.current.move("D:/c", "D:/a", false, ["D:/a", "D:/c"]));
  expect(result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
  rerender({ scope: "other" }); expect(result.current.order).toEqual([]);
  rerender({ scope: "c:\\cs" }); expect(result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
  unmount();
  expect(renderHook(() => useSidebarProjects("C:/CS")).result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
});

it("does not change order for invalid/removed targets, failed writes, corrupt data or capacity", () => {
  const { result, unmount } = renderHook(() => useSidebarProjects("cs"));
  act(() => result.current.move("D:/a", "D:/missing", false, ["D:/a"]));
  expect(localStorage.length).toBe(0);
  act(() => result.current.remove("D:/b"));
  act(() => result.current.move("D:/a", "D:/b", false, ["D:/a", "D:/b"]));
  expect(result.current.order).toEqual([]);
  act(() => result.current.enroll("D:/b"));
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  const storage = localStorage;
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.getItem(key), setItem: () => { throw new Error("quota"); } });
  act(() => result.current.move("D:/a", "D:/b", false, ["D:/b", "D:/a"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  expect(result.current.error).toContain("无法保存"); vi.unstubAllGlobals(); unmount();
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: [], added: [], order: null }));
  const corrupt = renderHook(() => useSidebarProjects("cs"));
  act(() => corrupt.result.current.move("D:/a", "D:/b", false, ["D:/a", "D:/b"]));
  expect(corrupt.result.current.error).toContain("无法读取"); corrupt.unmount();
  const saved = Array.from({ length: 1000 }, (_, i) => `d:/p${i}`);
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: [], added: [], order: saved }));
  const full = renderHook(() => useSidebarProjects("cs"));
  act(() => full.result.current.move("D:/new", "D:/p0", false, ["D:/p0", "D:/new"]));
  expect(full.result.current.order).toEqual(saved);
  expect(full.result.current.error).toContain("上限");
});

it("keeps loaded membership and order if storage becomes unreadable", () => {
  const key = "codex-shell.sidebar-projects:cs";
  const saved = { removed: ["d:/hidden"], added: ["d:/new"], order: ["d:/b", "d:/a"] };
  localStorage.setItem(key, JSON.stringify(saved));
  const { result } = renderHook(() => useSidebarProjects("cs"));
  localStorage.setItem(key, "{");
  act(() => result.current.move("d:/a", "d:/b", false, saved.order));
  expect(result.current).toMatchObject(saved);
  act(() => { expect(result.current.remove("d:/new")).toBe(false); });
  expect(result.current).toMatchObject(saved);
  expect(result.current.error).toContain("无法读取");
  expect(localStorage.getItem(key)).toBe("{");
});

it("migrates hidden paths and restores membership only through explicit adding", async () => {
  localStorage.setItem("codex-shell.hidden-projects:c:/cs", '["D:/OKR"]');
  const { result, rerender } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "C:/CS" } });
  expect(result.current.removed).toEqual(["d:/okr"]);
  vi.mocked(open).mockResolvedValue("D:\\OKR\\");
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual([]);
  expect(result.current.added).toEqual(["d:/okr"]);
  act(() => { result.current.remove("D:/OKR"); });
  expect(result.current.added).toEqual([]);
  rerender({ scope: "other" });
  expect(result.current.removed).toEqual([]);
  rerender({ scope: "c:\\cs" });
  expect(result.current.removed).toEqual(["d:/okr"]);
});

it("keeps membership on cancellation, failure and storage errors", async () => {
  const { result } = renderHook(() => useSidebarProjects("cs"));
  act(() => { result.current.remove("D:/work"); });
  vi.mocked(open).mockResolvedValue(null);
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual(["d:/work"]);
  vi.mocked(open).mockRejectedValue(new Error("dialog failed"));
  await act(async () => { await result.current.add(); });
  expect(result.current.error).toContain("选择器");
  vi.stubGlobal("localStorage", { getItem: () => '{"removed":["d:/work"],"added":[]}', setItem: () => { throw new Error("quota"); } });
  vi.mocked(open).mockResolvedValue("D:/work");
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual(["d:/work"]);
  expect(result.current.error).toContain("无法保存");
});

it("rejects corrupt storage without overwriting it and enforces capacity", () => {
  localStorage.setItem("codex-shell.sidebar-projects:cs", "{");
  const { result, unmount } = renderHook(() => useSidebarProjects("cs"));
  act(() => { expect(result.current.remove("D:/work")).toBe(false); });
  expect(localStorage.getItem("codex-shell.sidebar-projects:cs")).toBe("{");
  expect(result.current.error).toContain("无法读取");
  unmount();
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: Array.from({ length: 1000 }, (_, i) => `d:/p${i}`), added: [] }));
  const next = renderHook(() => useSidebarProjects("cs"));
  act(() => { expect(next.result.current.remove("D:/new")).toBe(false); });
  expect(next.result.current.removed).toHaveLength(1000);
});

it("ignores late picker results after scope change or unmount and blocks double opens", async () => {
  let resolve!: (path: string) => void;
  vi.mocked(open).mockImplementation(() => new Promise<string>(done => { resolve = done; }));
  const { result, rerender, unmount } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "first" } });
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.add(); void result.current.add(); });
  expect(open).toHaveBeenCalledTimes(1);
  rerender({ scope: "second" });
  rerender({ scope: "first" });
  await act(async () => { resolve("D:/late"); expect(await pending).toBe(false); });
  expect(result.current.added).toEqual([]);
  act(() => { pending = result.current.add(); });
  unmount();
  await act(async () => { resolve("D:/late"); expect(await pending).toBe(false); });
  expect(localStorage.length).toBe(0);
});

it("merges picker completion with intervening removals", async () => {
  let resolve!: (path: string) => void;
  vi.mocked(open).mockImplementation(() => new Promise<string>(done => { resolve = done; }));
  const { result } = renderHook(() => useSidebarProjects("cs"));
  let pending!: Promise<boolean>;
  act(() => { pending = result.current.add(); });
  act(() => { result.current.remove("D:/other"); });
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  await act(async () => { resolve("D:/new"); expect(await pending).toBe(true); });
  expect(result.current.removed).toEqual(["d:/other"]);
  expect(result.current.added).toEqual(["d:/new"]);
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
});

it("shares in-flight promotion and ignores a late reply after leaving its home", async () => {
  const client = projectClient();
  let finish!: () => void;
  client.createProject.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ project: project("a", "wave", ["D:/wave"]) });
  }));
  const { result, rerender } = renderHook(home => useSidebarProjects(home, client), { initialProps: "one" });
  const first = result.current.select("D:/wave");
  const second = result.current.select("d:/WAVE");
  expect(client.createProject).toHaveBeenCalledOnce();
  rerender("two");
  await act(async () => { finish(); await Promise.all([first, second]); });
  expect(result.current.index.size).toBe(0);
  expect(localStorage.length).toBe(0);
});

it("offers a history-only folder separately from the project that just added it as a source", async () => {
  const client = projectClient([project("stats", "统计", ["D:/stats", "D:/wave"])]);
  const { result } = renderHook(() => useSidebarProjects("home", client));
  await waitFor(() => expect(result.current.index.has("id:stats")).toBe(true));
  const history = [thread("old", { cwd: "D:/wave" })];
  const choices = result.current.choices("D:/wave", history);
  expect(choices.map(item => item.key)).toEqual(["id:stats", "d:/wave"]);
  await act(async () => { await result.current.select("D:/wave", "d:/wave"); });
  expect(result.current.index.get("d:/wave")?.folders).toEqual(["D:/wave"]);
  expect(result.current.index.get("id:stats")?.folders).toEqual(["D:/stats", "D:/wave"]);
});
