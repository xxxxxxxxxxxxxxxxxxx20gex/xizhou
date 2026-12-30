// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { project, projectClient } from "../threads/projectFixtures";
import { useSidebarProjects } from "../threads/useSidebarProjects";
import { ThreadHistoryList } from "../threads/ThreadHistoryList";
import { ModelQuickPicker } from "../models/ModelQuickPicker";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { afterEach, expect, it, vi } from "vitest";
import type { ProviderSettings } from "../models/types";
import { useAppController } from "./useAppController";
import { ThreadRevertHistoryError } from "../runtime/useThreadRevert";
import type { KeyboardEvent } from "react";

const channelSettings: ProviderSettings = {
  schemaVersion: 2,
  activeChannelId: "openai-1",
  channels: [{
    id: "openai-1",
    vendor: "openai",
    name: "OpenAI 官方",
    baseUrl: "https://api.openai.com/v1",
    catalog: { kind: "vendorDefault" },
    conversation: { modelId: "gpt-test", reasoningEffort: "low", reasoningSummary: null, verbosity: null, serviceTier: "default" },
  }],
};

const session = vi.hoisted(() => ({
  threadSettings: null as import("../approvals/permissionModes").ThreadPermissions | null,
  thread: { id: "thread-1", cwd: "C:/work" } as { id: string; cwd: string } | null,
  codexHome: "C:/CS",
  startNewTask: vi.fn(),
  skillsRevision: 0,
  listSkills: vi.fn(async (): Promise<import("../../generated/app-server/v2/SkillMetadata").SkillMetadata[]> => []),
  turns: [{ id: "t", status: "completed", items: [{ type: "userMessage", id: "u" }] }],
  revertLastMessage: vi.fn(async () => {}),
  send: vi.fn(async () => true),
  queue: vi.fn(() => true),
  running: false,
  getProjectFolders: undefined as import("../runtime/projectWorkspace").ProjectFolders | undefined,
  onThreadCreated: undefined as ((id: string) => void) | undefined,
  canSteer: true,
  steer: vi.fn(async () => true),
  selectModel: vi.fn(),
  currentThreadId: (): string | null => session.thread?.id ?? null,
  getThreadGoal: vi.fn(async () => null),
  sideChat: { hasContent: vi.fn(() => false) },
  acquireRuntimeChange: vi.fn(() => () => {}),
  restart: vi.fn(async () => true),
  listModels: vi.fn(async () => []),
  removeQueued: vi.fn(async () => {}),
}));
let projects = projectClient();
vi.mock("@tauri-apps/plugin-dialog", () => ({ confirm: vi.fn() }));
vi.mock("../runtime/useAgentSession", () => ({
  useAgentSession: (...args: Parameters<typeof import("../runtime/useAgentSession").useAgentSession>) => {
    session.onThreadCreated = args[6];
    const sidebarProjects = useSidebarProjects(session.codexHome, projects);
    session.getProjectFolders = sidebarProjects.getProjectFolders;
    return { ...session, sidebarProjects, conversation: args[0] };
  },
}));
vi.mock("../../shared/useDropPaths", () => ({ useDropPaths: vi.fn() }));
afterEach(() => { cleanup(); projects = projectClient(); vi.unstubAllGlobals(); localStorage.clear(); vi.clearAllMocks(); session.send.mockReset(); session.running = false; session.thread = { id: "thread-1", cwd: "C:/work" }; session.codexHome = "C:/CS"; });

it("resolves configured sources by home and exact folder and attaches the selected directory from another source", async () => {
  const roots = ["C:/work", "D:/notes"];
  localStorage.setItem("codex-shell.sidebar-projects:c:/cs", JSON.stringify({
    added: ["c:/work"], removed: [], configured: [{ name: "work", folders: roots }],
  }));
  const { result, rerender } = renderHook(useAppController);
  const resolve = session.getProjectFolders!;
  expect(resolve("\\\\?\\D:\\NOTES")).toEqual(roots);
  expect(resolve("C:/work/child")).toBeUndefined();
  expect(result.current.projectFolders).toEqual(roots);
  act(() => result.current.setDraft("查看 @design"));
  act(() => result.current.selectMention({ root: "D:/notes", path: "design", match_type: "directory", file_name: "design", score: 1, indices: null }));
  expect(result.current.mentions).toEqual([{ name: "design", path: "D:/notes/design", directory: true }]);
  expect(result.current.draft.trim()).toBe("查看");
  session.codexHome = "D:/other";
  rerender();
  expect(resolve("C:/work")).toBeUndefined();
  session.codexHome = "C:/CS";
  rerender();
  expect(resolve("C:/work")).toEqual(roots);
  await act(async () => { await result.current.sidebarProjects.configure("c:/work", "", ["C:/work"]); });
  expect(resolve("D:/notes")).toBeUndefined();
});

it("keeps separate drafts and references through navigation and discards them on directory change", () => {
  const { result, rerender } = renderHook(useAppController);
  act(() => {
    result.current.setDraft("A");
    result.current.setImages([{ name: "a.png", path: "C:/a.png" }]);
    result.current.setComposerIntent("plan");
  });
  session.thread = { id: "b", cwd: "C:/work" };
  rerender();
  expect(result.current.draft).toBe("");
  expect(result.current.images).toEqual([]);
  act(() => result.current.setDraft("B"));
  session.thread = { id: "thread-1", cwd: "C:/work" };
  rerender();
  expect(result.current.draft).toBe("A");
  expect(result.current.composerIntent).toBe("plan");
  expect(result.current.images).toHaveLength(1);
  session.codexHome = "D:/other";
  rerender();
  expect(result.current.draft).toBe("");
});

it("applies the new daily workspace only to ordinary drafts and leaves existing sessions and projects alone", async () => {
  const { result, rerender } = renderHook(useAppController);
  const next = { rootPaths: ["C:/default", "D:/daily"], rootPath: "D:/daily", path: "D:/daily/2026-12-16", custom: true, error: null };
  act(() => result.current.applyWorkspace(next));
  expect(result.current.currentProjectPath).toBe("C:/work");
  session.thread = null;
  rerender();
  expect(result.current.currentProjectPath).toBe(next.path);
  await act(async () => { await result.current.changeProject("D:/OKR"); });
  act(() => result.current.applyWorkspace({ ...next, custom: false, rootPath: "C:/default", path: "C:/default/2026-12-16" }));
  expect(result.current.currentProjectPath).toBe("D:/OKR");
  await act(async () => { await result.current.changeProject(null); });
  expect(result.current.currentProjectPath).toBe("C:/default/2026-12-16");
});

it("refreshes the date for a new chat without letting a late read undo a directory switch", async () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  const today = { rootPaths: ["C:/default"], rootPath: "C:/default", path: "C:/default/2026-12-16", custom: false, error: null };
  const invoke = vi.fn().mockResolvedValue(today);
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
  await act(async () => { result.current.startNewTask(); });
  expect(invoke).toHaveBeenCalledWith("get_default_project_directory", {}, undefined);
  expect(result.current.currentProjectPath).toBe(today.path);
  await act(async () => {
    result.current.startNewTask();
    result.current.applyWorkspace({ ...today, rootPath: "D:/work", path: "D:/work/2026-12-16", custom: true });
  });
  expect(result.current.currentProjectPath).toBe("D:/work/2026-12-16");
});

it("switches project drafts independently and adopts only the created project's draft", async () => {
  session.thread = null;
  const { result, rerender } = renderHook(useAppController);
  act(() => result.current.setDraft("普通草稿"));
  await act(async () => { await result.current.startNewTask("D:/A"); });
  expect(result.current.draft).toBe("");
  expect(result.current.currentProjectPath).toBe("D:/A");
  act(() => result.current.setDraft("A"));
  await act(async () => { await result.current.startNewTask("D:/B"); });
  expect(result.current.draft).toBe("");
  act(() => result.current.setDraft("B"));
  await act(async () => { await result.current.startNewTask("d:/a"); });
  expect(result.current.draft).toBe("A");
  act(() => {
    session.thread = { id: "created-a", cwd: "D:/A" };
    session.onThreadCreated!("created-a");
  });
  expect(result.current.draft).toBe("A");
  session.thread = null;
  rerender();
  expect(result.current.draft).toBe("普通草稿");
  await act(async () => { await result.current.startNewTask("D:/A"); });
  expect(result.current.draft).toBe("");
  await act(async () => { await result.current.startNewTask("D:/B"); });
  expect(result.current.draft).toBe("B");
});

it("keeps separate drafts and file roots for the same repository under two projects", async () => {
  session.thread = null;
  projects = projectClient([
    project("wave", "wave", ["D:/wave", "D:/ui"]),
    project("usage", "网关消费展示", ["D:/wave", "D:/reports"]),
  ]);
  const { result } = renderHook(useAppController);
  await waitFor(() => expect(result.current.sidebarProjects.index.has("id:wave")).toBe(true));
  await act(async () => { await result.current.startNewTask("D:/wave", "id:wave"); });
  act(() => result.current.setDraft("release"));
  expect(result.current.projectFolders).toEqual(["D:/wave", "D:/ui"]);
  await act(async () => { await result.current.startNewTask("D:/wave", "id:usage"); });
  expect(result.current.pendingProjectName).toBe("网关消费展示");
  expect(result.current.projectFolders).toEqual(["D:/wave", "D:/reports"]);
  expect(result.current.draft).toBe("");
  await act(async () => { await result.current.startNewTask("D:/wave", "id:wave"); });
  expect(result.current.draft).toBe("release");
  expect(projects.createProject).not.toHaveBeenCalled();
});

it("moves a draft when selecting a folder, clears old file references and preserves an occupied destination", async () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  act(() => {
    result.current.setDraft("未发");
    result.current.setMentions([{ path: "C:/old/report.txt", name: "report.txt" }]);
  });
  await act(async () => { await result.current.changeProject("D:/A"); });
  expect(result.current.draft).toBe("未发");
  expect(result.current.mentions).toEqual([]);
  await act(async () => { await result.current.startNewTask(); });
  expect(result.current.draft).toBe("");
  act(() => result.current.setDraft("第二条"));
  await act(async () => { await result.current.changeProject("D:/A"); });
  expect(result.current.draft).toBe("未发");
  await act(async () => { await result.current.startNewTask(); });
  expect(result.current.draft).toBe("第二条");
});

it("immediately enrolls a homepage selection and restores a previously removed project", async () => {
  session.thread = null;
  localStorage.setItem("codex-shell.sidebar-projects:c:/cs", JSON.stringify({ removed: ["d:/okr"], added: [] }));
  const { result, rerender } = renderHook(useAppController);
  await act(async () => { await result.current.changeProject("D:/OKR"); });
  expect(result.current.pendingProjectPath).toBe("D:/OKR");
  expect(result.current.sidebarProjects.removed).toEqual([]);
  expect(result.current.sidebarProjects.added).toEqual(["id:1"]);
  act(() => result.current.sidebarProjects.remove("id:1"));
  session.thread = { id: "created", cwd: "D:/OKR" };
  rerender();
  expect(result.current.sidebarProjects.removed).toEqual(["id:1", "d:/okr"]);
  await act(async () => { await result.current.changeProject("D:/other"); });
  expect(result.current.sidebarProjects.added).toEqual([]);
});

it("renders the selected project and its new session without waiting for a model reply", async () => {
  session.thread = null;
  localStorage.setItem("codex-shell.sidebar-projects:c:/cs", JSON.stringify({ removed: ["d:/okr"], added: [] }));
  const noop = () => {};
  function Workbench() {
    const app = useAppController();
    const threads = session.thread ? [{ ...session.thread, name: "new session", preview: "", updatedAt: 1, section: null }] as Thread[] : [];
    return <><button onClick={() => app.changeProject("D:/OKR")}>首页选择</button><ThreadHistoryList projects={app.sidebarProjects} threads={threads} archived={false} activeThreadId={session.thread?.id ?? null} loading={false} error="" disabled={false} actionThreadId={null} runningThreadIds={new Set()} hasMore={false} onOpen={noop} onRename={noop} onTogglePin={noop} onArchive={noop} onUnarchive={noop} onDelete={noop} onShowArchived={noop} onLoadMore={noop} /></>;
  }
  const view = render(<Workbench />);
  await act(async () => { fireEvent.click(screen.getByText("首页选择")); });
  expect(screen.getByText("OKR")).toBeTruthy();
  session.thread = { id: "new", cwd: "D:/OKR" };
  view.rerender(<Workbench />);
  expect(screen.getByRole("button", { name: "new session" })).toBeTruthy();
});

it("keeps project membership when clearing the composer selection", async () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  await act(async () => { await result.current.changeProject("D:/new"); });
  await act(async () => { await result.current.changeProject(null); });
  expect(result.current.pendingProjectPath).toBeNull();
  expect(result.current.sidebarProjects.added).toEqual(["id:1"]);
});

it("preserves the previous selection when project enrollment cannot be saved", async () => {
  session.thread = null;
  const { result } = renderHook(useAppController);
  await act(async () => { await result.current.changeProject("D:/old"); });
  projects.createProject.mockRejectedValueOnce(new Error("无法保存"));
  await act(async () => { await result.current.changeProject("D:/new"); });
  expect(result.current.pendingProjectPath).toBe("D:/old");
  expect(result.current.sidebarProjects.error).toContain("无法保存");
});

it("does not save a project against an unknown runtime home", async () => {
  session.thread = null;
  session.codexHome = "";
  const { result } = renderHook(useAppController);
  await act(async () => { await result.current.changeProject("D:/new"); });
  expect(result.current.pendingProjectPath).toBeNull();
  expect(result.current.uiError).toContain("运行环境尚未准备好");
  expect(result.current.sidebarProjects.added).toEqual([]);
});

it("only revalidates selected skills when their source changes", async () => {
  const { result, rerender } = renderHook(useAppController);
  session.skillsRevision++;
  rerender();
  act(() => result.current.toggleSkill({ name: "image-gen", path: "C:/CS/skills/image-gen/SKILL.md" }));
  expect(session.listSkills).not.toHaveBeenCalled();
  session.codexHome = "D:/new";
  await act(async () => { rerender(); });
  expect(session.listSkills).not.toHaveBeenCalled();
  expect(result.current.skills).toEqual([]);
  session.skillsRevision = 0;
});

it("removes the native office reference when the last source is disabled", async () => {
  const { result, rerender } = renderHook(useAppController);
  const word = { name: "documents", pluginId: "documents@openai-primary-runtime", path: "word",
    enabled: true, scope: "user" as const, description: "" };
  const guide = { ...word, name: "xizhou-office:office", pluginId: "xizhou-office@xizhou-builtin", path: "guide" };
  const plugin = { type: "mention" as const, name: "xizhou-office", path: "plugin://xizhou-office@xizhou-builtin" };
  act(() => result.current.selectExtension(plugin));
  session.listSkills.mockResolvedValueOnce([word, guide]).mockResolvedValueOnce([{ ...word, enabled: false }, guide]);
  session.skillsRevision++;
  await act(async () => rerender());
  expect(result.current.skills).toEqual([{ ...plugin, offset: 0 }]);
  session.skillsRevision++;
  await act(async () => rerender());
  expect(result.current.skills).toEqual([]);
  session.skillsRevision = 0;
});

it("keeps the draft, deduplicates selected plugins and restores the native reference during editing", async () => {
  const { result } = renderHook(useAppController);
  const plugin = { type: "mention" as const, name: "docs", path: "plugin://docs@xizhou-local" };
  act(() => { result.current.setDraft("帮忙检查 @doc"); });
  expect(result.current.mentionQuery).toBe("doc");
  act(() => { result.current.selectExtension(plugin); result.current.selectExtension(plugin); });
  expect(result.current.draft).toBe("帮忙检查 ");
  expect(result.current.mentions).toEqual([]);
  expect(result.current.skills).toEqual([{ ...plugin, offset: "帮忙检查 ".length }]);
  session.skillsRevision++;
  await act(async () => { result.current.toggleSkill(plugin); result.current.setDraft(""); });
  act(() => { result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [
    { type: "text", text: "原消息", text_elements: [] }, plugin,
  ] }); });
  expect(result.current.draft).toBe("原消息");
  expect(result.current.skills).toEqual([plugin]);
  session.skillsRevision = 0;
});

it.each(["click", "Enter"])("preserves text, image annotations and attachments when selecting /skills via %s", async (method) => {
  const { result } = renderHook(useAppController);
  const text = "请调整图片\n图像：screen.png\n1. (x: 71.9%, y: 20.3%) 修改这里\n";
  const images = [{ name: "screen.png", url: "data:image/png;base64,AA==" }];
  const files = [{ name: "notes.md", path: "C:/work/notes.md" }];
  act(() => { result.current.setDraft(`${text}/skills`); result.current.setImages(images); result.current.setMentions(files); });
  expect(result.current.slashMenuVisible).toBe(true);
  await act(async () => {
    if (method === "click") await result.current.runSlashCommand("skills");
    else result.current.handleComposerKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLTextAreaElement>);
  });
  expect(result.current.commandPanel).toBe("skills");
  expect(result.current.draft).toBe(text);
  act(() => result.current.toggleSkill({ name: "image-gen", path: "C:/skills/image-gen/SKILL.md" }));
  expect(result.current.draft).toBe(text);
  expect(result.current.images).toEqual(images);
  expect(result.current.mentions).toEqual(files);
  expect(result.current.skills).toHaveLength(1);
});

it("returns focus to the inline editor on Escape after the first selected skill replaced the textarea", async () => {
  const { result } = renderHook(useAppController);
  const composer = document.createElement("div");
  const input = document.createElement("textarea");
  composer.append(input);
  document.body.append(composer);
  result.current.composerRef.current = composer;
  try {
    input.focus();
    act(() => result.current.setDraft("前文 /skills"));
    await act(() => result.current.runSlashCommand("skills"));
    const editor = document.createElement("div");
    editor.className = "composer-input";
    editor.tabIndex = 0;
    editor.append(document.createElement("span"), "前文 ");
    input.replaceWith(editor);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(result.current.commandPanel).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(window.getSelection()?.anchorOffset).toBe(editor.childNodes.length);
  } finally {
    composer.remove();
  }
});

it("dismisses the slash menu with Escape without changing the draft", () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("保留正文\n/skills"));
  act(() => result.current.handleComposerKeyDown({ key: "Escape", nativeEvent: { isComposing: false }, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLTextAreaElement>));
  expect(result.current.draft).toBe("保留正文\n/skills");
  expect(result.current.slashMenuVisible).toBe(false);
});

it("consumes a standalone /skills but preserves drafts opened from the add menu", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("/skills"));
  await act(() => result.current.runSlashCommand("skills"));
  expect(result.current.draft).toBe("");
  act(() => result.current.setDraft("正文 /skills"));
  await act(() => result.current.runSlashCommand("skills", "", false));
  expect(result.current.draft).toBe("正文 /skills");
});

it("saves model preferences without activating another channel or restarting Core", async () => {
  const { result } = renderHook(useAppController);
  const target = { ...channelSettings.channels[0], id: "openai-2", name: "Alternate" };
  act(() => { result.current.setSettings({ ...channelSettings, channels: [...channelSettings.channels, target] }); result.current.setSettingsOpen(true); });
  await act(() => result.current.saveAdvancedModelSettings({ conversation: target.conversation, channelId: target.id, requiresRestart: false }));
  expect(result.current.settings.activeChannelId).toBe(channelSettings.activeChannelId);
  expect(result.current.settingsOpen).toBe(false);
  expect(session.restart).not.toHaveBeenCalled();
  expect(session.selectModel).not.toHaveBeenCalled();
});

it("saves header width and settings edits without resetting each other", async () => {
  const { result } = renderHook(useAppController);
  expect(result.current.personalization.uiAnimations).toBe(true);
  await act(() => result.current.savePersonalization({ theme: "dark", customInstructions: "keep", taskNotifications: false, uiAnimations: false }));
  await act(() => result.current.savePersonalization({ contentWidth: "wide" }));
  expect(result.current.personalization).toEqual({ theme: "dark", customInstructions: "keep", contentWidth: "wide", smartTitles: true, taskNotifications: false, uiAnimations: false });
  await act(() => result.current.savePersonalization({ theme: "light", customInstructions: "edited" }));
  expect(result.current.personalization.contentWidth).toBe("wide");
  expect(result.current.personalization.taskNotifications).toBe(false);
});

it("opens settings on the requested section and reopens after closing", () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.openPreferences("providers"));
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("providers");
  act(() => result.current.openPreferences());
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("personalization");
  act(() => result.current.setPreferencesOpen(false));
  expect(result.current.preferencesOpen).toBe(false);
  act(() => result.current.openPreferences("runtime"));
  expect(result.current.preferencesOpen).toBe(true);
  expect(result.current.preferencesSection).toBe("runtime");
});

it("restores a message without overwriting an existing draft", () => {
  const { result } = renderHook(useAppController);
  const message = { type: "userMessage" as const, id: "u", clientId: null, content: [{ type: "text" as const, text: "original", text_elements: [] }] };
  act(() => result.current.editLastMessage(message));
  expect(result.current.draft).toBe("original");
  expect(result.current.commandNotice).toBe("");
  act(() => result.current.setDraft("new draft"));
  act(() => result.current.editLastMessage(message));
  expect(result.current.draft).toBe("new draft");
  expect(result.current.uiError).toContain("草稿");
});

it("reverts before resending the edited message", async () => {
  const { result } = renderHook(useAppController);
  const message = { type: "userMessage" as const, id: "u", clientId: null, content: [{ type: "text" as const, text: "original", text_elements: [] }] };
  act(() => result.current.editLastMessage(message));
  act(() => result.current.setDraft("edited"));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.revertLastMessage).toHaveBeenCalledWith("thread-1", "t", [
    { type: "text", text: "edited", text_elements: [] },
  ]);
  expect(session.send.mock.invocationCallOrder[0]).toBeGreaterThan(session.revertLastMessage.mock.invocationCallOrder[0]);
  expect(result.current.draft).toBe("");
});

it("keeps the edit draft when history revert fails", async () => {
  session.revertLastMessage.mockRejectedValueOnce(new Error("revert failed"));
  const { result } = renderHook(useAppController);
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "keep", text_elements: [] }] }));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.send).not.toHaveBeenCalled();
  expect(result.current.draft).toBe("keep");
  expect(result.current.editingMessage).not.toBeNull();
});

it("checks the replacement size before reverting a message with an attached plugin", async () => {
  const { result } = renderHook(useAppController);
  const plugin = { type: "mention" as const, name: "docs", path: "plugin://docs@xizhou-local" };
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [
    { type: "text", text: "original", text_elements: [] }, plugin,
  ] }));
  act(() => result.current.setDraft("字".repeat(2700)));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.revertLastMessage).not.toHaveBeenCalled();
  expect(result.current.uiError).toContain("UTF-8");
  expect(result.current.editingMessage).not.toBeNull();
  expect(result.current.skills).toEqual([plugin]);
  act(() => result.current.setDraft("short"));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.revertLastMessage).toHaveBeenCalledWith("thread-1", "t", [
    { type: "text", text: "short", text_elements: [] }, plugin,
  ]);
});

it("clears the edit target but keeps the draft when revert committed and hydration failed", async () => {
  session.revertLastMessage.mockRejectedValueOnce(new ThreadRevertHistoryError("offline"));
  const { result } = renderHook(useAppController);
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "keep", text_elements: [] }] }));
  await act(() => result.current.submitWithMode("queue"));
  expect(result.current.editingMessage).toBeNull();
  expect(result.current.draft).toBe("keep");
  expect(session.send).not.toHaveBeenCalled();
});

it.each(["queue", "steer"] as const)("preserves newer text and attachments after %s confirmation", async (mode) => {
  const { result } = renderHook(useAppController);
  act(() => { result.current.setDraft("A"); result.current.setImages([{ name: "old", path: "C:/old.png" }]); });
  let finish!: (value: boolean) => void;
  const response = new Promise<boolean>(resolve => { finish = resolve; });
  if (mode === "queue") session.send.mockReturnValueOnce(response);
  else session.steer.mockReturnValueOnce(response);
  let done!: Promise<void>;
  act(() => { done = result.current.submitWithMode(mode); });
  act(() => { result.current.setDraft("B"); result.current.setImages(current => [...current, { name: "new", path: "C:/new.png" }]); });
  await act(async () => { finish(true); await done; });
  expect(result.current.draft).toBe("B");
  expect(result.current.images.map(image => image.name)).toEqual(["new"]);
});

it.each(["text", "attachment", "thread"] as const)("cancels a pending /plan after a change to the %s", async change => {
  const { result, rerender } = renderHook(useAppController);
  const image = { name: "a", path: "a.png" };
  act(() => { result.current.setDraft("/plan A"); result.current.setImages([image]); });
  let finish!: () => void;
  session.getThreadGoal.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(null); }));
  session.send.mockResolvedValue(false);
  let done!: Promise<void>;
  act(() => { done = result.current.submitWithMode("queue"); });
  if (change === "text") act(() => result.current.setDraft("/plan AB"));
  if (change === "attachment") act(() => result.current.setImages([]));
  if (change === "thread") {
    session.thread = { id: "other", cwd: "D:/other" };
    rerender();
    act(() => result.current.setDraft("other"));
  }
  await act(async () => { finish(); await done; });
  session.send.mockResolvedValue(true);
  if (change === "thread") {
    expect(result.current.draft).toBe("other");
    expect(result.current.uiError).toBe("");
    session.thread = { id: "thread-1", cwd: "C:/work" };
    rerender();
  }
  expect(result.current.draft).toBe(change === "text" ? "/plan AB" : "/plan A");
  expect(result.current.images).toEqual(change === "attachment" ? [] : [image]);
  expect(session.send).not.toHaveBeenCalled();
  if (change !== "thread") expect(result.current.uiError).toContain("重新发送");
  expect(result.current.composerIntent).toBe("default");
});

it("does not restore a duplicate draft when two submit events reach the same message", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("hello"));
  session.send.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await act(async () => {
    await Promise.all([result.current.submitWithMode("queue"), result.current.submitWithMode("queue")]);
  });
  expect(session.send).toHaveBeenCalledOnce();
  expect(result.current.draft).toBe("");
});

it("keeps a late history edit failure out of the new thread", async () => {
  let fail!: (error: Error) => void;
  session.revertLastMessage.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  const { result, rerender } = renderHook(useAppController);
  act(() => result.current.editLastMessage({ type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "keep", text_elements: [] }] }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.submitWithMode("queue"); });
  session.thread = { id: "other", cwd: "D:/other" };
  rerender();
  await act(async () => { fail(new ThreadRevertHistoryError("stale")); await pending; });
  expect(result.current.uiError).toBe("");
  expect(session.send).not.toHaveBeenCalled();
});

it("ignores a delayed goal query error after switching threads", async () => {
  let fail!: (error: Error) => void;
  session.getThreadGoal.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  const { result, rerender } = renderHook(useAppController);
  session.thread = { id: "other", cwd: "D:/other" };
  rerender();
  await act(async () => { fail(new Error("stale")); });
  expect(result.current.uiError).toBe("");
});

it("submits an unchanged /plan once and restores it once on failure", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("/plan A"));
  session.getThreadGoal.mockClear();
  session.send.mockResolvedValueOnce(false);
  await act(async () => {
    await Promise.all([result.current.submitWithMode("queue"), result.current.submitWithMode("queue")]);
  });
  expect(session.getThreadGoal).toHaveBeenCalledOnce();
  expect(session.send).toHaveBeenCalledOnce();
  expect(session.send).toHaveBeenCalledWith("A", [], [], "plan", []);
  expect(result.current.draft).toBe("/plan A");
  await act(() => result.current.submitWithMode("queue"));
  expect(result.current.draft).toBe("");
});

it("clears the draft immediately and restores a failed submission to its owner with new edits", async () => {
  const { result, rerender } = renderHook(useAppController);
  let finish!: (value: boolean) => void;
  session.send.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  act(() => {
    result.current.setDraft("original");
    result.current.setImages([{ name: "a", path: "a.png" }]);
    result.current.setComposerIntent("plan");
  });
  let receipt!: Promise<void>;
  act(() => { receipt = result.current.submitWithMode("queue"); });
  expect(session.send).toHaveBeenCalledWith("original", [], [], "plan", [{ name: "a", path: "a.png" }]);
  expect(session.queue).not.toHaveBeenCalled();
  expect(result.current.draft).toBe("");
  expect(result.current.images).toEqual([]);
  act(() => { result.current.setDraft("new"); });
  session.thread = { id: "other", cwd: "C:/work" };
  rerender();
  await act(async () => { finish(false); await receipt; });
  expect(result.current.draft).toBe("");
  session.thread = { id: "thread-1", cwd: "C:/work" };
  rerender();
  expect(result.current.draft).toBe("new\n\noriginal");
  expect(result.current.images).toEqual([{ name: "a", path: "a.png" }]);
});

it("keeps follow-ups while creating a thread and only clears them after local enqueue", async () => {
  session.running = true;
  session.thread = null;
  const { result } = renderHook(useAppController);
  act(() => result.current.setDraft("next"));
  await act(() => result.current.submitWithMode("queue"));
  expect(session.queue).not.toHaveBeenCalled();
  expect(result.current.draft).toBe("next");
  act(() => {
    session.thread = { id: "started", cwd: "C:/work" };
    session.onThreadCreated!("started");
  });
  session.queue.mockReturnValueOnce(false);
  await act(() => result.current.submitWithMode("queue"));
  expect(result.current.draft).toBe("next");
  await act(() => result.current.submitWithMode("queue"));
  expect(session.queue).toHaveBeenCalledWith("next", [], [], "default", []);
  expect(session.send).not.toHaveBeenCalled();
  expect(result.current.draft).toBe("");
});

it("keeps both messages if typing begins during withdrawal", async () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  const queued = { id: "queued", text: "original", mentions: [], images: [],
    skills: [{ name: "check", path: "check", label: "检查", offset: 2 }], collaborationMode: "default" as const,
    settings: { ...channelSettings.channels[0].conversation, modelId: "old" }, permissionMode: "read" as const, approvalReviewer: "user" as const };
  await act(async () => {
    const done = result.current.editQueuedTurn(queued);
    result.current.setDraft("new");
    await done;
  });
  expect(result.current.draft).toContain("original");
  expect(result.current.skills).toEqual([{ ...queued.skills[0], offset: result.current.draft.indexOf("original") + 2 }]);
  expect(result.current.draft).toContain("new");
  expect(result.current.conversation.modelId).toBe("gpt-test");
  expect(session.selectModel).not.toHaveBeenCalled();
  expect(result.current.permissionMode).toBe("full");
});

it("does not move a queued message into the draft when native cancellation fails", async () => {
  session.removeQueued.mockRejectedValueOnce(new Error("cannot cancel"));
  const { result } = renderHook(useAppController);
  const queued = { id: "queued", text: "original", mentions: [], images: [], skills: [], collaborationMode: "default" as const };
  await act(async () => { await expect(result.current.editQueuedTurn(queued)).rejects.toThrow("cannot cancel"); });
  expect(result.current.draft).toBe("");
});

it("uses only saved local choices on open and after a channel edit", () => {
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  const picker = () => <ModelQuickPicker settings={result.current.conversation} loadModels={result.current.loadModels} onChange={result.current.changeModelSettings} onClose={vi.fn()} />;
  const view = render(picker());
  fireEvent.click(screen.getByText("gpt-test"));
  expect(session.selectModel).toHaveBeenCalledWith(expect.objectContaining({ modelId: "gpt-test", reasoningEffort: "low" }));
  act(() => result.current.setSettings({ ...channelSettings, channels: [] }));
  view.rerender(picker());
  expect(screen.getByText("暂无可选模型")).toBeTruthy();
  expect(session.listModels).not.toHaveBeenCalled();
});

it("keeps the effort picker bound to its thread during a compatibility restart", async () => {
  const { result, rerender } = renderHook(useAppController);
  const channel = channelSettings.channels[0];
  const model = { id: "claude-sonnet-5-6", protocol: "claude" as const };
  act(() => result.current.setSettings({ ...channelSettings, channels: [{
    ...channel, catalog: { kind: "gateway", models: [model] },
    conversation: { ...channel.conversation, modelId: model.id, reasoningEffort: null },
  }] }));
  const target = result.current.effortTarget;
  let resume!: () => void;
  session.restart.mockImplementationOnce(() => new Promise(resolve => { resume = () => resolve(true); }));
  let save!: Promise<boolean>;
  await act(async () => { save = result.current.applyEffort("high"); });
  session.thread = null;
  rerender();
  expect(result.current.effortTarget).toEqual(target);
  session.thread = { id: "thread-1", cwd: "C:/work" };
  await act(async () => { resume(); expect(await save).toBe(true); });
  expect(result.current.effortTarget).toEqual(target);
  session.thread = { id: "thread-2", cwd: "C:/work" };
  rerender();
  expect(result.current.effortTarget.threadId).toBe("thread-2");
});

it("persists translated effort on the selected route and clears only that override", async () => {
  const { result } = renderHook(useAppController);
  const channel = channelSettings.channels[0];
  const models = [{ id: "claude-sonnet-5-6", protocol: "claude" as const }, { id: "other", protocol: "chat" as const, effort: "low" }];
  const conversation = { ...channel.conversation, modelId: models[0].id, reasoningEffort: null };
  act(() => result.current.setSettings({ ...channelSettings, channels: [{ ...channel, catalog: { kind: "gateway", models }, conversation }] }));
  const input = { conversation, channelId: channel.id, requiresRestart: true };
  act(() => result.current.setSettingsOpen(true));
  session.sideChat.hasContent.mockReturnValueOnce(true);
  vi.mocked(confirm).mockResolvedValueOnce(false);
  await act(() => result.current.saveAdvancedModelSettings({ ...input, routeEffort: "high" }));
  expect(result.current.settingsOpen).toBe(true);
  expect(session.restart).not.toHaveBeenCalled();
  expect(session.selectModel).not.toHaveBeenCalled();
  expect(result.current.settings.channels[0].catalog).toEqual({ kind: "gateway", models });
  await act(() => result.current.saveAdvancedModelSettings({ ...input, routeEffort: "high" }));
  expect(result.current.settingsOpen).toBe(false);
  expect(result.current.settings.channels[0].catalog).toEqual({ kind: "gateway", models: [{ ...models[0], effort: "high" }, models[1]] });
  await act(() => result.current.saveAdvancedModelSettings({ ...input, routeEffort: null }));
  expect(result.current.settings.channels[0].catalog).toEqual({ kind: "gateway", models });
  expect(session.restart).toHaveBeenCalledTimes(2);
});

it.each(["full", "workspace", "read"] as const)("preserves %s permission when switching model and effort", async (mode) => {
  session.threadSettings = {
    activePermissionProfile: { id: { full: ":danger-full-access", workspace: ":workspace", read: ":read-only" }[mode], extends: null },
    sandboxPolicy: { type: "readOnly", networkAccess: false }, approvalPolicy: "never", approvalsReviewer: "user",
  };
  const { result } = renderHook(useAppController);
  act(() => result.current.setSettings(channelSettings));
  session.selectModel.mockClear();
  await act(() => result.current.changeModelSettings({ ...result.current.conversation, modelId: "other-model", reasoningEffort: "high" }));
  expect(result.current.permissionMode).toBe(mode);
  expect(session.selectModel).toHaveBeenCalledWith(expect.objectContaining({ modelId: "other-model", reasoningEffort: "high" }));
  expect(result.current.settings).toEqual(channelSettings);
  session.threadSettings = null;
});
it("does not clear identical text retyped while the first send is pending", async () => {
  const { result } = renderHook(useAppController);
  session.send.mockResolvedValueOnce(true);
  act(() => result.current.setDraft("same"));
  await act(async () => {
    const sent = result.current.submitWithMode("queue");
    result.current.setDraft("");
    result.current.setDraft("same");
    await sent;
  });
  expect(result.current.draft).toBe("same");
});

it("opens attachments with Ctrl+U and consumes only a bare @ after successful selection", () => {
  const { result } = renderHook(useAppController);
  const shortcut = (isComposing: boolean) => result.current.handleComposerKeyDown({
    key: "u", ctrlKey: true, nativeEvent: { isComposing }, preventDefault: vi.fn(),
  } as unknown as KeyboardEvent<HTMLTextAreaElement>);
  act(() => { result.current.setDraft("看一下@"); shortcut(true); });
  expect(result.current.commandPanel).toBeNull();
  act(() => shortcut(false));
  expect(result.current.commandPanel).toBe("attachments");
  expect(result.current.draft).toBe("看一下@");
  act(() => result.current.attachSelection(["D:/a.png", "D:/a.png"], true));
  expect(result.current.images).toEqual([]);
  expect(result.current.mentions).toEqual([{ name: "a.png", path: "D:/a.png", directory: true }]);
  expect(result.current.draft).toBe("看一下");
  act(() => result.current.setDraft("@word"));
  act(() => result.current.attachSelection(["D:/b.png"], false));
  expect(result.current.images).toHaveLength(1);
  expect(result.current.draft).toBe("@word");
});

it("places an inline skill where the mention was typed, leaving surrounding text intact", () => {
  const { result } = renderHook(useAppController);
  const skill = { name: "project-doc-audit", label: "项目文档质量治理规范", path: "audit" };
  act(() => result.current.setDraft("请用@文档"));
  act(() => result.current.selectExtension(skill));
  expect(result.current.draft).toBe("请用");
  expect(result.current.skills).toEqual([{ ...skill, offset: 2 }]);
});
