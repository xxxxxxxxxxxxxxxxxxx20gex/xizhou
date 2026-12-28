// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { PluginAssistant } from "../commands/PluginAssistant";
import { SkillManagementPage } from "../commands/SkillManagementPage";
import { SkillPicker } from "../commands/SkillPicker";
import { memberKey, readGroups, saveGroups, skillMember, type PluginGroup } from "./pluginGroups";
import { packageId, scopeKey, writeRule } from "./pluginPolicy";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const home = "C:/fixture";
const local: SkillMetadata = {
  name: "shared", description: "用户技能", scope: "user", path: home + "/skills/local/SKILL.md", enabled: true, pluginId: null,
};
const packaged = { ...local, path: home + "/plugins/skills/shared/SKILL.md", pluginId: "shared@fixture" };
const disabled = { ...local, name: "off", path: "C:/fixture/skills/off/SKILL.md", enabled: false };
const props = {
  modules: { pages: [], library: { pinned: [], personal: [] }, error: "", reload: vi.fn(), save: vi.fn() },
  onOpenModule: vi.fn(), catalog: { listPackages: async () => [], manage: vi.fn(), scope: {} },
  codexHome: home, revision: 0, onClose: vi.fn(), loadSkills: async () => [local, packaged, disabled],
};
const mcp = { revision: 0, onChanged: vi.fn(), loadServers: vi.fn(), loginServer: vi.fn(), reloadServers: vi.fn(), readResource: vi.fn(), writeConfig: vi.fn() };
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
  render(<SkillManagementPage {...props} setEnabled={setEnabled} onChanged={vi.fn()} mcp={{ ...mcp, readConfig }} />);
  fireEvent.click(screen.getByRole("tab", { name: "个人" }));
  await screen.findByText("shared@fixture");
  expect(screen.queryByRole("switch")).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "技能" }));
  fireEvent.click(screen.getByRole("tab", { name: "个人" }));
  expect(screen.getAllByRole("switch", { name: "shared 启用状态" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: "插件包" }));
  expect(readConfig).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "系统内置" }));
  fireEvent.click(screen.getByRole("button", { name: "添加" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "新建组合" }));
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
  fireEvent.click(screen.getByRole("tab", { name: "技能" }));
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

it("uses the current package policy for both individual skills and group members", async () => {
  const owned = { ...packaged, name: "shared:find", pluginId: packageId("shared") };
  const scope = { cwd: "C:/work", threadId: "one" };
  writeRule(home, "shared", scopeKey({ cwd: scope.cwd }), "off");
  writeRule(home, "shared", scopeKey({ threadId: "two" }), "auto");
  saveGroups(home, [], [{ ...group, members: [skillMember(local), skillMember(owned)] }]);
  const onToggle = vi.fn();
  const picker = { ...props, loadSkills: async () => [local, owned], selected: [], onToggle };
  const view = render(<SkillPicker {...picker} scope={scope} />);
  await screen.findByRole("button", { name: /Shared 组合/ });
  expect(screen.queryByText(owned.name)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Shared 组合 · 1\/2/ }));
  expect(onToggle).toHaveBeenCalledOnce();
  expect(onToggle).toHaveBeenCalledWith({ name: local.name, path: local.path });
  view.rerender(<SkillPicker {...picker} scope={{ ...scope, threadId: "two" }} />);
  await screen.findByText(owned.name);
  screen.getByRole("button", { name: /Shared 组合 · 2\/2/ });
});

it("manages an installed service directly and resets consent when reopening an update", async () => {
  const installed = { name:"docs", source:"C:/demo", version:"1", digest:"old", skills:[], resources:0, mcpServers:["old"] };
  const candidate = { package:{ ...installed, version:"2", digest:"new", mcpServers:["lookup"] },
    marketplacePath:"C:/preview", services:{ lookup:{command:"node",args:["demo.js"]} } };
  const extensions = {
    listLocalPlugins: vi.fn(),
    listPackages: async () => [installed], readMcpConfig:vi.fn(), writeMcpConfig:vi.fn(),
    readSkillContent:vi.fn(), changePackage:vi.fn(),
  };
  const session = { codexHome: home, listSkills:props.loadSkills, extensions, extensionsChanged:vi.fn() };
  const ask = vi.fn();
  const preview = vi.mocked(invoke);
  render(<PluginAssistant session={session} onClose={vi.fn()} initial={installed} ask={ask} />);
  preview.mockResolvedValueOnce({ ...candidate, package:installed });
  fireEvent.click(screen.getByText("检查更新"));
  await screen.findByText("已是当前版本。");
  for (let attempt = 0; attempt < 2; attempt++) {
    preview.mockResolvedValueOnce(candidate);
    fireEvent.click(screen.getByText("检查更新"));
    const submit = await screen.findByText("确认更新");
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/demo\.js/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(submit.hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByText("取消"));
    await screen.findByText("检查更新");
  }
  fireEvent.click(screen.getByText("卸载"));
  expect(screen.getByText(/撤销 old/)).toBeTruthy();
  expect(extensions.changePackage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("确认卸载"));
  await screen.findByText("卸载成功。");
  expect(extensions.changePackage).toHaveBeenCalledWith(home,{ previous:installed });
  expect(ask).not.toHaveBeenCalled();
});

it("keeps package queries usable without an editable MCP layer and reports missing member data", async () => {
  const extensions = {
    listLocalPlugins: vi.fn(),
    listPackages: async () => [{ name: "docs", version: "1", source: "C:/docs", digest: "test", skills: ["find"], resources: 0 }],
    readMcpConfig: vi.fn().mockRejectedValue(Error("未找到栖舟用户配置层")),
    writeMcpConfig: vi.fn(), readSkillContent: vi.fn(), changePackage: vi.fn(),
  };
  const session = { codexHome: home, listSkills: props.loadSkills, extensions, extensionsChanged: vi.fn() };
  render(<PluginAssistant session={session} onClose={vi.fn()} initial="查看插件和成员" ask={async ({ tools }) => {
    const list = tools[0];
    const packages = JSON.parse(list.call({ kind: "packages" }));
    const members = list.call({ kind: "members" });
    return packages[0].name + " · " + members;
  }} />);
  fireEvent.click(screen.getByText("询问 AI"));
  const result = await screen.findByRole("status");
  expect(result.textContent).toContain("docs · ");
  expect(result.textContent).toContain("shared");
  expect(result.textContent).toContain("MCP");
  expect(result.textContent).not.toContain("未找到栖舟用户配置层");
  expect(screen.getByRole("alert").textContent).toContain("未能读取MCP");
  expect(extensions.writeMcpConfig).not.toHaveBeenCalled();
  expect(extensions.changePackage).not.toHaveBeenCalled();
});

it("keeps independent and unrelated skills selectable when package rules cannot be read", async () => {
  writeRule(home, "shared", "global", "always");
  const key = localStorage.key(0)!;
  localStorage.setItem(key, "{");
  const owned = { ...packaged, name: "shared:find", path: "C:/other/find", pluginId: packageId("shared") };
  render(<SkillPicker {...props} loadSkills={async () => [local, packaged, owned]} selected={[]} onToggle={vi.fn()} />);
  expect((await screen.findByRole("alert")).textContent).toContain("插件选择设置损坏");
  expect(screen.queryByText(owned.name)).toBeNull();
  expect(screen.getAllByText(local.name)).toHaveLength(2);
  expect(localStorage.getItem(key)).toBe("{");
});

it("retains an unavailable reference and the edited name when saving fails, then retries", async () => {
  saveGroups(home, [], [group]);
  render(<SkillManagementPage {...props} setEnabled={vi.fn()} onChanged={vi.fn()}
    mcp={{ ...mcp, readConfig: async () => { throw new Error("离线"); } }} />);
  fireEvent.click(screen.getByRole("tab", { name: "个人" }));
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
