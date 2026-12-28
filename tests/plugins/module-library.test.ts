// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { installChecklist, loadLibrary, readChecklist, saveLibrary, type Checklist, type ModuleLibrary } from "../../src/plugins/moduleLibrary";

const spec = readFileSync("docs/examples/release-check.json", "utf8");
const example: Checklist = JSON.parse(spec);
const file = (input: unknown) => new File([JSON.stringify(input)], "checklist.json");
const empty: ModuleLibrary = { pinned: ["pet"], personal: [] };

afterEach(() => localStorage.clear());

it("installs the published example and keeps progress by item ID through reorder, removal and a second upgrade", async () => {
  const checklist = await readChecklist(file(example));
  const first = installChecklist(empty, checklist);
  first.personal[0].checked = ["changes", "restore"];
  const v2 = { ...checklist, version: 2, items: [{ id: "new", text: "新增" }, checklist.items[0]] };
  const second = installChecklist(first, v2);
  expect(second.personal[0]).toEqual({ current: v2, previous: checklist, checked: ["changes", "restore"] });
  expect(() => installChecklist(second, v2)).toThrow("更新的版本");
  expect(() => installChecklist(second, example)).toThrow("更新的版本");
  const third = installChecklist(second, { ...v2, version: 3 });
  saveLibrary(third);
  const restored = loadLibrary([]);
  expect(restored.library).toEqual(third);
  expect(restored.library.personal[0].previous).toEqual(v2);
  expect(restored.library.personal[0].checked).toEqual(["changes"]);
  expect(JSON.stringify(restored)).not.toContain("restore");
});

it.each([
  { format: 2 }, { type: "external" }, { script: "invoke" }, { name: " " },
  { id: "local:pet" }, { version: 0 }, { items: [] },
  { items: [example.items[0], example.items[0]] },
  { items: [{ id: "task", text: "example", command: "run" }] },
  { items: [{ id: "task", text: "x".repeat(241) }] },
])("rejects unsupported data without touching an existing installation %j", async overrides => {
  saveLibrary(installChecklist(empty, example));
  await expect(readChecklist(file({ ...example, ...overrides }))).rejects.toThrow();
  expect(loadLibrary([]).library.personal[0].current).toEqual(example);
});

it("bounds disk reads, number of modules and local storage with room for recovery", async () => {
  await expect(readChecklist(file("a".repeat(33000)))).rejects.toThrow("32 KiB");
  await expect(readChecklist(new File(["{"], "bad.json"))).rejects.toThrow("JSON");
  let full = empty;
  for (let i = 0; i < 24; i++) full = installChecklist(full, { ...example, id: "list-" + i });
  saveLibrary(full);
  expect(() => installChecklist(full, example)).toThrow("24");
  const items = Array.from({ length: 100 }, (_, n) => ({ id: "id-" + n, text: "a".repeat(200) }));
  expect(() => saveLibrary({ ...full, personal: full.personal.map(m => ({
    ...m, current: { ...m.current, items },
  })) })).toThrow("容量");
  expect(loadLibrary([]).library).toEqual(full);
});
