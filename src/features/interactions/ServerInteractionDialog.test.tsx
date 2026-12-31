// @vitest-environment happy-dom

import { openUrl } from "@tauri-apps/plugin-opener";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServerInteractionDialog } from "./ServerInteractionDialog";
import { ServerInteractionStore } from "./serverInteractionStore";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

afterEach(cleanup);

describe("ServerInteractionDialog", () => {
  it("identifies the requesting side tab and scopes its approval to that request", async () => {
    const store = new ServerInteractionStore();
    const request = (threadId: string) => store.request(threadId, { kind: "fileChangeApproval", params: {
      threadId, turnId: "turn", itemId: "item", startedAtMs: 1, grantRoot: "C:/work",
    } });
    const main = request("main");
    const side = request("side");
    render(<ServerInteractionDialog store={store} isMainThread={id => id === "main"}
      sideChatSource={id => id === "side" ? "侧聊 · 修改文档" : undefined} />);
    expect(screen.getByText("侧聊 · 修改文档")).toBeTruthy();
    fireEvent.click(screen.getByText("本侧聊允许"));
    await expect(side).resolves.toEqual({ decision: "acceptForSession" });
    expect(store.getSnapshot().map(row => row.requestId)).toEqual(["main"]);
    store.declineCurrent();
    await expect(main).resolves.toEqual({ decision: "decline" });
  });

  it("answers only the displayed request and leaves background questions for their own thread", async () => {
    const store = new ServerInteractionStore();
    const request = (threadId: string) => store.request(threadId, { kind: "userInput", params: {
      threadId, turnId: "turn", itemId: "item", isBlocking: true, autoResolutionMs: null,
      questions: [{ id: "q", header: "选择", question: threadId, isOther: false, isSecret: false, options: null }],
    } });
    void request("A");
    const b = request("B");
    const onOpen = vi.fn();
    render(<ServerInteractionDialog store={store} isMainThread={() => true} activeThreadId="B" onOpen={onOpen} />);
    expect(screen.queryByText("A")).toBeNull();
    fireEvent.click(screen.getByText("取消请求"));
    await expect(b).resolves.toEqual({ answers: {} });
    fireEvent.click(screen.getByText(/其他会话待处理/));
    expect(onOpen).toHaveBeenCalledWith("A");
    expect(store.getSnapshot().map(row => row.requestId)).toEqual(["A"]);
  });

  it("keeps unsent input on the exact request while switching and skips hidden pending threads", () => {
    const store = new ServerInteractionStore();
    const request = (id: string) => store.request(id, { kind: "userInput", params: {
      threadId: id, turnId: "turn", itemId: "item", isBlocking: true, autoResolutionMs: null,
      questions: [{ id: "q", header: "选择", question: id, isOther: false, isSecret: false, options: null }],
    } });
    void request("hidden"); void request("A"); void request("B");
    const onOpen = vi.fn();
    const panel = (id: string) => <ServerInteractionDialog store={store} isMainThread={() => true} activeThreadId={id}
      onOpen={onOpen} visible={thread => thread !== "hidden"} />;
    const { rerender } = render(panel("other"));
    fireEvent.click(screen.getByText(/其他会话待处理/));
    expect(onOpen).toHaveBeenCalledWith("A");
    rerender(panel("A"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "未发送" } });
    rerender(panel("B"));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
    rerender(panel("A"));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("未发送");
    expect(store.getSnapshot()).toHaveLength(3);
  });

  it("returns structured answers for options and secret text", async () => {
    const store = new ServerInteractionStore();
    const result = store.request("input-1", {
      kind: "userInput",
      params: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "item-1",
        autoResolutionMs: null,
        isBlocking: true,
        questions: [
          {
            id: "scope",
            header: "范围",
            question: "选择执行范围",
            isOther: false,
            isSecret: false,
            options: [{ label: "当前项目", description: "只处理工作区" }],
          },
          {
            id: "token",
            header: "令牌",
            question: "输入临时令牌",
            isOther: true,
            isSecret: true,
            options: null,
          },
        ],
      },
    });
    render(<ServerInteractionDialog store={store} />);

    fireEvent.click(screen.getByRole("button", { name: /当前项目/ }));
    fireEvent.click(screen.getByRole("button", { name: "继续" }));
    fireEvent.change(screen.getByPlaceholderText("输入内容（界面将隐藏）"), {
      target: { value: "secret-value" },
    });
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));

    await expect(result).resolves.toEqual({
      answers: {
        scope: { answers: ["当前项目"] },
        token: { answers: ["secret-value"] },
      },
    });
  });

  it("pages questions, preserves raw labels and submits only a complete set after explicit confirmation", async () => {
    const store = new ServerInteractionStore();
    const questions = ["天数", "目的地", "交通"].map((header, i) => ({
      id: "q" + i, header, question: "选择" + header, isOther: true, isSecret: false,
      options: [{ label: header + " A (Recommended)", description: "优先考虑" }, { label: header + " B", description: "" }],
    }));
    const result = store.request("input", { kind: "userInput", params: {
      threadId: "a", turnId: "t", itemId: "item", questions, isBlocking: true, autoResolutionMs: null,
    } });
    render(<ServerInteractionDialog store={store} />);
    expect(screen.queryByText("选择目的地")).toBeNull();
    expect(screen.getByText("推荐")).toBeTruthy();
    expect(screen.queryByText(/Recommended/)).toBeNull();
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "继续" }).disabled).toBe(true);
    click("上一题");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "2" });
    expect(screen.getByText("交通 B").closest("button")?.getAttribute("aria-pressed")).toBe("true");
    click("继续");
    expect(screen.getByText("天数")).toBeTruthy();
    fireEvent.click(screen.getByText("天数 A"));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    const field = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(field, { target: { value: " 济南 " } });
    fireEvent.keyDown(field, { key: "ArrowLeft" });
    expect(screen.getByText("目的地")).toBeTruthy();
    click("稍后回答");
    expect(store.getSnapshot()).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByText(/继续回答/));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe(" 济南 ");
    click("下一题");
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
    click("提交回答");
    await expect(result).resolves.toEqual({ answers: {
      q0: { answers: ["天数 A (Recommended)"] }, q1: { answers: ["济南"] }, q2: { answers: ["交通 B"] },
    } });
  });

  it("lets a later side approval through while the main question stays postponed with its draft", async () => {
    const store = new ServerInteractionStore();
    const result = store.request("plan", { kind: "userInput", params: {
      threadId: "main", turnId: "t", itemId: "q", isBlocking: true, autoResolutionMs: null,
      questions: [{ id: "q", header: "行程", question: "哪里出发？", isOther: false, isSecret: false, options: null }],
    } });
    render(<ServerInteractionDialog store={store} activeThreadId="main" isMainThread={id => id === "main"}
      sideChatSource={id => id === "side" ? "侧聊 · 住宿" : undefined} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "青岛" } });
    fireEvent.click(screen.getByLabelText("稍后回答"));
    let approval!: ReturnType<typeof store.request>;
    act(() => {
      approval = store.request("edit", { kind: "fileChangeApproval", params: {
        threadId: "side", turnId: "s", itemId: "file", startedAtMs: 1, grantRoot: "C:/work",
      } });
    });
    expect(screen.getByText("侧聊 · 住宿")).toBeTruthy();
    fireEvent.click(screen.getByText("仅本次允许"));
    await expect(approval).resolves.toEqual({ decision: "accept" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByText("继续回答"));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("青岛");
    fireEvent.click(screen.getByText("提交回答"));
    await expect(result).resolves.toEqual({ answers: { q: { answers: ["青岛"] } } });
  });

  it("accepts free text when there are no options and retains an oversized answer for correction", async () => {
    const store = new ServerInteractionStore();
    const result = store.request(17, { kind: "userInput", params: {
      threadId: "a", turnId: "t", itemId: "item", isBlocking: true, autoResolutionMs: null,
      questions: [{ id: "a", header: "行程", question: "有什么要求？", isOther: false, isSecret: false, options: [] }],
    } });
    render(<ServerInteractionDialog store={store} />);
    expect(screen.queryByRole("navigation")).toBeNull();
    const field = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(field, { target: { value: "行程".repeat(1500) } });
    fireEvent.click(screen.getByText("提交回答"));
    expect(screen.getByRole("alert").textContent).toContain("UTF-8");
    expect(field.value).toHaveLength(3000);
    expect(store.getSnapshot()).toHaveLength(1);
    fireEvent.change(field, { target: { value: "少转车" } });
    fireEvent.click(screen.getByText("提交回答"));
    await expect(result).resolves.toEqual({ answers: { a: { answers: ["少转车"] } } });
  });

  it("returns arrays for typed MCP multi-select fields", async () => {
    const store = new ServerInteractionStore();
    const result = store.request("mcp-1", {
      kind: "mcpElicitation",
      params: {
        mode: "form",
        threadId: "thread-1",
        turnId: "turn-1",
        environmentId: null, serverName: "docs",
        message: "选择数据源",
        _meta: null,
        requestedSchema: {
          type: "object",
          required: ["sources", "label"],
          properties: {
            sources: {
              type: "array",
              title: "数据源",
              items: { type: "string", enum: ["docs", "issues"] },
            },
            label: { type: "string", title: "标签", minLength: 3 },
            optionalCount: { type: "integer", title: "可选数量", minimum: 1 },
            includeDrafts: { type: "boolean", title: "包含草稿" },
          },
        },
      },
    });
    render(<ServerInteractionDialog store={store} />);

    const submit = screen.getByRole("button", { name: "提交" });
    expect(submit.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /docs/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "标签" }), { target: { value: "ab" } });
    expect(submit.hasAttribute("disabled")).toBe(false);
    fireEvent.click(submit);
    expect(screen.getByText("标签至少需要 3 个字符")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "标签" }), { target: { value: "docs" } });
    fireEvent.click(submit);

    await expect(result).resolves.toEqual({
      action: "accept",
      content: { sources: ["docs"], label: "docs" },
      _meta: null,
    });
  });

  it("blocks non-HTTP MCP elicitation URLs", () => {
    const store = new ServerInteractionStore();
    void store.request("mcp-url", {
      kind: "mcpElicitation",
      params: {
        mode: "url",
        threadId: "thread-1",
        turnId: null,
        environmentId: null, serverName: "unsafe",
        message: "open",
        url: "javascript:alert(1)",
        elicitationId: "request-1",
        _meta: null,
      },
    });
    render(<ServerInteractionDialog store={store} />);

    expect(screen.getByText("服务器返回了不安全的链接，已阻止打开。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "已打开，继续" }).hasAttribute("disabled")).toBe(true);
  });

  it("opens safe MCP elicitation URLs with the system opener", () => {
    const store = new ServerInteractionStore();
    void store.request("mcp-url-safe", {
      kind: "mcpElicitation",
      params: {
        mode: "url",
        threadId: "thread-1",
        turnId: null,
        environmentId: null, serverName: "safe",
        message: "open",
        url: "https://example.com/authorize",
        elicitationId: "request-2",
        _meta: null,
      },
    });
    render(<ServerInteractionDialog store={store} />);

    fireEvent.click(screen.getByRole("link", { name: "https://example.com/authorize" }));

    expect(openUrl).toHaveBeenCalledWith("https://example.com/authorize");
  });

  it("declines unsupported OpenAI user verification elicitations", async () => {
    const store = new ServerInteractionStore();
    const result = store.request("mcp-verification", {
      kind: "mcpElicitation",
      params: {
        mode: "openai/userVerification",
        _meta: null,
        threadId: "thread-1",
        turnId: null,
        environmentId: null, serverName: "protected",
        title: "验证身份",
        description: "需要确认当前用户身份。",
        challenge: "challenge",
      },
    });
    render(<ServerInteractionDialog store={store} />);

    expect(screen.getByText("当前 API Key 模式不支持 OpenAI 账户用户验证。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "拒绝" }));

    await expect(result).resolves.toEqual({ action: "decline", content: null, _meta: null });
  });
});
