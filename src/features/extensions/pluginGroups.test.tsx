// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { SkillManagementPage } from "../commands/SkillManagementPage";
import { SkillPicker } from "../commands/SkillPicker";
import { memberKey, readGroups, saveGroups, skillMember, type PluginGroup } from "./pluginGroups";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const home = "C:/fixture";
const local: SkillMetadata = {
  name: "shared", description: "用户技能", scope: "user", path: home + "/skills/local/SKILL.md", enabled: true, pluginId: null,
};
const packaged = { ...local, path: home + "/plugins/skills/shared/SKILL.md", pluginId: "shared@fixture" };
const disabled = { ...local, name: "off", path: "C:/fixture/skills/off/SKILL.md", enabled: false };
const props = { catalog: { listPackages: async () => [], manage: vi.fn(), mcp: vi.fn(), scope: {} }, codexHome: home, revision: 0, onClose: vi.fn(), loadSkills: async () => [local, packaged, disabled] };
const group: PluginGroup = { id: "a", name: "Shared", members: [skillMember(local), { type: "mcp", name: "docs" }] };

it("separates data roots and rejects conflicts, corrupt records and stale writes", () => {
  saveGroups(home, [], [group]);
  expect(readGroups("\\\\?\\C:\\FIXTURE\\").groups).toEqual([group]);
  expect(readGroups("D:/fixture").groups).toEqual([]);
  expect(() => saveGroups(home, [], [])).toThrow("变更");
  expect(() => saveGroups(home, [group], [group, { ...group, name: " shared ", id: "b" }])).toThrow("同名");
  expect(() => saveGroups(home, [group], [{ ...group, members: [...group.members, skillMember(local)] }])).toThrow("重复");
  expect(readGroups(home).groups).toEqual([group]);
  const key = localStorage.key(0)!;
  localStorage.setItem(key, "{");
  expect(() => saveGroups(home, [], [])).toThrow("保留");
  expect(localStorage.getItem(key)).toBe("{");
});

it("stores only references and deletes just the chosen group without changing configuration", async () => {
  const setEnabled = vi.fn();
  const readConfig = vi.fn(async () => ({ version: "v", servers: { docs: { enabled: false, command: "not-for-storage" } } }));
  saveGroups(home, [], [group]);
  render(<SkillManagementPage {...props} setEnabled={setEnabled} onChanged={vi.fn()} readConfig={readConfig} />);
  await screen.findByText(/shared@fixture · 用户技能/);
  expect(screen.getAllByRole("switch", { name: "shared 启用状态" })).toHaveLength(1);
  expect(readConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "新建组合" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("组合名称"), { target: { value: "联合" } });
  fireEvent.click(dialog.getByRole("checkbox", { name: /skills\/local/ }));
  fireEvent.click(await dialog.findByRole("checkbox", { name: /docs/ }));
  fireEvent.click(dialog.getByRole("button", { name: /保存/ }));
  const groups = readGroups(home).groups;
  expect(groups).toHaveLength(2);
  expect(groups[1].members).toEqual(group.members);
  expect(JSON.stringify(groups)).not.toContain("not-for-storage");
  fireEvent.click(await screen.findByRole("button", { name: "编辑组合 联合" }));
  fireEvent.click(await screen.findByRole("button", { name: "删除组合" }));
  fireEvent.click(screen.getByText("确认删除"));
  expect(readGroups(home).groups).toEqual([group]);
  expect(setEnabled).not.toHaveBeenCalled();
  expect(screen.getByRole("switch", { name: "off 启用状态" }).getAttribute("aria-checked")).toBe("false");
});

it("attaches only currently enabled and unselected exact identities even with duplicate names", async () => {
  const onToggle = vi.fn();
  expect(memberKey(skillMember(local))).not.toEqual(memberKey(skillMember({ ...local, pluginId: "other" })));
  const missing = { ...local, path: "C:/elsewhere/SKILL.md" };
  saveGroups(home, [], [{ ...group, members: [...group.members, skillMember(packaged), skillMember(disabled), skillMember(missing)] }]);
  render(<SkillPicker {...props} selected={[local]} onToggle={onToggle} />);
  fireEvent.click(await screen.findByRole("button", { name: /Shared 组合/ }));
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onToggle).toHaveBeenCalledWith({ name: packaged.name, path: packaged.path });
});

it("retains an unavailable reference and the edited name when saving fails, then retries", async () => {
  saveGroups(home, [], [group]);
  render(<SkillManagementPage {...props} setEnabled={vi.fn()} onChanged={vi.fn()}
    readConfig={async () => { throw new Error("离线"); }} />);
  fireEvent.click(await screen.findByRole("button", { name: "编辑组合 Shared" }));
  await screen.findByText(/无法读取 MCP 配置/);
  const input = screen.getByLabelText("组合名称") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "更新名称" } });
  const storage = localStorage;
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.getItem(key), setItem: () => { throw new Error("存储已满"); } });
  fireEvent.click(screen.getByRole("button", { name: /保存/ }));
  await screen.findByText("存储已满");
  expect(input.value).toBe("更新名称");
  expect(readGroups(home).groups).toEqual([group]);
  vi.unstubAllGlobals();
  fireEvent.click(screen.getByRole("button", { name: /保存/ }));
  expect(readGroups(home).groups).toEqual([{ ...group, name: "更新名称" }]);
});
