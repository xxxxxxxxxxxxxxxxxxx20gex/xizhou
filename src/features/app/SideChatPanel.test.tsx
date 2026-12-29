// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SideChatPanel } from "./SideChatPanel";
import type { SideChat } from "../runtime/useSideChat";
import { fakeTurn, settings } from "../runtime/sideChatTestFixtures";
import type { ModelChoice } from "../models/modelDirectory";

const pluginActions = { onRevealFolder: vi.fn(), managePlugins: vi.fn(), installBuiltinPlugin: vi.fn() };
const loadModels = (): ModelChoice[] => [{ model: "gpt-6.1-sol", protocol: "responses", defaults: { ...settings, modelId: "gpt-6.1-sol" } }];

afterEach(cleanup);

function fakeChat(overrides: Partial<SideChat> = {}) {
  return {
    thread: { id: "side-thread" },
    activeTabId: 1, tabs: [{ id: 1 }], selectTab: vi.fn(), addChat: vi.fn(),
    turns: [],
    running: false,
    submitting: false,
    error: "",
    draft: "", mentions: [], skills: [], images: [], catalog: { readWorkspaceFile: vi.fn() },
    modelSettings: settings, followsMain: true, setModelOverride: vi.fn(),
    setDraft: vi.fn(),
    sendDraft: vi.fn(async () => true),
    tokenUsage: null,
    plansByTurnId: {},
    activeItemTurnIds: {},
    mcpProgressByItemId: {},
    processEventsByTurnId: {},
    openChat: vi.fn(async () => true),
    close: vi.fn(async () => undefined),
    send: vi.fn(async () => true),
    interrupt: vi.fn(async () => undefined),
    reset: vi.fn(),
    subscriptionHandlers: {} as SideChat["subscriptionHandlers"],
    ...overrides,
  } as unknown as SideChat;
}

describe("SideChatPanel", () => {
  it("opens references from either speaker and keeps link errors and drafts in the side chat", async () => {
    const turn = fakeTurn("completed");
    turn.items.push(
      { type: "userMessage", id: "u", clientId: null, content: [{ type: "text", text: "查看 docs/index.md:2", text_elements: [] }] },
      { type: "agentMessage", id: "a", text: "[代码](src/app.ts#L3) · [会话](codex://threads/abc-123)", phase: "final_answer", moderation: null, memoryCitation: null, delivery: null, questions: null },
    );
    const chat = fakeChat({ draft: "未发送", turns: [turn] });
    const onOpenPath = vi.fn();
    const onOpenThread = vi.fn(async () => false);
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized onToggleMaximize={vi.fn()} onClose={vi.fn()}
      onOpenPath={onOpenPath} onOpenThread={onOpenThread} />);
    fireEvent.click(screen.getByRole("link", { name: "docs/index.md:2" }));
    fireEvent.click(screen.getByRole("link", { name: "代码" }));
    expect(onOpenPath.mock.calls).toEqual([["docs/index.md", "L2"], ["src/app.ts", "L3"]]);
    fireEvent.click(screen.getByRole("link", { name: "会话" }));
    expect(onOpenThread).toHaveBeenCalledWith("abc-123");
    expect((await screen.findByRole("alert")).textContent).toContain("无法打开该会话");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("未发送");
    expect(chat.sendDraft).not.toHaveBeenCalled();
  });

  it("selects a local model or follows the main chat without submitting a draft", async () => {
    const chat = fakeChat({ draft: "保留这条" });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("独立侧聊")).toBeTruthy();
    expect(screen.getByText("权限跟随主对话")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /侧聊模型：跟随主对话/ }));
    fireEvent.click(await screen.findByText("gpt-6.1-sol"));
    expect(chat.setModelOverride).toHaveBeenCalledWith({ ...settings, modelId: "gpt-6.1-sol" });
    expect(screen.queryByText("高级设置")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /侧聊模型：跟随主对话/ }));
    fireEvent.click(screen.getByText("跟随主对话"));
    expect(chat.setModelOverride).toHaveBeenLastCalledWith(null);
    expect(chat.sendDraft).not.toHaveBeenCalled();
  });
  it("adds a sibling from a blank or busy chat without refreshing the current tab", () => {
    const restartChat = vi.fn();
    const chat = fakeChat({ restartChat });
    const props = { chat, loadModels, maximized: false, onToggleMaximize: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<SideChatPanel {...pluginActions} {...props} />);
    const add = screen.getByRole("button", { name: "新建侧聊" });
    fireEvent.click(add);
    expect(document.activeElement).toBe(screen.getByLabelText("侧聊消息"));
    rerender(<SideChatPanel {...pluginActions} {...props} chat={{ ...chat, running: true, hasNewContext: true, turns: [fakeTurn("inProgress")] }} />);
    expect((screen.getByRole("button", { name: "读取最新主对话" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(add);
    expect(chat.addChat).toHaveBeenCalledTimes(2);
    expect(restartChat).not.toHaveBeenCalled();
    expect(chat.interrupt).not.toHaveBeenCalled();
    rerender(<SideChatPanel {...pluginActions} {...props} addingDisabled />);
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(add.hasAttribute("data-switch-lock")).toBe(true);
    fireEvent.click(add);
    expect(chat.addChat).toHaveBeenCalledTimes(2);
  });

  it("offers an empty side chat the latest reply without sending or losing the draft", () => {
    const restartChat = vi.fn().mockResolvedValue(true);
    const chat = fakeChat({ hasNewContext: true, draft: "保留", restartChat });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "读取最新回复" }));
    expect(restartChat).toHaveBeenCalledOnce();
    expect(chat.sendDraft).not.toHaveBeenCalled();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("保留");
  });
  it("wires model questions to the side-chat answer handler", async () => {
    const answerQuestions = vi.fn(async () => true);
    const chat = fakeChat({ answerQuestions, turns: [{ id: "turn", clientTurnId: null, rootTurnId: null, itemsView: "full", status: "completed", error: null, startedAt: 1, completedAt: 2, durationMs: 1000, items: [{ type: "agentMessage", id: "question", text: "请选择", phase: "final_answer", moderation: null, memoryCitation: null, delivery: null, questions: [{ title: "方向", options: ["方案 A", "方案 B"] }] }] }] });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "方案 A" }));
    fireEvent.click(screen.getByRole("button", { name: "发送回答" }));
    await waitFor(() => expect(answerQuestions).toHaveBeenCalledWith(expect.stringContaining("<send_user_message_question_reply>")));
  });
  it("does not send Enter used to confirm IME composition", async () => {
    const chat = fakeChat({ draft: "中文" });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "中文" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", isComposing: true });
    expect(chat.sendDraft).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await waitFor(() => expect(chat.sendDraft).toHaveBeenCalledTimes(1));
  });
  it("submits text through the isolated side-chat session", async () => {
    const chat = fakeChat({ draft: "解释这个改动" });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "下一条草稿" } });
    expect(chat.setDraft).toHaveBeenCalledWith("下一条草稿");
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(chat.sendDraft).toHaveBeenCalledTimes(1));
  });

  it("exposes close and maximize controls without changing the composer", () => {
    const onClose = vi.fn();
    const onToggleMaximize = vi.fn();
    render(<SideChatPanel {...pluginActions} chat={fakeChat()} loadModels={loadModels} maximized={false} onToggleMaximize={onToggleMaximize} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "最大化侧边栏" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭侧边聊天" }));
    expect(onToggleMaximize).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("keeps focus on the current task if another tab's review starts late", async () => {
    let finish!: (ok: boolean) => void;
    const runThreadCommand = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const props = { loadModels, maximized: false, onToggleMaximize: vi.fn(), onClose: vi.fn() };
    const panel = (chat: SideChat) => <><input aria-label="主消息" /><SideChatPanel {...pluginActions} {...props} chat={chat} /></>;
    const { rerender } = render(panel(fakeChat({ draft: "/review", runThreadCommand })));
    fireEvent.keyDown(screen.getByLabelText("侧聊消息"), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "开始审查" }));
    expect(runThreadCommand).toHaveBeenCalledOnce();
    rerender(panel(fakeChat({ activeTabId: 2 })));
    const main = screen.getByLabelText("主消息");
    main.focus();
    await act(async () => finish(true));
    expect(document.activeElement).toBe(main);
  });

  it("does not move focus into a side chat restored with its parent", () => {
    render(<SideChatPanel {...pluginActions} chat={fakeChat()} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    expect(document.activeElement).not.toBe(screen.getByLabelText("侧聊消息"));
  });

  it("lets the shortcut focus the pending input and respects later focus changes", () => {
    const inputRef = { current: null as HTMLTextAreaElement | null };
    const props = { inputRef, loadModels, maximized: false, onToggleMaximize: vi.fn(), onClose: vi.fn() };
    const panel = (chat: SideChat) => <><input aria-label="主消息" /><SideChatPanel {...pluginActions} {...props} chat={chat} /></>;
    const { rerender } = render(panel(fakeChat({ thread: null })));
    const main = screen.getByLabelText("主消息");
    main.focus();
    inputRef.current?.focus();
    expect(document.activeElement).toBe(screen.getByLabelText("侧聊消息"));
    main.focus();
    rerender(panel(fakeChat()));
    expect(document.activeElement).toBe(main);
  });

  it("does not submit while the ephemeral thread is still preparing", () => {
    const chat = fakeChat({ thread: null });
    render(<SideChatPanel {...pluginActions} chat={chat} loadModels={loadModels} maximized={false} onToggleMaximize={vi.fn()} onClose={vi.fn()} />);
    const textbox = screen.getByRole("textbox");
    expect((textbox as HTMLTextAreaElement).readOnly).toBe(true);
    expect((screen.getByRole("button", { name: "发送" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(textbox, { target: { value: "不会丢失" } });
    expect(chat.sendDraft).not.toHaveBeenCalled();
  });
});
