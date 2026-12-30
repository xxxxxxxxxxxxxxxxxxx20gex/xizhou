import { expect, it } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { indexProjects, LEGACY_ROOTS, projectFolders } from "./projectIndex";
import { project } from "./projectFixtures";
import { historyGroupKey, historyGroups, visibleMainThread } from "./historyGroups";
import { PINNED_THREAD_SECTION_ID } from "../runtime/threadSection";

const thread = (id: string, cwd: string) => ({ id, cwd, section: null } as Thread);

it("keeps pinning and folder order separate from recent activity", () => {
  const a = thread("a", "D:/a"), b = thread("b", "D:/b"), c = thread("c", "D:/a");
  const ordinary = thread("o", "C:/default/2026-12-10");
  const pin = { ...thread("p", "D:/a"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread;
  const baseline = [pin, a, ordinary, b, c];
  const groups = historyGroups([pin, c, a, ordinary, b], baseline, new Set(["c:/default"]), ["D:/empty"], ["d:/b", "d:/empty", "d:/a"]);
  expect(groups.folders.map(g => g.path)).toEqual(["D:/b", "D:/empty", "D:/a"]);
  expect(groups.folders[2].threads.map(t => t.id)).toEqual(["c", "a"]);
  expect(groups.pinned).toEqual([pin]);
  expect(groups.recent).toEqual([a, ordinary, b, c]);
  expect(historyGroups([b,a], [b,a], undefined, [], ["d:/a", "d:/b"]).folders.map(g => g.path)).toEqual(["D:/a", "D:/b"]);
});

it("combines only default-root daily directories and keeps custom date-named projects", () => {
  const root = "C:/Users/Test/Documents/Codex-Shell";
  const a = thread("a", `${root}/2026-12-10`), b = thread("b", "c:\\users\\test\\documents\\codex-shell\\2026-12-09\\");
  const c = thread("c", "D:/work/2026-12-10"), nested = thread("nested", `${root}/2026-12-10/app`);
  const roots = new Set([root.toLowerCase()]);
  const groups = historyGroups([b, a, c, nested], [a, c, b, nested], roots);
  expect(groups.folders.map(g => [g.label, g.threads])).toEqual([["2026-12-10", [c]], ["app", [nested]]]);
  expect(groups.ordinary).toEqual([b, a]);
  expect(groups.recent).toEqual([b, c, a, nested]);
  expect(historyGroupKey(a)).not.toBe("ordinary");
  expect(historyGroupKey(thread("x", `${root}-other/2026-12-10`), roots)).not.toBe("ordinary");
  expect(historyGroupKey({ ...a, section: { id: PINNED_THREAD_SECTION_ID } } as Thread, roots)).toBe("pinned");
});

it("keeps selected projects visible when their root is also used for daily workspaces", () => {
  const roots = new Set(["c:/default", "d:/work", "e:/older"]);
  const rows = [thread("a", "C:/default/2026-12-10"), thread("b", "\\\\?\\D:\\Work\\2026-12-16"), thread("c", "E:/older/2026-12-09"), thread("d", "D:/work")];
  const groups = historyGroups(rows, rows, roots, ["D:/work"]);
  expect(groups.folders.map(g => [g.path, g.threads.map(t => t.id)])).toEqual([["D:/work", ["d"]]]);
  expect(groups.ordinary.map(t => t.id)).toEqual(["a", "b", "c"]);
});

it("groups Windows path variants without merging different projects or POSIX case", () => {
  expect(historyGroupKey(thread("a", "\\\\?\\C:\\Work\\App\\"))).toBe(historyGroupKey(thread("b", "c:/work/app")));
  expect(historyGroupKey(thread("a", "\\\\?\\UNC\\host\\share"))).toBe(historyGroupKey(thread("b", "\\\\HOST\\share\\")));
  expect(historyGroupKey(thread("a", "/Work/App"))).not.toBe(historyGroupKey(thread("b", "/work/app")));
  expect(historyGroupKey(thread("a", "C:/a"))).not.toBe(historyGroupKey(thread("b", "D:/a")));
});

it("keeps project order independent from manual order and distinguishes duplicate names", () => {
  const a = thread("a", "C:/work/app"), b = thread("b", "D:/work/app"), c = thread("c", "C:/work/app");
  const groups = historyGroups([b, c, a], [a, b, c]).folders;
  expect(groups.map(group => group.label)).toEqual(["C:/work/app", "D:/work/app"]);
  expect(groups.map(group => group.threads.map(item => item.id))).toEqual([["c", "a"], ["b"]]);
});

it("groups exact sources by their primary folder without rewriting working directories", () => {
  const project = { name: "交付", folders: ["D:/work", "E:/notes"] };
  const index = new Map([["d:/work", project], ["e:/notes", project]]);
  const rows = [thread("1", "e:/NOTES"), thread("2", "D:/work"), thread("3", "E:/notes/sub")];
  const groups = historyGroups(rows, rows, undefined, ["d:/work"], [], [], index);
  expect(groups.folders).toEqual([
    { key: "d:/work", label: "交付", path: "D:/work", threads: rows.slice(0, 2) },
    { key: "e:/notes/sub", label: "sub", path: "E:/notes/sub", threads: [rows[2]] },
  ]);
  expect(groups.folders[0].threads[0].cwd).toBe("e:/NOTES");
});

it("keeps pinned sessions out of recent activity and handles root directories", () => {
  const a = thread("a", "C:/"), b = { ...thread("b", "D:/app"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread;
  const groups = historyGroups([b, a], [a, b]);
  expect(groups.folders.map(group => group.label)).toEqual(["C:"]);
  expect(groups.folders[0].path).toBe("C:/");
  expect(groups.pinned).toEqual([b]);
  expect(groups.recent).toEqual([a]);
  expect(historyGroups([], [])).toMatchObject({ folders: [], recent: [], pinned: [] });
});

it("groups by ID through a primary change and never exposes hidden project sessions in another group", () => {
  const index = indexProjects([], [
    project("a", "wave", ["D:/shared", "D:/a"], { [LEGACY_ROOTS]: '["D:/shared"]' }),
    project("b", "展示", ["D:/shared", "D:/b"]),
  ]);
  const rows = [
    { ...thread("1", "D:/shared"), projectId: "a" },
    { ...thread("2", "D:/shared"), projectId: "b" },
    { ...thread("3", "D:/old"), projectId: "b" },
    thread("legacy", "D:/SHARED"),
  ];
  const grouped = historyGroups(rows, rows, undefined, ["id:a", "id:b"], [], ["id:b"], index);
  expect(grouped.folders.map(group => [group.key, group.label, group.threads.map(row => row.id)])).toEqual([
    ["id:b", "展示", ["2", "3"]], ["id:a", "wave", ["1", "legacy"]],
  ]);
  const hidden = ["id:a", "d:/shared"];
  expect(rows.filter(row => visibleMainThread(row, hidden)).map(row => row.id)).toEqual(["2", "3"]);
});

it("keeps ambiguous unassigned history local to its cwd, independent of catalog order", () => {
  const old = { [LEGACY_ROOTS]: '["D:/shared"]' };
  const first = project("a", "wave", ["D:/shared", "D:/a"], old);
  const second = project("b", "统计", ["d:/SHARED", "E:/reports"], old);
  const row = thread("old", "D:/shared");
  for (const data of [[first, second], [second, first]]) {
    const index = indexProjects([], data);
    expect(historyGroupKey(row, undefined, index)).toBe("project:d:/shared");
    expect(projectFolders(index, row.cwd)).toBeUndefined();
    expect(projectFolders(index, row.cwd, "a")).toEqual(["D:/shared", "D:/a"]);
  }
});
