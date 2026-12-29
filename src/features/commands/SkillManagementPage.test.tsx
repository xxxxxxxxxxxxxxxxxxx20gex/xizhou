// @vitest-environment happy-dom
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useState, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SkillMetadata } from "../../generated/app-server/v2/SkillMetadata";
import { SkillManagementPage as Page } from "./SkillManagementPage";
import { SkillPicker } from "./SkillPicker";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
beforeEach(() => { vi.mocked(invoke).mockResolvedValue({}); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const path = "C:/cs-home/skills/project-management-docs/SKILL.md";
function SkillManagementPage({ onChanged, ...props }: Omit<ComponentProps<typeof Page>, "onChanged" | "revision"> & { onChanged?: () => void }) {
  const [revision, setRevision] = useState(0);
  return <Page {...props} revision={revision} onChanged={() => { onChanged?.(); setRevision(value => value + 1); }} />;
}

function metadata(displayName: string, shortDescription = `已安装的${displayName}技能`) {
  return { displayName, shortDescription, iconSmallUrl: null, iconLargeUrl: null };
}
const skill = (overrides: Partial<SkillMetadata> = {}): SkillMetadata => ({
  name: "project-management-docs", path, description: "项目文档管理", enabled: false,
  interface: metadata("项目文档管理"),
  scope: "user", pluginId: null,
  ...overrides,
});
const defaults = () => ({
  modules: { pages: [], library: { pinned: [], personal: [] }, error: "", reload: vi.fn(), save: vi.fn() },
  onOpenModule: vi.fn(),
  codexHome: "C:/cs-home", onClose: vi.fn(),
  catalog: { listPackages: async () => [], manage: vi.fn(), scope: {} },
  mcp: {
    revision: 0, onChanged: vi.fn(),
    readConfig: vi.fn(async () => ({ version: "1", servers: {} })), writeConfig: vi.fn(),
    loadServers: vi.fn(async () => []), loginServer: vi.fn(), reloadServers: vi.fn(), readResource: vi.fn(),
  },
  loadSkills: vi.fn(async (): Promise<SkillMetadata[]> => []),
  setEnabled: vi.fn(async (_path: string, enabled: boolean) => enabled),
});
const selectTab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const titles = () => Array.from(screen.getByRole("tabpanel", { name: "技能" }).querySelectorAll("strong"), node => node.textContent);
const builtinSwitch = (name: string) => screen.getByRole("switch", { name: name + " 启用状态" });
async function enableBuiltin(name: string) {
  await waitFor(() => expect(builtinSwitch(name).getAttribute("aria-disabled")).toBe("false"));
  fireEvent.click(builtinSwitch(name));
}

it("finds enabled skills by the displayed title, summary or ID and submits the original identity", async () => {
  const docs = skill({ enabled: true, description: "维护 AGENTS.md", interface: {
    displayName: "项目文档管理", shortDescription: "核对交接资料", iconSmallUrl: null, iconLargeUrl: null,
  } });
  const credentials = skill({ name: "local-credential-memory", path: "C:/fixture/credentials/SKILL.md",
    enabled: true, description: "复用本机凭证", interface: {
      displayName: "凭证管理", shortDescription: "独立明文文件", iconSmallUrl: null, iconLargeUrl: null,
    } });
  const disabled = { ...docs, enabled: false, path: "C:/other/SKILL.md" };
  const onToggle = vi.fn();
  render(<SkillPicker codexHome="C:/cs-home" selected={[]} revision={0} loadSkills={async () => [docs, credentials, disabled]}
    onToggle={onToggle} onClose={vi.fn()} />);
  await screen.findByText("凭证管理");
  const input = screen.getByRole("textbox");
  for (const query of [" 项目文档管理 ", "交接资料", "PROJECT-MANAGEMENT-DOCS", "agents.md"]) {
    fireEvent.change(input, { target: { value: query } });
    expect(screen.getAllByText("项目文档管理")).toHaveLength(1);
    expect(screen.queryByText("凭证管理")).toBeNull();
  }
  fireEvent.change(input, { target: { value: "凭证管理" } });
  fireEvent.click(screen.getByText("凭证管理"));
  expect(onToggle).toHaveBeenCalledWith({ name: credentials.name, path: credentials.path, label: "凭证管理" });
});

it("shows the installed skill in both views and searches by its update target without claiming new capabilities", async () => {
  const props = defaults();
  const old = skill({ name: "image-gen", enabled: true, path: String.raw`\\?\C:\cs-home\skills\image-gen\SKILL.md`,
    interface: metadata("Image Gen - Tuzi", "旧渠道生图") });
  props.loadSkills.mockResolvedValue([old]);
  vi.mocked(invoke).mockResolvedValue({ "image-gen": { state: "untracked", installed: "a", bundled: "b" } });
  const view = render(<SkillManagementPage {...props} readSkillContent={async () => "旧版"} />);
  selectTab("技能");
  await screen.findByText("Image Gen - Tuzi");
  expect(screen.queryByText(/通过自选渠道/)).toBeNull();
  screen.getByRole("button", { name: "更新为通用生图" });
  fireEvent.click(screen.getByText("Image Gen - Tuzi"));
  expect((await screen.findByRole("dialog")).textContent).toContain("旧渠道生图");
  view.unmount();
  render(<SkillPicker {...props} revision={0} selected={[]} onToggle={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "通用生图" } });
  await screen.findByText("Image Gen - Tuzi");
});

it.each([
  ["image-gen", "通用生图"], ["amap", "高德地图"], ["project-management-docs", "项目文档管理"],
  ["project-doc-audit", "项目文档质量治理规范"], ["local-credential-memory", "凭证管理"], ["cs-docs", "栖舟文档"],
])("offers %s as a built-in switch and prepares it only on first use", async (name, title) => {
  const props = defaults();
  const installedPath = props.codexHome + "/skills/" + name + "/SKILL.md";
  let installed = false;
  let enabled = false;
  props.loadSkills.mockImplementation(async () => installed ? [skill({ name, path: installedPath, interface: metadata(title), enabled })] : []);
  props.setEnabled.mockImplementation(async (_path, next) => { enabled = next; return next; });
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "builtin_skill_updates") return {};
    installed = command === "prepare_builtin_skill";
    return installedPath;
  });
  render(<SkillManagementPage {...props} readSkillContent={async () => "# Skill"} />);
  selectTab("技能");
  const initial = titles();
  expect(initial).toEqual(["通用生图", "高德地图", "项目文档管理", "项目文档质量治理规范", "凭证管理", "栖舟文档"]);
  expect(screen.getAllByRole("switch")).toHaveLength(6);
  expect(screen.queryByRole("button", { name: /^安装/ })).toBeNull();
  expect(builtinSwitch(name).getAttribute("aria-checked")).toBe("false");
  expect(props.setEnabled).not.toHaveBeenCalled();
  await enableBuiltin(name);
  await waitFor(() => expect(builtinSwitch(name).getAttribute("aria-checked")).toBe("true"));
  expect(invoke).toHaveBeenCalledWith("prepare_builtin_skill", { name, codexHome: props.codexHome });
  expect(props.setEnabled).toHaveBeenCalledWith(installedPath, true);
  expect(titles()).toEqual(initial);
  expect(screen.queryByRole("button", { name: /^卸载/ })).toBeNull();
  fireEvent.click(builtinSwitch(name));
  await waitFor(() => expect(builtinSwitch(name).getAttribute("aria-checked")).toBe("false"));
  expect(props.setEnabled).toHaveBeenLastCalledWith(installedPath, false);
  expect(vi.mocked(invoke).mock.calls.filter(([method]) => method === "prepare_builtin_skill")).toHaveLength(1);
  if (name === "local-credential-memory") {
    fireEvent.click(screen.getByText(title));
    expect((await screen.findByRole("dialog")).textContent).toContain("明文凭证文件");
  }
});

it.each([true, false])("updates at the same path without resetting enabled=%s", async (enabled) => {
  const props = defaults();
  const onChanged = vi.fn();
  props.loadSkills.mockResolvedValue([skill({ enabled })]);
  const expected = { state: "available", installed: "old", bundled: "new" };
  vi.mocked(invoke).mockResolvedValueOnce({ "project-management-docs": expected })
    .mockResolvedValueOnce(undefined).mockResolvedValue({ "project-management-docs": { state: "current" } });
  render(<SkillManagementPage {...props} onChanged={onChanged} />);
  selectTab("技能");
  fireEvent.click(await screen.findByRole("button", { name: "更新项目文档管理" }));
  await screen.findByText("已更新");
  expect(invoke).toHaveBeenCalledWith("update_builtin_skill", { codexHome: props.codexHome, name: "project-management-docs", expected });
  expect(props.setEnabled).not.toHaveBeenCalled();
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalledTimes(2));
  expect(onChanged).toHaveBeenCalledOnce();
  expect(builtinSwitch("project-management-docs").getAttribute("aria-checked")).toBe(String(enabled));
});

it("requires legacy confirmation and rechecks after a rejected update", async () => {
  const props = defaults();
  props.loadSkills.mockResolvedValue([skill()]);
  vi.mocked(invoke).mockResolvedValueOnce({ "project-management-docs": { state: "untracked", installed: "old", bundled: "new" } })
    .mockRejectedValueOnce(new Error("内容已变化")).mockResolvedValue({ "project-management-docs": { state: "modified" } });
  render(<SkillManagementPage {...props} />);
  selectTab("技能");
  const button = await screen.findByRole("button", { name: "更新项目文档管理" });
  fireEvent.click(button);
  fireEvent.click(within(screen.getByRole("dialog")).getByText("取消"));
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  fireEvent.click(within(screen.getByRole("dialog")).getByText("备份并更新"));
  expect((await screen.findByRole("alert")).textContent).toContain("内容已变化");
  await screen.findByText("本地已修改");
  expect(screen.queryByRole("button", { name: "更新项目文档管理" })).toBeNull();
  expect(props.setEnabled).not.toHaveBeenCalled();
});

it.each(["reject", "policy"])("refreshes the effective state when first activation fails: %s", async (failure) => {
  const props = defaults();
  vi.mocked(invoke).mockResolvedValue(path);
  if (failure === "reject") props.setEnabled.mockRejectedValue(new Error("write failed"));
  else props.setEnabled.mockResolvedValue(false);
  render(<SkillManagementPage {...props} />);
  selectTab("技能");
  await enableBuiltin("project-management-docs");
  expect((await screen.findByRole("alert")).textContent).toContain(failure === "reject" ? "write failed" : "上层策略限制");
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalledTimes(2));
});

it.each(["reject", "policy"])("shows detail toggle failures in the modal and clears them on retry: %s", async (failure) => {
  const props = defaults();
  let enabled = false;
  props.loadSkills.mockImplementation(async () => [skill({ enabled })]);
  if (failure === "reject") props.setEnabled.mockRejectedValueOnce(new Error("write failed"));
  else props.setEnabled.mockResolvedValueOnce(false);
  props.setEnabled.mockImplementation(async (_path, next) => { enabled = next; return next; });
  render(<SkillManagementPage {...props} readSkillContent={async () => "# Skill"} />);
  selectTab("技能");
  await screen.findByRole("button", { name: /^项目文档管理/ });
  fireEvent.click(screen.getByText("项目文档管理"));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("switch"));
  expect((await within(dialog).findByRole("alert")).textContent).toContain(failure === "reject" ? "write failed" : "上层策略限制");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole("switch"));
  await waitFor(() => expect(within(dialog).getByRole("switch").getAttribute("aria-checked")).toBe("true"));
  expect(within(dialog).queryByRole("alert")).toBeNull();
});

it("does not treat a same-name skill outside the CS user directory as bundled", async () => {
  const props = defaults();
  props.loadSkills.mockResolvedValue([
    skill({ path: "C:/official/skills/project-management-docs/SKILL.md" }),
    skill({ name: "amap", path: "C:\\CS-home\\skills\\amap\\SKILL.md", interface: metadata("高德地图") }),
    skill({ name: "nested", path: "C:/cs-home/skills/tools/nested/SKILL.md" }),
    skill({ name: "system", interface: metadata("系统技能"), path: "C:/cs-home/skills/.system/tool/SKILL.md", scope: "system" }),
    skill({ name: "repo", interface: metadata("项目技能"), path: "C:/project/.agents/skills/repo/SKILL.md", scope: "repo" }),
    skill({ name: "policy", interface: metadata("管理员策略"), path: "C:/cs-home/skills/policy/SKILL.md", scope: "admin" }),
  ]);
  render(<SkillManagementPage {...props} />);
  selectTab("技能");
  await screen.findByText("管理员策略");
  expect(screen.queryByRole("button", { name: /^卸载/ })).toBeNull();
  expect(titles().slice(0, 6)).toEqual(["通用生图", "高德地图", "项目文档管理", "项目文档质量治理规范", "凭证管理", "栖舟文档"]);
  expect(titles()).toContain("管理员策略");
  expect(titles()).toContain("系统技能");
  expect(titles()).not.toContain("项目技能");
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "信息漂移" } });
  expect(titles()).toEqual(["项目文档质量治理规范"]);
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "测量距离" } });
  expect(titles()).toEqual(["高德地图"]);
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "project-management-docs" } });
  expect(titles()).toEqual(["项目文档管理"]);
  selectTab("个人");
  expect(titles()).toEqual(["项目文档管理"]);
  expect(screen.queryByRole("button", { name: "安装项目文档管理" })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText("搜索技能"), { target: { value: "" } });
  expect(titles()).toContain("项目技能");
  expect(titles()).not.toContain("管理员策略");
  expect(titles()).not.toContain("系统技能");
  expect(screen.queryByRole("button", { name: /^卸载/ })).toBeNull();
  expect(props.loadSkills).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledOnce();
});

const spreadsheet = skill({
  name: "spreadsheets:Spreadsheets", pluginId: "spreadsheets@openai-primary-runtime",
  interface: metadata("Spreadsheets"), description: "表格", enabled: true, path: "C:/plugins/sheet/SKILL.md",
});
const live = { ...spreadsheet, name: "spreadsheets:excel-live-control", interface: metadata("Excel Live Control"),
  path: "C:/plugins/live/SKILL.md", enabled: false };

it("groups only active runtime office entries; tabs and search preserve the original skill identities", async () => {
  const props = defaults();
  const personal = { ...spreadsheet, pluginId: "spreadsheets@xizhou-local", path: "C:/other/SKILL.md" };
  props.loadSkills.mockResolvedValue([personal, live, spreadsheet]);
  const readSkillContent = vi.fn(async () => "# 使用说明");
  render(<SkillManagementPage {...props} readSkillContent={readSkillContent} />);
  const office = await screen.findByRole("button", { name: /^栖舟办公/ });
  expect(office.textContent).toContain("已启用 1 / 2");
  expect(screen.queryByText("Spreadsheets")).toBeNull();
  const search = screen.getByRole("searchbox");
  for (const value of [" XLSX ", "Excel", "实时控制", "spreadsheets", "office", "Xizhou Office"]) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByRole("button", { name: /^栖舟办公/ })).toBeTruthy();
  }
  fireEvent.change(search, { target: { value: "Spreadsheets" } });
  fireEvent.click(screen.getByRole("tab", { name: "个人" }));
  expect(screen.queryByText("栖舟办公")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^spreadsheets / }));
  expect(screen.getByText("Spreadsheets")).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "返回个人插件" }));
  selectTab("系统内置");
  fireEvent.click(screen.getByRole("button", { name: /^栖舟办公/ }));
  expect(screen.queryByRole("button", { name: /卸载/ })).toBeNull();
  expect(screen.getAllByRole("switch")).toHaveLength(2);
  expect(screen.getAllByRole("switch").map(button => button.getAttribute("aria-label")))
    .toEqual(["Excel 表格 启用状态", "Excel 实时控制 启用状态"]);
  fireEvent.click(screen.getByText("Excel 实时控制"));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText("使用说明");
  expect(readSkillContent).toHaveBeenCalledWith(live.path);
  fireEvent.click(dialog.getByRole("switch"));
  await waitFor(() => expect(dialog.getByRole("switch").getAttribute("aria-checked")).toBe("true"));
  expect(props.setEnabled).toHaveBeenCalledWith(live.path, true);
  expect(props.setEnabled).toHaveBeenCalledOnce();
  expect(props.loadSkills).toHaveBeenCalledOnce();
  expect(screen.getByRole("heading", { name: "栖舟办公" }).parentElement?.textContent).toContain("已启用 2 / 2");
});

it("searches the office package in the picker but attaches only the selected enabled member", async () => {
  const props = defaults();
  const onToggle = vi.fn();
  props.loadSkills.mockResolvedValue([spreadsheet, live, skill({ enabled: true })]);
  render(<SkillPicker {...props} revision={0} selected={[]} onToggle={onToggle} />);
  await screen.findByText("项目文档管理");
  for (const value of ["栖舟办公", "Office", "Xizhou Office", "xlsx"]) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value } });
    expect(screen.queryByText("项目文档管理")).toBeNull();
    expect(screen.queryByText("Excel 实时控制")).toBeNull();
    expect(screen.getByText(/^栖舟办公 · /)).toBeTruthy();
  }
  fireEvent.click(screen.getByText("Excel 表格"));
  expect(onToggle).toHaveBeenCalledOnce();
  expect(onToggle).toHaveBeenCalledWith({ name: spreadsheet.name, path: spreadsheet.path, label: "Excel 表格" });
});

it("keeps the empty state and retry local to the personal tab, without creating an empty office package", async () => {
  const props = defaults();
  props.catalog.listPackages = vi.fn().mockRejectedValueOnce(new Error("目录读取失败")).mockResolvedValue([]);
  render(<SkillManagementPage {...props} />);
  const home = screen.getByRole("tab", { name: "系统内置" });
  fireEvent.keyDown(home, { key: "End" });
  await screen.findByText("目录读取失败");
  fireEvent.keyDown(screen.getByRole("tab", { name: "个人" }), { key: "ArrowLeft" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("栖舟办公")).toBeNull();
  fireEvent.keyDown(home, { key: "ArrowRight" });
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByText(/暂无个人插件/);
  expect(props.catalog.listPackages).toHaveBeenCalledTimes(2);
});

it("keeps the tab and query on import cancellation, then reveals successfully imported skills", async () => {
  const props = defaults();
  const local = skill({ name: "notes", path: "C:/cs-home/skills/notes/SKILL.md", interface: metadata("我的笔记") });
  props.loadSkills.mockResolvedValueOnce([]).mockResolvedValue([local]);
  vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce("C:/notes");
  render(<SkillManagementPage {...props} />);
  selectTab("技能");
  const search = screen.getByRole("searchbox") as HTMLInputElement;
  fireEvent.change(search, { target: { value: "高德" } });
  const add = screen.getByRole("button", { name: "导入技能" }) as HTMLButtonElement;
  const importSkill = () => fireEvent.click(add);
  importSkill();
  await waitFor(() => expect(add.disabled).toBe(false));
  expect(titles()).toEqual(["高德地图"]);
  expect(search.value).toBe("高德");
  importSkill();
  await screen.findByText("我的笔记");
  expect(search.value).toBe("");
  expect(screen.getByRole("tab", { name: "个人", selected: true })).toBeTruthy();
  selectTab("插件包");
  expect(screen.getByRole("tab", { name: "系统内置", selected: true })).toBeTruthy();
  selectTab("技能");
  expect(screen.getByRole("tab", { name: "个人", selected: true })).toBeTruthy();
});

it("keeps imported skills removable and reports a reserved folder without switching tabs", async () => {
  const props = defaults();
  const local = skill({ name: "notes", path: "C:/cs-home/skills/notes/SKILL.md", interface: metadata("笔记") });
  props.loadSkills.mockResolvedValue([local]);
  vi.mocked(open).mockResolvedValue("C:/local/PROJECT-MANAGEMENT-DOCS");
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === "install_local_skill") throw new Error("该目录名由内置技能使用，请改名后导入");
    return {};
  });
  render(<SkillManagementPage {...props} />);
  selectTab("技能");
  selectTab("个人");
  await screen.findByText("笔记");
  fireEvent.click(screen.getByRole("button", { name: "导入技能" }));
  expect((await screen.findByRole("alert")).textContent).toContain("改名后导入");
  expect(screen.getByRole("tab", { name: "个人", selected: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "卸载笔记" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("uninstall_local_skill", { path: local.path }));
});

it("stays on built-ins on first load, then reveals a newly installed personal package on refresh", async () => {
  const props = defaults();
  const pkg = { name: "notes", version: "1", source: "C:/notes", digest: "old", skills: ["read"], resources: 0 };
  const listPackages = vi.fn().mockResolvedValueOnce([pkg]).mockResolvedValue([pkg, { ...pkg, name: "calendar" }]);
  const catalog = { ...props.catalog, listPackages };
  const view = render(<Page {...props} catalog={catalog} revision={0} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "个人" }));
  await screen.findByText("notes");
  fireEvent.click(screen.getByRole("tab", { name: "系统内置" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "高德" } });
  view.rerender(<Page {...props} catalog={catalog} revision={1} onChanged={vi.fn()} />);
  await screen.findByText("calendar");
  expect(screen.getByRole("tabpanel", { name: "个人" })).toBeTruthy();
});

it("keeps the managed package open on status updates, uses the new record and returns only on removal", async () => {
  const props = defaults();
  const pkg = { name: "notes", version: "1", source: "C:/notes", digest: "old", skills: ["read"], resources: 0 };
  const update = { ...pkg, version: "2", digest: "new", mcpServers: ["preview"] };
  const listPackages = vi.fn().mockResolvedValueOnce([pkg]).mockResolvedValueOnce([update]).mockResolvedValue([]);
  const catalog = { ...props.catalog, listPackages, scope: { threadId: "here" } };
  const member = skill({ name: "notes:read", pluginId: "notes@xizhou-local", interface: metadata("查看笔记") });
  props.loadSkills.mockResolvedValueOnce([member]).mockResolvedValueOnce([member]).mockResolvedValue([]);
  const page = (revision: number) => <Page {...props} catalog={catalog} revision={revision} onChanged={vi.fn()} />;
  const view = render(page(0));
  selectTab("个人");
  await screen.findByText("notes");
  fireEvent.change(screen.getByLabelText("设置范围"), { target: { value: "thread:here" } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "查看笔记" } });
  fireEvent.click(screen.getByRole("button", { name: /^notes / }));
  expect(screen.getAllByText("查看笔记")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /^卸载/ })).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  view.rerender(page(1));
  await screen.findByText("MCP 服务 · preview");
  fireEvent.click(screen.getByRole("button", { name: "管理插件" }));
  expect(catalog.manage).toHaveBeenCalledWith(update);
  fireEvent.click(screen.getByRole("button", { name: "返回个人插件" }));
  const button = screen.getByRole("button", { name: /^notes / });
  expect(document.activeElement).toBe(button);
  expect(screen.getByLabelText("设置范围")).toHaveProperty("value", "thread:here");
  fireEvent.click(button);
  view.rerender(page(2));
  await screen.findByRole("tabpanel", { name: "个人" });
  expect(screen.queryByRole("button", { name: "管理插件" })).toBeNull();
});

it("reports a failed package refresh in the open detail and only manages the recovered record", async () => {
  const props = defaults();
  const pkg = { name: "notes", version: "1", source: "C:/notes", digest: "old", skills: [], resources: 0, mcpServers: ["old"] };
  const current = { ...pkg, digest: "new", version: "2", mcpServers: ["new"] };
  const listPackages = vi.fn().mockResolvedValueOnce([pkg]).mockRejectedValueOnce(new Error("目录读取失败"))
    .mockResolvedValue([current]);
  const catalog = { ...props.catalog, listPackages };
  const retry = vi.fn();
  const page = (revision: number) => <Page {...props} catalog={catalog} revision={revision} onChanged={retry} />;
  const view = render(page(0));
  selectTab("个人");
  fireEvent.click(await screen.findByRole("button", { name: /^notes / }));
  await screen.findByText("MCP 服务 · old");
  view.rerender(page(1));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("目录读取失败"));
  expect(screen.queryByText("MCP 服务 · old")).toBeNull();
  expect(screen.queryByRole("button", { name: "管理插件" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(page(2));
  await screen.findByText("MCP 服务 · new");
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "管理插件" }));
  expect(catalog.manage).toHaveBeenCalledWith(current);
});

it("refreshes only the active catalog and suspends MCP reads while its draft is hidden", async () => {
  const props = defaults();
  const listPackages = vi.fn(async () => []);
  const page = (revision: number, mcpRevision: number) => <Page {...props} catalog={{ ...props.catalog, listPackages }}
    mcp={{ ...props.mcp, revision: mcpRevision }} revision={revision} onChanged={vi.fn()} />;
  const view = render(page(0, 0));
  view.rerender(page(0, 1));
  expect(listPackages).toHaveBeenCalledOnce();
  selectTab("MCP");
  await screen.findByText(/暂无配置，点「刷新」/);
  view.rerender(page(0, 2));
  expect(props.mcp.readConfig).toHaveBeenCalledTimes(2);
  view.rerender(page(1, 2));
  fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
  selectTab("功能模块");
  view.rerender(page(1, 3));
  expect(props.loadSkills).toHaveBeenCalledOnce();
  expect(listPackages).toHaveBeenCalledOnce();
  expect(invoke).not.toHaveBeenCalled();
  expect(props.mcp.readConfig).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "添加" })).toBeNull();
  selectTab("技能");
  view.rerender(page(1, 3));
  expect(props.mcp.readConfig).toHaveBeenCalledTimes(2);
  expect(props.loadSkills).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenCalledOnce();
  selectTab("MCP");
  expect(props.mcp.readConfig).toHaveBeenCalledTimes(3);
  expect(props.mcp.loadServers).not.toHaveBeenCalled();
});

it("keeps only an open MCP draft across workbench navigation and pauses hidden catalog reads", async () => {
  const props = defaults();
  const modules = { ...props.modules, pages: [{ id: "demo", label: "示例", Icon: () => null }] };
  const page = (active: boolean, revision = 0) =>
    <Page {...props} active={active} modules={modules} mcp={{ ...props.mcp, revision }} revision={revision} onChanged={vi.fn()} />;
  const view = render(page(false));
  expect(props.loadSkills).not.toHaveBeenCalled();
  view.rerender(page(true));
  selectTab("MCP");
  fireEvent.click(await screen.findByRole("button", { name: "添加服务器" }));
  fireEvent.change(screen.getByLabelText("可执行命令"), { target: { value: "local-command" } });
  selectTab("功能模块");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "demo" } });
  fireEvent.click(screen.getByRole("button", { name: "示例" }));
  expect(props.onOpenModule).toHaveBeenCalledWith("demo");
  view.rerender(page(false, 1));
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(props.loadSkills).toHaveBeenCalledOnce();
  view.rerender(page(true, 1));
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "demo");
  selectTab("MCP");
  expect(screen.getByLabelText("可执行命令")).toHaveProperty("value", "local-command");
  const reads = props.mcp.readConfig.mock.calls.length;
  view.rerender(page(false, 2));
  expect(props.mcp.readConfig).toHaveBeenCalledTimes(reads);
  view.rerender(page(true, 2));
  expect(screen.getByLabelText("可执行命令")).toHaveProperty("value", "local-command");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  view.rerender(page(false, 2));
  expect(view.container.querySelector(".skill-management-page")).toBeNull();
});

it("releases a hidden form on thread change without mounting or reading another thread's configuration", async () => {
  const props = defaults();
  const page = (threadId: string, active: boolean) => <Page {...props} active={active}
    catalog={{ ...props.catalog, scope: { threadId } }} revision={0} onChanged={vi.fn()} />;
  const view = render(page("first", true));
  selectTab("MCP");
  fireEvent.click(await screen.findByRole("button", { name: "添加服务器" }));
  view.rerender(page("first", false));
  expect(view.container.querySelector(".skill-management-page[hidden]")).toBeTruthy();
  view.rerender(page("second", false));
  expect(view.container.querySelector(".skill-management-page")).toBeNull();
  expect(props.mcp.readConfig).toHaveBeenCalledOnce();
  view.rerender(page("second", true));
  expect(screen.getByRole("tab", { name: "插件包", selected: true })).toBeTruthy();
});

it("separates MCP registrations by source without granting plugin or environment rows edit actions", async () => {
  const props = defaults();
  const readConfig = vi.fn(async () => ({
    version: "1", servers: { docs: { command: "node" } }, systemServers: new Set(["system-host"]),
  }));
  const shared = { name: "docs", runtimeStatus: null, authStatus: "unsupported" as const, pluginId: null,
    serverInfo: null, httpOrigin: null, serverCapabilities: null, tools: {}, toolListMeta: null,
    toolsError: null, resourceTemplates: [], resources: [] };
  const loadServers = vi.fn(async () => [
    { ...shared, name: "system-host" },
    { ...shared, pluginId: "documents@openai-primary-runtime" },
    { ...shared, environmentId: "dev" },
    { ...shared, name: "notes", pluginId: "documents@xizhou-local" },
    { ...shared, name: "external", pluginId: "documents@other" },
  ]);
  render(<SkillManagementPage {...props} mcp={{ ...props.mcp, readConfig, loadServers }} />);
  selectTab("MCP");
  await screen.findByRole("button", { name: "编辑 docs" });
  expect(loadServers).not.toHaveBeenCalled();
  selectTab("系统内置");
  expect(screen.getByText(/暂无配置，点「刷新」/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByText("system-host");
  selectTab("个人");
  await screen.findByText(/环境：dev/);
  expect(screen.getAllByText("docs")).toHaveLength(2);
  expect(screen.getByText("notes")).toBeTruthy();
  expect(screen.getByText("external")).toBeTruthy();
  expect(screen.queryByText("system-host")).toBeNull();
  expect(screen.getAllByRole("switch")).toHaveLength(1);
  selectTab("系统内置");
  expect(screen.getByText("system-host")).toBeTruthy();
  expect(screen.getAllByText("docs")).toHaveLength(1);
  expect(screen.queryByText(/环境：dev/)).toBeNull();
  expect(screen.queryByText("notes")).toBeNull();
  expect(screen.queryByText("external")).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByRole("button", { name: /编辑|删除/ })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "notes" } });
  expect(screen.getByText("没有匹配的 MCP 服务器")).toBeTruthy();
  selectTab("个人");
  expect(screen.getByText("notes")).toBeTruthy();
  expect(loadServers).toHaveBeenCalledExactlyOnceWith("discover");
  expect(readConfig).toHaveBeenCalledTimes(2);
});

it("loads MCP on demand and keeps search and unsaved changes local across tabs and a failed save", async () => {
  const props = defaults();
  const readConfig = vi.fn(async () => ({ version: "1", servers: {
    notes: { command: "old" }, disabled: { command: "notes", enabled: false },
  } }));
  props.mcp.writeConfig.mockRejectedValueOnce(new Error("写入失败")).mockResolvedValue(undefined);
  render(<SkillManagementPage {...props} mcp={{ ...props.mcp, readConfig }} />);
  expect(props.mcp.loadServers).not.toHaveBeenCalled();
  expect(readConfig).not.toHaveBeenCalled();
  selectTab("MCP");
  const panel = within(await screen.findByRole("region", { name: "MCP 服务器" }));
  await panel.findByText("已禁用");
  expect(panel.getAllByText("已配置")).toHaveLength(1);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: " NoTes " } });
  expect(panel.queryByText("disabled")).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "编辑 notes" }));
  fireEvent.change(panel.getByLabelText("可执行命令"), { target: { value: "draft" } });
  fireEvent.pointerDown(document.body);
  expect(props.onClose).not.toHaveBeenCalled();
  selectTab("技能");
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
  expect(screen.queryByRole("region", { name: "MCP 服务器" })).toBeNull();
  selectTab("MCP");
  expect(screen.getByRole("searchbox")).toHaveProperty("value", " NoTes ");
  fireEvent.click(panel.getByRole("button", { name: "保存修改" }));
  expect(await panel.findByRole("alert")).toHaveProperty("textContent", "写入失败");
  expect(panel.getByLabelText("可执行命令")).toHaveProperty("value", "draft");
  expect(props.mcp.reloadServers).not.toHaveBeenCalled();
  fireEvent.click(panel.getByRole("button", { name: "保存修改" }));
  await panel.findByRole("button", { name: "编辑 notes" });
  expect(props.mcp.writeConfig).toHaveBeenLastCalledWith("notes", expect.objectContaining({ command: "draft" }), "1");
  expect(props.mcp.reloadServers).toHaveBeenCalledOnce();
});

it("blocks switching while MCP saves, then shows the new service outside the old filter", async () => {
  const props = defaults();
  const servers: Record<string, { command: string }> = { first: { command: "node" } };
  let complete!: () => void;
  const readConfig = async () => ({ version: "1", servers: { ...servers } });
  props.mcp.writeConfig.mockImplementation(() => new Promise<void>(resolve => {
    complete = () => { servers.second = { command: "other" }; resolve(); };
  }));
  render(<SkillManagementPage {...props} mcp={{ ...props.mcp, readConfig }} />);
  selectTab("MCP");
  await screen.findByRole("button", { name: "编辑 first" });
  selectTab("系统内置");
  expect(screen.getByText(/暂无配置，点「刷新」/)).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "first" } });
  fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
  fireEvent.change(screen.getByLabelText("服务器名称"), { target: { value: "second" } });
  fireEvent.change(screen.getByLabelText("可执行命令"), { target: { value: "other" } });
  fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
  expect(screen.getByRole("button", { name: "返回会话" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("tab", { name: "技能" })).toHaveProperty("disabled", true);
  complete();
  await screen.findByRole("button", { name: "编辑 second" });
  expect(screen.getByRole("tab", { name: "个人", selected: true })).toBeTruthy();
  expect(props.mcp.onChanged).toHaveBeenCalledOnce();
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
  expect(screen.getByRole("tab", { name: "技能" })).toHaveProperty("disabled", false);
  expect(props.loadSkills).toHaveBeenCalledOnce();
  selectTab("技能");
  await waitFor(() => expect(props.loadSkills).toHaveBeenCalledTimes(2));
});
