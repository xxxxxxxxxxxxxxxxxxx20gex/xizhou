// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FuzzyFileSearchResult } from "../../generated/app-server/FuzzyFileSearchResult";
import { WorkspaceExplorer } from "./WorkspaceExplorer";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const file = (fileName: string) => ({ fileName, isDirectory: false, isFile: true });
const folder = (fileName: string) => ({ fileName, isDirectory: true, isFile: false });
const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });
function setup() {
  return {
    rootPath: "C:/work", maximized: false, onToggleMaximize: vi.fn(), onClose: vi.fn(),
    readDirectory: vi.fn(async (path: string) => path === "C:/work"
      ? [folder("docs"), file("notes.txt"), file("home.md")] : [file("guide.md")]),
    readFile: vi.fn(async (path: string) => btoa(path.endsWith("md") ? "# Title" : "notes")),
    watchPath: vi.fn(async () => vi.fn()),
  };
}

it("opens links relative to the document, reuses Windows paths and keeps unrelated directories open", async () => {
  const props = setup();
  const onOpenPath = vi.fn();
  props.readFile.mockResolvedValueOnce(btoa([
    "# Guide", "[home](../home.md)", "[other](../../else/notes.txt)", "![sample](https://example.org/p.png)",
  ].join("\n\n")));
  const view = render(<WorkspaceExplorer {...props} initialFile={{ path: "C:/work/docs/guide.md" }} onOpenPath={onOpenPath} />);
  const link = await screen.findByRole("link", { name: "home" });
  expect(link.dataset.localPath).toBe("C:/work/home.md");
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "other" }));
  expect(onOpenPath).toHaveBeenCalledWith("C:/else/notes.txt", undefined);
  fireEvent.click(link);
  await screen.findByRole("heading", { name: "Title" });
  expect(button("docs").getAttribute("aria-expanded")).toBe("true");
  view.rerender(<WorkspaceExplorer {...props} initialFile={{ path: "c:\\WORK\\DOCS\\GUIDE.MD" }} />);
  await waitFor(() => expect(tab("guide.md").getAttribute("aria-selected")).toBe("true"));
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  expect(props.readDirectory.mock.calls).toEqual([["C:/work"], ["C:/work/docs"]]);
  expect(props.watchPath).toHaveBeenCalledTimes(2);
  expect(button("guide.md").getAttribute("aria-current")).toBe("page");
});

it("does not reopen the initial link after sidebar project preferences are reloaded", async () => {
  const props = { ...setup(), initialFile: { path: "C:/work/home.md" } };
  const view = render(<WorkspaceExplorer {...props} projectFolders={["C:/work", "D:/lib"]} />);
  await screen.findByRole("heading", { name: "Title" });
  fireEvent.click(button("notes.txt"));
  await screen.findByText("notes");
  view.rerender(<WorkspaceExplorer {...props} projectFolders={["C:/work", "D:/lib"]} />);
  expect(tab("notes.txt").getAttribute("aria-selected")).toBe("true");
  expect(props.readFile).toHaveBeenCalledTimes(2);
});

it("consumes a conversation link once across source changes but accepts a new click on the same path", async () => {
  const props = setup();
  const initialFile = { path: "D:/lib/guide.md" };
  const roots = ["C:/work", "D:/lib"];
  const view = render(<WorkspaceExplorer {...props} initialFile={initialFile} projectFolders={roots} />);
  await screen.findByRole("heading", { name: "Title" });
  fireEvent.click(button("notes.txt"));
  await screen.findByText("notes");
  fireEvent.click(button("关闭 guide.md"));
  view.rerender(<WorkspaceExplorer {...props} initialFile={initialFile} />);
  await screen.findByRole("button", { name: "notes.txt" });
  expect(screen.queryByRole("tablist")).toBeNull();
  view.rerender(<WorkspaceExplorer {...props} initialFile={initialFile} projectFolders={roots} />);
  await screen.findByRole("button", { name: "lib" });
  expect(props.readFile.mock.calls).toEqual([[initialFile.path], ["C:/work/notes.txt"]]);

  view.rerender(<WorkspaceExplorer {...props} initialFile={{ ...initialFile }} projectFolders={roots} />);
  await screen.findByRole("heading", { name: "Title" });
  expect(props.readFile).toHaveBeenCalledTimes(3);
  expect(tab("guide.md").getAttribute("aria-selected")).toBe("true");
});

it("keeps a nested source independent when the parent collapses and copies from the closest root", async () => {
  const props = setup();
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<WorkspaceExplorer {...props} projectFolders={["C:/work", "C:/work/docs"]}
    initialFile={{ path: "C:/work/docs/guide.md" }} />);
  await screen.findByRole("heading", { name: "Title" });
  expect(screen.getAllByRole("button", { name: "docs" })).toHaveLength(1);
  fireEvent.click(button("work"));
  expect(button("guide.md").getAttribute("aria-current")).toBe("page");
  fireEvent.click(button("文件操作"));
  fireEvent.click(screen.getByRole("menuitem", { name: "复制相对路径" }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith("guide.md");
});

it("keeps text positions per mode across tab switches and keyboard closes", async () => {
  const props = setup();
  render(<WorkspaceExplorer {...props} initialFile={{ path: "C:/work/home.md" }} />);
  const doc = await screen.findByRole("region", { name: "文档正文" });
  doc.scrollTop = 64;
  fireEvent.click(button("查看源码"));
  expect(screen.getByText("# Title")).toBeTruthy();
  const source = screen.getByRole("region", { name: "文件源码" });
  source.scrollTop = 122;
  fireEvent.click(button("notes.txt"));
  await screen.findByText("notes");
  fireEvent.keyDown(tab("notes.txt"), { key: "Home" });
  expect((await screen.findByRole("region", { name: "文件源码" })).scrollTop).toBe(122);
  fireEvent.click(button("阅读文档"));
  expect(screen.getByRole("region", { name: "文档正文" }).scrollTop).toBe(64);
  fireEvent.keyDown(tab("home.md"), { key: "Delete" });
  await screen.findByText("notes");
  expect(document.activeElement).toBe(tab("notes.txt"));
  fireEvent.click(button("关闭 notes.txt"));
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(button("home.md").hasAttribute("aria-current")).toBe(false);
  expect(screen.queryByRole("status")).toBeNull();
});

it("discards stale file reads, retries failure and drops tabs on project changes", async () => {
  let resolve!: (data: string) => void;
  const props = setup();
  props.readFile.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockRejectedValueOnce(new Error("文件被占用"));
  const view = render(<WorkspaceExplorer {...props} initialFile={{ path: "C:/work/home.md" }} />);
  await screen.findByRole("tab", { name: "home.md" });
  fireEvent.click(button("notes.txt"));
  await screen.findByText("文件被占用");
  fireEvent.click(button("重试"));
  await screen.findByText("notes");
  await act(async () => resolve(btoa("stale")));
  expect(screen.queryByText("stale")).toBeNull();
  view.rerender(<WorkspaceExplorer {...props} rootPath="C:/new" />);
  await screen.findByText("guide.md");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(screen.queryByText("notes")).toBeNull();
});

it("opens only a selected source, ignores stale search responses and resolves its file against its own root", async () => {
  const props = setup();
  const match: FuzzyFileSearchResult = {
    root: "D:/lib", path: "guide.md", file_name: "guide.md", match_type: "file", score: 1, indices: null,
  };
  let resolve!: (items: FuzzyFileSearchResult[]) => void;
  const searchFiles = vi.fn<() => Promise<FuzzyFileSearchResult[]>>().mockResolvedValue([match])
    .mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  render(<WorkspaceExplorer {...props} projectFolders={["C:/work", "D:/lib"]} searchFiles={searchFiles} />);
  await screen.findByText("home.md");
  expect(props.readDirectory).toHaveBeenCalledExactlyOnceWith("C:/work");
  const input = screen.getByRole("textbox", { name: "搜索项目文件" });
  fireEvent.change(input, { target: { value: "old" } });
  await waitFor(() => expect(searchFiles).toHaveBeenCalledWith("old", "explorer"));
  fireEvent.change(input, { target: { value: "guide" } });
  await screen.findByText("lib / guide.md");
  await act(async () => resolve([]));
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByRole("heading", { name: "Title" });
  expect(props.readFile).toHaveBeenCalledExactlyOnceWith("D:/lib/guide.md");
  expect(button("lib").getAttribute("aria-expanded")).toBe("true");
  expect(button("guide.md").getAttribute("aria-current")).toBe("page");
});

it("suspends watches and Escape while hidden and catches up on return", async () => {
  const props = setup();
  const dispose = vi.fn();
  props.watchPath.mockResolvedValue(dispose);
  const initialFile = { path: "C:/work/home.md" };
  const view = render(<WorkspaceExplorer {...props} initialFile={initialFile} />);
  await screen.findByRole("heading", { name: "Title" });
  view.rerender(<WorkspaceExplorer {...props} initialFile={initialFile} visible={false} />);
  expect(dispose).toHaveBeenCalledOnce();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(props.onClose).not.toHaveBeenCalled();
  props.readFile.mockResolvedValueOnce(btoa("# Updated"));
  view.rerender(<WorkspaceExplorer {...props} initialFile={initialFile} />);
  await screen.findByRole("heading", { name: "Updated" });
  expect(props.readDirectory).toHaveBeenCalledTimes(2);
  expect(props.watchPath).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole("tab")).toHaveLength(1);
});

it("copies only the decoded preview and labels a truncated selection", async () => {
  const props = setup();
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  props.readFile.mockResolvedValueOnce(btoa("A".repeat(200001)));
  render(<WorkspaceExplorer {...props} initialFile={{ path: "C:/work/notes.txt" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "复制预览部分" }));
  await screen.findByRole("button", { name: "已复制" });
  expect(writeText).toHaveBeenCalledExactlyOnceWith("A".repeat(200000));
});
