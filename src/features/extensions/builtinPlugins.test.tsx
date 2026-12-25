// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { classifySkills } from "../commands/skillCatalog";
import { refreshSelectedSkills } from "../commands/skillSelection";
import { ComposerMentionMenu } from "../composer/ComposerMentionMenu";
import { buildUserInput, extensionMentions } from "../runtime/sessionInput";
import { builtinPlugins } from "./builtinPlugins";

vi.mock("./builtinPluginDefinitions", async importOriginal => {
  const { builtinDefinitions } = await importOriginal<typeof import("./builtinPluginDefinitions")>();
  const officePlugin = builtinDefinitions[0];
  const notes = {
    ...officePlugin, name: "notes", label: "笔记", keyword: "笔记",
    guide: { ...officePlugin.guide, name: "write", title: "记录" },
    members: [{ ...officePlugin.members[0], name: "draft", owner: "writing", title: "草稿", aliases: "draft" }],
  };
  return { builtinDefinitions: [...builtinDefinitions, notes] };
});

afterEach(cleanup);
const id = "notes@xizhou-builtin";
const note = { pluginId: "writing@openai-primary-runtime", name: "writing:draft", path: "draft",
  scope: "user" as const, description: "draft", enabled: true };
const word = { ...note, pluginId: "documents@openai-primary-runtime", name: "documents", path: "word" };
const guide = { ...note, pluginId: id, name: "notes:write", path: "guide" };

it("groups exact runtime owners, preserves native IDs and removes only stale references", () => {
  const other = { ...note, pluginId: "writing@other", path: "other" };
  const { members } = classifySkills([note, word, other, guide], "home");
  expect(members.get(id)).toEqual([guide, note]);
  expect(members.get(other.pluginId)).toEqual([other]);
  expect(members.get("xizhou-office@xizhou-builtin")).toEqual([word]);
  const plugin = builtinPlugins.byId(id)!;
  const input = buildUserInput("", [], [plugin.reference, { name: note.name, path: note.path }]);
  expect(input.slice(1)).toEqual([
    { type: "mention", name: "notes", path: "plugin://" + id },
    { type: "skill", name: note.name, path: note.path },
  ]);
  const items = extensionMentions(input);
  expect(items[0]).toEqual({ type: "mention", name: "notes", path: "plugin://" + id, label: "笔记" });
  expect(refreshSelectedSkills(items, [guide, note])).toEqual(items);
  expect(refreshSelectedSkills(items, [word, note])).toEqual(items.slice(1));
  expect(refreshSelectedSkills(items, [word, guide, other])).toEqual([]);
});

it("expands and installs only the chosen group with two registered builtins", async () => {
  const install = vi.fn(async () => {});
  const choose = vi.fn();
  const props = {
    home: "home", scope: { cwd: "work" }, searchFiles: async () => [], listPackages: async () => [],
    listLocalPlugins: async () => [], listSkills: async () => [word, note], onFile: vi.fn(), onAttachments: vi.fn(),
    installBuiltinPlugin: install, onExtension: choose,
  };
  const view = render(<ComposerMentionMenu {...props} query="" />);
  fireEvent.click(await screen.findByRole("button", { name: "选择笔记技能" }));
  expect(screen.queryByText("Word 文档")).toBeNull();
  fireEvent.click(screen.getByText("草稿"));
  expect(choose).toHaveBeenCalledExactlyOnceWith({ name: note.name, path: note.path, label: "草稿" });
  expect(install).not.toHaveBeenCalled();
  view.rerender(<ComposerMentionMenu {...props} query="笔记" />);
  fireEvent.click(screen.getByText("笔记"));
  fireEvent.click(screen.getByText("安装并引用笔记"));
  await waitFor(() => expect(choose).toHaveBeenLastCalledWith(builtinPlugins.byId(id)!.reference));
  expect(install).toHaveBeenCalledExactlyOnceWith("home", id);
});
