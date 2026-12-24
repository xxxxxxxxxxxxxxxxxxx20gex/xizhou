// @vitest-environment happy-dom
import { openUrl } from "@tauri-apps/plugin-opener";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationText } from "./ConversationLink";
import { MarkdownContent } from "./MarkdownContent";
import { markdownLinkTarget } from "./conversationLinks";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

afterEach(cleanup);

describe("MarkdownContent links", () => {
  it.each([["user", ConversationText], ["assistant", MarkdownContent]] as const)("keeps quoted paths and adjacent URLs intact in %s messages", (_, Content) => {
    const text = String.raw`打开 "C:\My Repo\docs\guide.md"、“D:\资料 目录\计划.md” 和 \\server\share\notes.md，参考 https://a.org/one,https://b.org/two;x=1,2。`;
    const view = render(<Content>{text}</Content>);
    expect(view.container.textContent).toBe(text);
    expect(view.getAllByRole("link").map(link => link.dataset.localPath ?? link.getAttribute("href"))).toEqual([
      String.raw`C:\My Repo\docs\guide.md`, String.raw`D:\资料 目录\计划.md`, String.raw`\\server\share\notes.md`,
      "https://a.org/one", "https://b.org/two;x=1,2",
    ]);
  });

  it("keeps Windows separators before Markdown punctuation, without changing code or explicit links", () => {
    const path = String.raw`C:\repo\.github\workflows\ci.yml`;
    const view = render(<MarkdownContent>{[
      path, "用 [配置](docs/setup.md) 查看。", "```", path, "```",
    ].join("\n")}</MarkdownContent>);
    expect(view.getAllByRole("link").map(link => link.getAttribute("data-local-path"))).toEqual([path, "docs/setup.md"]);
    expect(view.container.querySelector("pre code")?.textContent).toContain(path);
  });

  it("opens dotfiles and explicit source links at a line without linking commands with arguments", () => {
    const onOpenPath = vi.fn();
    const view = render(<MarkdownContent onOpenPath={onOpenPath}>{"[组件](View.kt:20) [.gitignore](.gitignore:18) `./build.ps1 test`"}</MarkdownContent>);
    view.getAllByRole("link").forEach(link => fireEvent.click(link));
    expect(onOpenPath.mock.calls).toEqual([["View.kt", "L20"], [".gitignore", "L18"]]);
  });

  it("separates Chinese punctuation, bare addresses and adjacent Markdown", async () => {
    const view = render(<MarkdownContent>{"请看https://example.com/a_b?x=1&y=2，详情见[说明](#说明)。\n\n## 说明\n\nwww.example.org、邮箱 hi@example.net 和 localhost:5173/preview。"}</MarkdownContent>);
    const links = view.getAllByRole("link");
    expect(links.map(link => link.getAttribute("href"))).toEqual([
      "https://example.com/a_b?x=1&y=2", "#%E8%AF%B4%E6%98%8E", "https://www.example.org", "mailto:hi@example.net", "http://localhost:5173/preview",
    ]);
    fireEvent.click(links[0]);
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://example.com/a_b?x=1&y=2"));
  });

  it("opens line references and standalone inline paths without linkifying commands or fenced code", () => {
    const onOpenPath = vi.fn();
    const view = render(<MarkdownContent onOpenPath={onOpenPath}>{[
      "src/main.ts:12:3 、 `C:\\demo\\测试 文档.md#使用说明` ，`README.md:8`，`cat src/main.ts`。",
      "```sh", "https://example.org/file.js", "```",
    ].join("\n")}</MarkdownContent>);
    expect(view.container.querySelector("pre a")).toBeNull();
    view.getAllByRole("link").forEach(link => fireEvent.click(link));
    expect(onOpenPath.mock.calls).toEqual([["src/main.ts", "L12"], ["C:\\demo\\测试 文档.md", "使用说明"], ["README.md", "L8"]]);
  });

  it("keeps markup characters inside addresses without changing commands or explicit links", () => {
    const view = render(<MarkdownContent>{[
      "https://example.org/path/_foo_/a，链接 https://example.org/a~b~c。",
      "请看src/App.tsx:23，目录：docs/ 或 `docs/api/`，参考example.com、邮箱hi@example.org。",
      "`1/2` `text/html` `feat/links` `./tools/test.exe --help`",
      "[文档](https://example.org/_title_/)",
      "```", "https://example.org/_fenced_/", "```",
    ].join("\n")}</MarkdownContent>);
    expect(view.getAllByRole("link").map(a => a.getAttribute("href"))).toEqual([
      "https://example.org/path/_foo_/a", "https://example.org/a~b~c", "src/App.tsx:23", "docs/", "docs/api/",
      "https://example.com", "mailto:hi@example.org", "https://example.org/_title_/",
    ]);
    expect(view.container.querySelector("pre code")?.textContent).toContain("https://example.org/_fenced_/");
  });

  it("keeps surrounding emphasis and Chinese instructions outside the target", () => {
    const text = "**https://example.org**、~~https://example.org/~user~~，打开说明.md 或 `打开说明.md`。";
    const view = render(<ConversationText>{text}</ConversationText>);
    expect(view.container.textContent).toBe(text);
    expect(view.getAllByRole("link").map(a => a.getAttribute("href"))).toEqual([
      "https://example.org", "https://example.org/~user", "说明.md", "打开说明.md",
    ]);
  });

  it("links addresses in tool output verbatim, leaving the command syntax and filenames alone", () => {
    const text = 'log: [open](http://localhost:5173) {"target":"https://example.org/data"} src/code.ts';
    const view = render(<pre><ConversationText verbatim>{text}</ConversationText></pre>);
    expect(view.container.textContent).toBe(text);
    expect(view.getAllByRole("link").map(a => a.getAttribute("href"))).toEqual(["http://localhost:5173", "https://example.org/data"]);
  });

  it("scopes headings and duplicate slugs to the current reply and reports missing links", async () => {
    const onOpenError = vi.fn();
    const view = render(<MarkdownContent onOpenError={onOpenError}>{"[下一节](#安装-1) · [失效](#无此标题)\n\n## 安装\n\n## 安装"}</MarkdownContent>);
    const second = view.getAllByRole("heading")[1];
    second.scrollIntoView = vi.fn();
    fireEvent.click(view.getByText("下一节"));
    expect(document.activeElement).toBe(second);
    expect(second.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    fireEvent.click(view.getByText("失效"));
    await waitFor(() => expect(onOpenError).toHaveBeenCalledWith("没有找到对应的章节"));
  });

  it("keeps user text literal around links and excludes pasted commands and code blocks", () => {
    const view = render(<ConversationText>{[
      "**原文** [**指南**](docs/help.md) 参考 `src/main.ts`, `echo https://example.com`",
      "~~~", "https://example.org", "~~~", "查看https://example.net/test(foo)。",
    ].join("\n")}</ConversationText>);
    expect(view.container.textContent).toContain("**原文** 指南");
    expect(view.getAllByRole("link").map(a => a.getAttribute("href"))).toEqual(["docs/help.md", "src/main.ts", "https://example.net/test(foo)"]);
  });

  it("preserves a literal hash in Windows filenames and keeps document anchors", () => {
    const onOpenPath = vi.fn();
    const view = render(<MarkdownContent onOpenPath={onOpenPath}>{"`C:\\Photos\\A#1.png` 与 D:\\Notes\\guide.md#安装"}</MarkdownContent>);
    view.getAllByRole("link").forEach(link => fireEvent.click(link));
    expect(onOpenPath.mock.calls).toEqual([["C:\\Photos\\A#1.png"], ["D:\\Notes\\guide.md", "安装"]]);
  });

  it("decodes file names separately from anchors and rejects unregistered schemes", () => {
    expect(markdownLinkTarget("file://server/share/test%23file.pdf")).toEqual({ type: "localPath", value: "\\\\server\\share\\test#file.pdf" });
    expect(markdownLinkTarget("xizhou://threads/abc-123")).toEqual({ type: "thread", value: "abc-123" });
    expect(markdownLinkTarget("tel:+123")).toEqual({ type: "external", value: "tel:+123" });
    for (const value of ["javascript:123", "javascript:alert(1)", "data:text/html,test", "unknown://host", "codex://settings"]) {
      expect(markdownLinkTarget(value)).toBeNull();
    }
  });

  it("renders local image syntax as a file link without loading a browser image", async () => {
    const onOpenPath = vi.fn();
    const view = render(<MarkdownContent onOpenPath={onOpenPath}>{"![沙滩写实人物](/D:/output/image-1.png)"}</MarkdownContent>);
    expect(view.container.querySelector("img")).toBeNull();
    const link = view.getByRole("link", { name: "沙滩写实人物" });
    expect(link.getAttribute("data-local-path")).toBe("D:/output/image-1.png");
    expect(link.querySelector("svg")).toBeTruthy();
    fireEvent.click(link);
    await waitFor(() => expect(onOpenPath).toHaveBeenCalledWith("D:/output/image-1.png"));
  });

  it("keeps linked images and reference images accessible without nested links", () => {
    const view = render(<MarkdownContent>{"[![预览](thumb.png)](full.png)\n\n![参考图片][photo]\n\n[photo]: output/photo.png"}</MarkdownContent>);
    expect(view.container.querySelector("a a, a button, img")).toBeNull();
    expect(view.getByRole("link", { name: "预览" }).getAttribute("href")).toBe("full.png");
    expect(view.getByRole("link", { name: "参考图片" }).getAttribute("href")).toBe("output/photo.png");
  });

  it("opens remote image references only on click and reports local open failures", async () => {
    const onOpenError = vi.fn();
    const view = render(<MarkdownContent onOpenPath={async () => { throw new Error("文件不存在"); }} onOpenError={onOpenError}>{"![网络图片](https://example.test/image.png)\n\n![缺失图片](missing.png)\n\n![危险](javascript:alert)"}</MarkdownContent>);
    expect(view.container.querySelector("img")).toBeNull();
    expect(view.queryByRole("link", { name: "危险" })).toBeNull();
    fireEvent.click(view.getByRole("link", { name: "网络图片" }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://example.test/image.png"));
    fireEvent.click(view.getByRole("link", { name: "缺失图片" }));
    await waitFor(() => expect(onOpenError).toHaveBeenCalledWith("文件不存在"));
  });
  it("opens web links with the system opener", async () => {
    const view = render(<MarkdownContent>[OpenAI](https://openai.com/docs)</MarkdownContent>);

    fireEvent.click(view.getByRole("link", { name: "OpenAI" }));

    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://openai.com/docs"));
  });

  it("routes Windows and project-relative file links to the local path handler", async () => {
    const onOpenPath = vi.fn();
    const view = render(
      <MarkdownContent onOpenPath={onOpenPath}>
        {["[App](C:/work/src/App.tsx#L12)", "[Readme](docs/README.md)"].join(" ")}
      </MarkdownContent>,
    );

    fireEvent.click(view.getByRole("link", { name: "App" }));
    fireEvent.click(view.getByRole("link", { name: "Readme" }));

    await waitFor(() => expect(onOpenPath).toHaveBeenNthCalledWith(1, "C:/work/src/App.tsx", "L12"));
    expect(onOpenPath).toHaveBeenNthCalledWith(2, "docs/README.md");
  });

  it("rejects executable URL schemes and decodes file URLs", () => {
    expect(markdownLinkTarget("/C:/work/final.png")).toEqual({ type: "localPath", value: "C:/work/final.png" });
    expect(markdownLinkTarget("javascript:alert(1)")).toBeNull();
    expect(markdownLinkTarget("file:///C:/work/My%20File.md#L8")).toEqual({
      type: "localPath",
      value: "C:/work/My File.md", anchor: "L8",
    });
  });

  it("renders unsafe links as non-interactive text", () => {
    const view = render(<MarkdownContent>[unsafe](javascript:alert(1))</MarkdownContent>);

    expect(view.queryByRole("link", { name: "unsafe" })).toBeNull();
    expect(view.getByText("unsafe")).toBeTruthy();
  });
});

describe("MarkdownContent code blocks", () => {
  it("renders fenced code as a labeled, copyable structure", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const view = render(
      <MarkdownContent>{["```python", "print('hello')", "```", "", "```", "plain text", "```"].join("\n")}</MarkdownContent>,
    );

    expect(view.getByText("Python")).toBeTruthy();
    expect(view.getByText("纯文本")).toBeTruthy();
    const copyButtons = view.getAllByRole("button", { name: "复制代码" });
    fireEvent.click(copyButtons[0]);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("print('hello')"));
    expect(view.getByRole("button", { name: "已复制代码" })).toBeTruthy();
  });

  it("keeps inline code inline instead of wrapping it in a block card", () => {
    const view = render(<MarkdownContent>Use `pnpm test` here.</MarkdownContent>);

    expect(view.container.querySelector(".markdown-code-block")).toBeNull();
    expect(view.container.querySelector("code")?.textContent).toBe("pnpm test");
  });
});

it("renders native file citations using the existing local-file action", async () => {
  const onOpenPath = vi.fn();
  const path = "C:\\work\\报告 (最终)_100%.pdf";
  const view = render(<MarkdownContent onOpenPath={onOpenPath}>{`:codex-file-citation{path="${path}" purpose="output"}`}</MarkdownContent>);
  fireEvent.click(view.getByRole("link", { name: "报告 (最终)_100%.pdf" }));
  await waitFor(() => expect(onOpenPath).toHaveBeenCalledWith("C:/work/报告 (最终)_100%.pdf"));
  expect(view.container.textContent).not.toContain("codex-file-citation");
});
