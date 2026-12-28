// @vitest-environment happy-dom
import { createRef, type ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { scopeKey, writeRule } from "../extensions/pluginPolicy";
import { ComposerMentionMenu, type MentionKeyHandler } from "./ComposerMentionMenu";

afterEach(() => { cleanup(); localStorage.clear(); });

function fixture() {
  const scope = { cwd: "C:/work", threadId: "t" };
  const home = "C:/demo";
  const pkg = { name: "tools", mcpServers: ["docs"], skills: [], source: "local", digest: "d", resources: 0, version: "1" };
  const skill = { name: "documents:documents", pluginId: "documents@openai-primary-runtime", enabled: true,
    path: "C:/sample/word", scope: "user" as const, description: "word" };
  const props = {
    ref: createRef<MentionKeyHandler>(), scope, home, query: "", onFile: vi.fn(), onAttachments: vi.fn(), onExtension: vi.fn(),
    installBuiltinPlugin: vi.fn(async () => {}),
    listLocalPlugins: vi.fn(async () => []),
    listPackages: vi.fn(async () => [pkg, { ...pkg, name: "disabled" }]),
    listSkills: vi.fn(async () => [skill, { ...skill, name: "other", pluginId: "tools@other" },
      { ...skill, name: "pdf:pdf", pluginId: "pdf@openai-primary-runtime", enabled: false }]),
    searchFiles: vi.fn(async (query: string) => [{ root: scope.cwd, path: query, match_type: "file" as const,
      file_name: query || "test.txt", score: 0, indices: null }]),
  } satisfies ComponentProps<typeof ComposerMentionMenu>;
  writeRule(home, "disabled", scopeKey(scope), "off");
  return props;
}

it("distinguishes identically named files from different sources", async () => {
  const props = fixture();
  const files = ["C:/app", "D:/app"].map(root => ({
    root, file_name: "readme.md", path: "docs/readme.md", match_type: "file" as const, score: 1, indices: null,
  }));
  render(<ComposerMentionMenu {...props} query="readme" multiRoot searchFiles={async () => files} />);
  await screen.findByText("C:/app / docs");
  expect(screen.getByTitle("D:/app/docs/readme.md")).toBeTruthy();
  fireEvent.click(screen.getByText("D:/app / docs"));
  expect(props.onFile).toHaveBeenCalledWith(files[1]);
});

it("keeps the attachment action first only while browsing, before async results arrive", async () => {
  const props = fixture();
  const view = render(<ComposerMentionMenu {...props} />);
  const first = screen.getByRole("option", { name: /文件和文件夹/ });
  expect(first.getAttribute("aria-selected")).toBe("true");
  await screen.findByText("test.txt");
  expect(screen.getAllByRole("option")[0]).toBe(first);
  fireEvent.click(first);
  expect(props.onAttachments).toHaveBeenCalledOnce();
  view.rerender(<ComposerMentionMenu {...props} query="docx" />);
  expect(screen.queryByText("文件和文件夹")).toBeNull();
  expect(screen.getByText("Word 文档")).toBeTruthy();
});

it("uses full plugin identities, filters disabled packages and loads the catalog once while typing", async () => {
  const props = fixture();
  const view = render(<ComposerMentionMenu {...props} />);
  fireEvent.click(await screen.findByRole("option", { name: /tools 个人插件/ }));
  expect(props.onExtension).toHaveBeenCalledWith({ type: "mention", name: "tools", path: "plugin://tools@xizhou-local" });
  expect(screen.queryByText("disabled")).toBeNull();
  view.rerender(<ComposerMentionMenu {...props} query="tool" />);
  fireEvent.click(screen.getByRole("option", { name: /tools 插件 · other/ }));
  expect(props.onExtension).toHaveBeenLastCalledWith({ type: "mention", name: "tools", path: "plugin://tools@other" });
  expect(props.listPackages).toHaveBeenCalledOnce();
  expect(props.listSkills).toHaveBeenCalledOnce();
});

const guide = { name: "xizhou-office:office", pluginId: "xizhou-office@xizhou-builtin", enabled: true,
  path: "guide", scope: "user" as const, description: "办公协作" };
const nativeOffice = { type: "mention", name: "xizhou-office", label: "栖舟办公", path: "plugin://xizhou-office@xizhou-builtin" };

it.each(["办公", "栖舟办公", "办公插件", "Office", "xizhou-office", guide.pluginId])("selects the installed native office plugin for @%s", async query => {
  const props = fixture();
  const [word, , pdf] = await props.listSkills();
  const sheet = { ...word, name: "spreadsheets:spreadsheets", path: "sheet", pluginId: "spreadsheets@openai-primary-runtime" };
  const listSkills = async () => [guide, word, sheet, { ...sheet, path: "live", name: "spreadsheets:excel-live-control" },
    pdf, { ...word, pluginId: "documents@other" }, { ...word, name: "presentations", pluginId: "presentations@openai-primary-runtime" }];
  const listLocalPlugins = async () => [{ id: guide.pluginId, title: "栖舟办公", enabled: true }, { id: "presentations@openai-primary-runtime", title: "Slides", enabled: false }];
  render(<ComposerMentionMenu {...props} listSkills={listSkills} listLocalPlugins={listLocalPlugins} query={query} />);
  const row = await screen.findByText("栖舟办公");
  expect(screen.getAllByRole("option")[0].contains(row)).toBe(true);
  fireEvent.click(row);
  expect(row.closest("button")?.textContent).toBe("栖舟办公Word 文档、Excel 表格、Excel 实时控制");
  expect(props.installBuiltinPlugin).not.toHaveBeenCalled();
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith(nativeOffice);
});

it("requires confirmation, allows cancel, and keeps the draft available for retry after a failed install", async () => {
  const props = fixture();
  props.installBuiltinPlugin.mockRejectedValueOnce(Error("安装失败"));
  render(<ComposerMentionMenu {...props} query="办公" />);
  fireEvent.click(await screen.findByText("栖舟办公"));
  fireEvent.click(screen.getByText("返回"));
  expect(props.installBuiltinPlugin).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("栖舟办公"));
  fireEvent.click(screen.getByText("安装并引用栖舟办公"));
  await screen.findByText("安装失败");
  expect(props.onExtension).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("安装并引用栖舟办公"));
  await waitFor(() => expect(props.onExtension).toHaveBeenCalledExactlyOnceWith(nativeOffice));
  expect(props.installBuiltinPlugin).toHaveBeenLastCalledWith(props.home, guide.pluginId);
});

it("does not insert a delayed install into a different query", async () => {
  const props = fixture();
  let finish!: () => void;
  props.installBuiltinPlugin.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const view = render(<ComposerMentionMenu {...props} query="办公" />);
  fireEvent.click(await screen.findByText("栖舟办公"));
  fireEvent.click(screen.getByText("安装并引用栖舟办公"));
  view.rerender(<ComposerMentionMenu {...props} query="docx" />);
  await act(async () => finish());
  expect(props.onExtension).not.toHaveBeenCalled();
});

it("offers members without installing or re-enabling a disabled guide", async () => {
  const props = fixture();
  render(<ComposerMentionMenu {...props} query="办公" listSkills={async () => [...await props.listSkills(), { ...guide, enabled: false }]} />);
  fireEvent.click(await screen.findByText("栖舟办公"));
  expect(screen.getByText("Word 文档")).toBeTruthy();
  expect(props.installBuiltinPlugin).not.toHaveBeenCalled();
  expect(props.onExtension).not.toHaveBeenCalled();
});

it("moves between the office group and its skills without submitting the draft", async () => {
  const props = fixture();
  render(<><input onKeyDown={event => props.ref.current?.(event)} /><ComposerMentionMenu {...props} query="办公" listSkills={async () => [...await props.listSkills(), guide]} /></>);
  const input = screen.getByRole("textbox");
  await screen.findByText("栖舟办公");
  expect(fireEvent.keyDown(input, { key: "ArrowRight" })).toBe(false);
  expect(screen.getByText("Word 文档")).toBeTruthy();
  expect(fireEvent.keyDown(input, { key: "ArrowLeft" })).toBe(false);
  expect(props.onExtension).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith(nativeOffice);
});

it("hides the office group when no enabled office member is available", async () => {
  const props = fixture();
  render(<ComposerMentionMenu {...props} query="办公"
    listLocalPlugins={async () => [{ id: "documents@openai-primary-runtime", title: "Documents", enabled: false }]} />);
  await screen.findByText("办公");
  expect(screen.queryByText("栖舟办公")).toBeNull();
  expect(screen.queryByRole("button", { name: "选择办公技能" })).toBeNull();
});

it("opens individual office skills from the disclosure", async () => {
  const props = fixture();
  render(<ComposerMentionMenu {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "选择办公技能" }));
  expect(screen.queryByText("PDF")).toBeNull();
  fireEvent.click(screen.getByText("Word 文档"));
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({ name: "documents:documents", path: "C:/sample/word", label: "Word 文档" });
});

it("keeps file search available when the plugin catalog fails and discards stale results", async () => {
  const props = fixture();
  props.listPackages.mockRejectedValue(new Error("插件目录不可用"));
  const view = render(<ComposerMentionMenu {...props} query="first" />);
  await screen.findByText("插件目录不可用");
  await screen.findByText("first");
  view.rerender(<ComposerMentionMenu {...props} query="next" />);
  expect(screen.queryByText("first")).toBeNull();
  fireEvent.click(await screen.findByText("next"));
  expect(props.onFile).toHaveBeenCalledWith(expect.objectContaining({ path: "next" }));
});

it("ranks direct skill matches above descriptions and passes the actual name and path", async () => {
  const props = fixture();
  const skill = { pluginId: null, name: "code-review", interface: { iconSmallUrl: null, iconLargeUrl: null, displayName: "代码审查", shortDescription: "查找风险" },
    description: "review", enabled: true, path: "C:/demo/skills/review/SKILL.md", scope: "user" as const };
  const listSkills = vi.fn(async () => [
    ...Array.from({ length: 12 }, (_, i) => ({ ...skill, name: "notes" + i, path: "notes" + i,
      interface: { iconSmallUrl: null, iconLargeUrl: null, displayName: "笔记" + i, shortDescription: "整理代码" } })),
    skill, { ...skill, name: "hidden", path: "hidden", enabled: false },
  ]);
  const view = render(<ComposerMentionMenu {...props} listSkills={listSkills} query="代码" />);
  await screen.findByText("代码审查");
  expect(screen.getAllByRole("option")[0].textContent).toContain("代码审查");
  view.rerender(<ComposerMentionMenu {...props} listSkills={listSkills} query="CODE-REVIEW" />);
  fireEvent.click(screen.getByText("代码审查"));
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({ name: skill.name, path: skill.path, label: "代码审查" });
  expect(listSkills).toHaveBeenCalledOnce();
});

it("finds builtin aliases, office members and allowed package skills independently of the package", async () => {
  const props = fixture();
  const skill = { pluginId: null, name: "image-gen", scope: "user" as const, path: "C:/demo/skills/image-gen/SKILL.md",
    description: "Generate images", enabled: true };
  const listSkills = async () => [...await props.listSkills(), skill, ...["tools", "disabled", "missing"].map(name =>
    ({ ...skill, pluginId: name + "@xizhou-local", name: name + ":paint", path: name, interface: { iconSmallUrl: null, iconLargeUrl: null, displayName: "画画" } }))];
  const menu = (query: string) => <ComposerMentionMenu {...props} listSkills={listSkills} query={query} />;
  const view = render(menu("文生图"));
  await screen.findByText("image-gen");
  view.rerender(menu("docx"));
  expect(screen.getByText("Word 文档")).toBeTruthy();
  view.rerender(menu("paint"));
  fireEvent.click(screen.getByText("画画"));
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({ name: "tools:paint", path: "tools", label: "画画" });
});

it("keeps standalone skills available when plugin policy cannot be read", async () => {
  const props = fixture();
  localStorage.setItem(localStorage.key(0)!, "invalid");
  const skill = { pluginId: null, name: "review", scope: "user" as const, path: "local", description: "审查", enabled: true };
  const listSkills = async () => [skill, { ...skill, pluginId: "tools@xizhou-local", name: "tools:review", path: "managed" }];
  render(<ComposerMentionMenu {...props} listSkills={listSkills} />);
  await screen.findByRole("alert");
  expect(screen.getByText("review")).toBeTruthy();
  expect(screen.queryByText("tools:review")).toBeNull();
  expect(screen.queryByText("tools")).toBeNull();
});

it("places an exact filename before incidental skill description matches", async () => {
  const props = fixture();
  const listSkills = async () => [{ name: "documentation", pluginId: null, path: "docs",
    description: "Write README.md", enabled: true, scope: "user" as const }];
  render(<ComposerMentionMenu {...props} listSkills={listSkills} query="README.md" />);
  await screen.findByText("documentation");
  const file = await screen.findByText("README.md");
  expect(file.closest("button")?.getAttribute("aria-selected")).toBe("true");
  fireEvent.click(file);
  expect(props.onFile).toHaveBeenCalledOnce();
  expect(props.onExtension).not.toHaveBeenCalled();
});

it("selects an entire installed plugin by display name even without a skill, never bypassing package policy", async () => {
  const props = fixture();
  const listLocalPlugins = vi.fn(async () => [
    { id: "movie-kit@curated", title: "Remotion", enabled: true },
    { id: "disabled@xizhou-local", title: "Remotion", enabled: true },
    { id: "orphan@xizhou-local", title: "Remotion", enabled: true },
    { id: "tools@other", title: "Remotion", enabled: false },
  ]);
  const menu = (query: string) => <ComposerMentionMenu {...props} listLocalPlugins={listLocalPlugins} query={query} />;
  const view = render(menu("remotion"));
  fireEvent.click(await screen.findByText("Remotion"));
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({
    type: "mention", name: "movie-kit", label: "Remotion", path: "plugin://movie-kit@curated",
  });
  view.rerender(menu("movie-kit"));
  expect(screen.getByText("Remotion")).toBeTruthy();
  view.rerender(menu("other"));
  expect(screen.queryByText("other")).toBeNull();
  expect(listLocalPlugins).toHaveBeenCalledExactlyOnceWith(props.scope.cwd);
});

it("offers a real office package separately from its member and keeps the package first on exact match", async () => {
  const props = fixture();
  render(<ComposerMentionMenu {...props} query="documents" />);
  await screen.findByText("Word 文档");
  const first = screen.getAllByRole("option")[0];
  expect(first.textContent).toContain("documents");
  fireEvent.click(first);
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({
    type: "mention", name: "documents", path: "plugin://documents@openai-primary-runtime",
  });
});
