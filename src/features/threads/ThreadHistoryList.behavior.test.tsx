// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { ThreadHistoryList as HistoryList } from "./ThreadHistoryList";
import { useSidebarProjects } from "./useSidebarProjects";
import { writeClipboardText } from "../../shared/clipboard";
import { PINNED_THREAD_SECTION_ID } from "../runtime/threadSection";

vi.mock("../../shared/clipboard", () => ({ writeClipboardText: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

function ThreadHistoryList(props: Omit<ComponentProps<typeof HistoryList>, "projects">) {
  const projects = useSidebarProjects(props.orderScope ?? "default");
  return <HistoryList {...props} projects={projects} />;
}

it("locks a switch immediately without flashing the slow status or dropping keyboard focus", () => {
  vi.useFakeTimers();
  try {
    const values = props({ threads: [thread("A"), thread("B")], activeThreadId: "A" });
    const view = render(<ThreadHistoryList {...values} />);
    const target = screen.getByRole("button", { name: "B" });
    target.focus();
    view.rerender(<ThreadHistoryList {...values} openingThreadId="B" />);
    const row = target.closest(".thread-row")!;
    expect(row.getAttribute("aria-busy")).toBe("true");
    expect(view.container.querySelector('[aria-current="page"]')?.textContent).toBe("A");
    expect(row.querySelector(".thread-indicator")).toBeNull();
    expect(target.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(target);
    expect(values.onOpen).not.toHaveBeenCalled();
    expect(row.querySelector<HTMLButtonElement>(".thread-action-button")?.disabled).toBe(true);
    act(() => vi.advanceTimersByTime(100));
    expect(screen.queryByText("打开中")).toBeNull();
    view.rerender(<ThreadHistoryList {...values} />);
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByText("打开中")).toBeNull();
    expect(document.activeElement).toBe(target);
    view.rerender(<ThreadHistoryList {...values} openingThreadId="B" />);
    act(() => vi.advanceTimersByTime(250));
    expect(screen.getByRole("status").textContent).toBe("打开中");
    view.rerender(<ThreadHistoryList {...values} activeThreadId="B" />);
    expect(screen.queryByText("打开中")).toBeNull();
    expect(document.activeElement).toBe(target);
    fireEvent.click(target);
    expect(values.onOpen).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function thread(id: string): Thread {
  return {
    id,
    name: id,
    preview: id,
    path: null,
    section: null,
    sectionEnteredAt: null,
    updatedAt: 1,
    cwd: "C:\\work",
  } as Thread;
}

function props(overrides: Partial<ComponentProps<typeof ThreadHistoryList>> = {}) {
  return {
    threads: [thread("thread-1")],
    archived: false,
    activeThreadId: null,
    loading: false,
    error: "",
    disabled: false,
    actionThreadId: null,
    runningThreadIds: new Set<string>(),
    hasMore: false,
    onOpen: vi.fn(),
    onRename: vi.fn(),
    onTogglePin: vi.fn(),
    onArchive: vi.fn(),
    onUnarchive: vi.fn(),
    onDelete: vi.fn(),
    onShowArchived: vi.fn(),
    onLoadMore: vi.fn(),
    ...overrides,
  };
}

describe("ThreadHistoryList behavior", () => {
  it("keeps a batch alive after the last loaded row leaves its mixed-case folder", async () => {
    let signal: AbortSignal | undefined;
    let finish!: (result: { done: number; error: string }) => void;
    const prepareProjectArchive = vi.fn(async (_folders: string[], cancel: AbortSignal) => {
      signal = cancel;
      const run = () => new Promise<{ done: number; error: string }>(resolve => { finish = resolve; });
      return { count: 2, more: false, run };
    });
    const values = props({ threads: [{ ...thread("row"), cwd: "D:/Work" }], prepareProjectArchive });
    const view = render(<ThreadHistoryList {...values} />);
    fireEvent.contextMenu(screen.getByText("Work").closest("summary")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "归档会话" }));
    fireEvent.click(await screen.findByRole("button", { name: "归档会话" }));
    expect(prepareProjectArchive).toHaveBeenCalledOnce();
    view.rerender(<ThreadHistoryList {...values} threads={[]} />);
    expect(signal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "停止" }));
    await act(async () => finish({ done: 1, error: "" }));
    expect(signal?.aborted).toBe(true);
  });

  it("keeps the branch order and depth when a project moves into Recent", () => {
    const parent = thread("parent");
    const child = { ...thread("child"), forkedFromId: parent.id };
    const nested = { ...thread("nested"), forkedFromId: child.id };
    const values = props({ threads: [nested, child, parent], activeThreadId: nested.id });
    const view = render(<ThreadHistoryList {...values} />);
    const rows = () => [...view.container.querySelectorAll<HTMLElement>(".thread-row")]
      .map(row => [row.dataset.historyThread ?? row.dataset.recentThread, row.style.getPropertyValue("--thread-depth")]);
    const expected = [["parent", "0"], ["child", "1"], ["nested", "2"]];
    expect(rows()).toEqual(expected);
    fireEvent.click(screen.getByRole("button", { name: "项目" }));
    expect(rows()).toEqual(expected);
    const shortcut = view.container.querySelector('[data-recent-thread="nested"] .thread-main')!;
    expect(shortcut.hasAttribute("aria-keyshortcuts")).toBe(false);
    fireEvent.click(shortcut);
    expect(values.onOpen).toHaveBeenCalledWith(nested.id);
  });

  it("only builds each visible row once when the whole project section is collapsed", () => {
    const indicator = vi.fn<(thread: Thread) => undefined>();
    const pinned = { ...thread("pin"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread;
    render(<ThreadHistoryList {...props({ threads: [thread("a"), pinned], indicator })} />);
    indicator.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "项目" }));
    const visits = indicator.mock.calls.map(([row]) => row.id);
    expect(visits).toContain("a");
    expect(visits.filter(id => id === "a")).toHaveLength(visits.filter(id => id === "pin").length);
  });

  it("keeps project shortcuts usable when folded and reopens the section only after adding a project", async () => {
    const values = props({ threads: [thread("a"), { ...thread("pin"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread] });
    const view = render(<ThreadHistoryList {...values} />);
    expect([...view.container.querySelectorAll("nav > *")].map(node => node.getAttribute("aria-label"))).toEqual(["置顶", "项目"]);
    const projects = screen.getByRole("button", { name: "项目" });
    expect(view.container.querySelectorAll(".thread-main")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "最近" })).toBeNull();
    fireEvent.click(projects);
    expect([...view.container.querySelectorAll("nav > *")].map(node => node.getAttribute("aria-label"))).toEqual(["置顶", "项目", "最近"]);
    expect(view.container.querySelectorAll(".thread-main")).toHaveLength(2);
    const recent = within(screen.getByRole("region", { name: "最近" }));
    expect(recent.queryByText("pin")).toBeNull();
    const shortcut = recent.getByRole("button", { name: "a" });
    expect(shortcut.hasAttribute("aria-keyshortcuts")).toBe(false);
    fireEvent.click(shortcut);
    expect(values.onOpen).toHaveBeenCalledExactlyOnceWith("a");
    vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce("D:/new");
    const add = screen.getByRole("button", { name: "添加项目" });
    fireEvent.click(add);
    await waitFor(() => expect(add.hasAttribute("disabled")).toBe(false));
    expect(projects.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(add);
    await waitFor(() => expect(projects.getAttribute("aria-expanded")).toBe("true"));
    expect(screen.getByText("new")).toBeTruthy();
  });

  it("does not restore a stale project menu after leaving and returning to a data scope", () => {
    const values = props({ orderScope: "first" });
    const view = render(<ThreadHistoryList {...values} />);
    fireEvent.contextMenu(view.container.querySelector('details summary')!);
    expect(screen.getByRole("menu", { name: "项目操作" })).toBeTruthy();
    view.rerender(<ThreadHistoryList {...values} orderScope="second" />);
    expect(screen.queryByRole("menu")).toBeNull();
    view.rerender(<ThreadHistoryList {...values} />);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("pins projects through the context menu and restores their order on unpin", () => {
    const view = render(<ThreadHistoryList {...props({ threads: [thread("a"), { ...thread("b"), cwd: "D:/other" }] })} />);
    const heading = view.container.querySelector('details[aria-label="other"] summary')!;
    fireEvent.contextMenu(heading);
    fireEvent.click(screen.getByRole("menuitem", { name: "置顶项目" }));
    expect(view.container.querySelector("details")?.getAttribute("aria-label")).toBe("other");
    fireEvent.contextMenu(heading);
    fireEvent.click(screen.getByRole("menuitem", { name: "取消置顶项目" }));
    expect(view.container.querySelector("details")?.getAttribute("aria-label")).toBe("work");
    expect(view.container.querySelector('.history-project-remove')).toBeNull();
  });
  it("moves projects with the keyboard, preserves disclosure and leaves member order unchanged", () => {
    const values = props({ activeThreadId: "a", threads: [thread("a"), { ...thread("b"), cwd: "D:/other" }, thread("c")] });
    const view = render(<ThreadHistoryList {...values} />);
    const group = view.container.querySelector<HTMLDetailsElement>('details[aria-label="work"]')!;
    group.open = false;
    fireEvent(group, new Event("toggle"));
    const heading = group.querySelector("summary")!;
    fireEvent.keyDown(heading, { key: "ArrowDown", altKey: true });
    expect([...view.container.querySelectorAll("details")].map(el => el.getAttribute("aria-label"))).toEqual(["other", "work"]);
    expect(group.open).toBe(false);
    expect(group.querySelector("[data-history-thread]")).toBeNull();
    group.open = true;
    fireEvent(group, new Event("toggle"));
    expect([...group.querySelectorAll("[data-history-thread]")].map(el => el.getAttribute("data-history-thread"))).toEqual(["a", "c"]);
    expect(values.onOpen).not.toHaveBeenCalled();
    view.rerender(<ThreadHistoryList {...values} archived />);
    const archivedHeading = view.container.querySelector('details[aria-label="work"] summary')!;
    fireEvent.keyDown(archivedHeading, { key: "ArrowUp", altKey: true });
    expect([...view.container.querySelectorAll("details")].map(el => el.getAttribute("aria-label"))).toEqual(["other", "work"]);
  });
  it("removes active and pinned sessions from the sidebar and re-adds after remount without changing Core", async () => {
    const values = props({ orderScope: "C:/CS", activeThreadId: "a", runningThreadIds: new Set(["a"]), threads: [thread("a"), { ...thread("p"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread] });
    const view = render(<ThreadHistoryList {...values} />);
    fireEvent.contextMenu(view.container.querySelector('details[aria-label="work"] summary')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "从侧栏移除" }));
    expect(view.container.querySelectorAll("[data-history-thread]")).toHaveLength(0);
    expect(values.onDelete).not.toHaveBeenCalled();
    expect(values.onArchive).not.toHaveBeenCalled();
    expect(values.onOpen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "查看归档会话" }));
    view.unmount();
    const next = render(<ThreadHistoryList {...values} archived />);
    expect(next.container.querySelectorAll("[data-history-thread]")).toHaveLength(0);
    expect(screen.queryByText(/已隐藏项目/)).toBeNull();
    vi.mocked(open).mockResolvedValue("C:/work");
    fireEvent.click(screen.getByRole("button", { name: "添加项目" }));
    await waitFor(() => expect(next.container.querySelectorAll("[data-history-thread]")).toHaveLength(2));
  });

  it("persists an added project even without loaded sessions", async () => {
    vi.mocked(open).mockResolvedValue("D:/new-project");
    const view = render(<ThreadHistoryList {...props({ threads: [] })} />);
    fireEvent.click(screen.getByRole("button", { name: "添加项目" }));
    expect(await screen.findByText("new-project")).toBeTruthy();
    expect(screen.getByText("暂无会话")).toBeTruthy();
    view.unmount();
    render(<ThreadHistoryList {...props({ threads: [] })} />);
    expect(screen.getByText("new-project")).toBeTruthy();
    fireEvent.contextMenu(document.querySelector('details[aria-label="new-project"] summary')!);
    fireEvent.click(screen.getByRole("menuitem", { name: "从侧栏移除" }));
    expect(screen.queryByText("new-project")).toBeNull();
  });

  it("shows ordinary chats as root rows and allows ordering across their daily directories", () => {
    const root = "C:/default";
    const values = props({ defaultProjectRoots: [root, "D:/daily"], threads: [{ ...thread("a"), cwd: `${root}/2026-12-10` }, { ...thread("b"), cwd: "D:/daily/2026-12-09" }] });
    const view = render(<ThreadHistoryList {...values} />);
    expect(view.container.querySelectorAll("summary")).toHaveLength(0);
    expect(screen.queryByText("普通对话")).toBeNull();
    expect(view.container.querySelectorAll(".history-recent > [data-history-thread]")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /移除项目/ })).toBeNull();
    fireEvent.keyDown(view.container.querySelector('[data-history-thread="a"] .thread-main')!, { key: "ArrowDown", altKey: true });
    expect([...view.container.querySelectorAll("[data-history-thread] .thread-title-text")].map(el=>el.textContent)).toEqual(["b","a"]);
    expect(values.threads.map(t=>t.cwd)).toEqual([`${root}/2026-12-10`,"D:/daily/2026-12-09"]);
  });
  it("keeps project conversations nested under their project heading", () => {
    const root = "C:/default";
    const view = render(<ThreadHistoryList {...props({
      defaultProjectRoots: [root, "D:/daily"],
      threads: [{ ...thread("ordinary"), cwd: `${root}/2026-12-10` }, { ...thread("project"), cwd: "D:/OKR" }],
    })} />);
    expect(view.container.querySelector('[data-history-thread="ordinary"]')?.parentElement?.closest("details")).toBeNull();
    expect(view.container.querySelector('[data-history-thread="project"]')?.parentElement?.closest("details")?.getAttribute("aria-label")).toBe("OKR");
    expect(view.container.querySelector('[data-history-thread="project"]')?.parentElement?.closest("details")?.classList.contains("project")).toBe(true);
  });
  it("uses native project disclosures and preserves their state on list updates", () => {
    const values = props({ activeThreadId: "a", threads: [thread("a"), { ...thread("b"), cwd: "D:/other" }] });
    const view = render(<ThreadHistoryList {...values} />);
    const group = view.container.querySelector<HTMLDetailsElement>("details.history-project")!;
    expect(group.open).toBe(true);
    expect(group.querySelector("summary.history-project-heading")).toBeTruthy();
    group.open = false;
    fireEvent(group, new Event("toggle"));
    view.rerender(<ThreadHistoryList {...values} activeThreadId="a" threads={[{ ...thread("a"), name: "updated" }, values.threads[1]]} />);
    expect(group.open).toBe(false);
    expect(values.onOpen).not.toHaveBeenCalled();
    expect(view.container.querySelectorAll<HTMLDetailsElement>("details")[1].open).toBe(false);
    view.rerender(<ThreadHistoryList {...values} orderScope="other-home" />);
    expect(view.container.querySelector<HTMLDetailsElement>("details")!.open).toBe(true);
  });
  it("groups projects and limits keyboard moves to their visible siblings", () => {
    const a = thread("a"), b = { ...thread("b"), cwd: "D:/other" }, c = thread("c");
    const view = render(<ThreadHistoryList {...props({ threads: [a, b, c], activeThreadId: "a" })} />);
    const rows = () => Array.from(view.container.querySelectorAll("[data-history-thread] .thread-title-text"), node => node.textContent);
    expect(rows()).toEqual(["a", "c"]);
    const main = view.container.querySelector<HTMLButtonElement>('[data-history-thread="a"] .thread-main')!;
    expect(main.getAttribute("aria-current")).toBe("page");
    expect(main.title).toContain("1970");
    expect(main.querySelector("small")).toBeNull();
    fireEvent.keyDown(main, { key: "ArrowDown", altKey: true });
    expect(rows()).toEqual(["c", "a"]);
    fireEvent.keyDown(main, { key: "ArrowDown", altKey: true });
    expect(rows()).toEqual(["c", "a"]);
  });
  it("keeps keyboard ordering without exposing redundant menu actions", () => {
    const values = props({ threads: [thread("a"), thread("b"), thread("c")] });
    const view = render(<ThreadHistoryList {...values} />);
    const rows = () => Array.from(view.container.querySelectorAll("[data-history-thread] .thread-title-text"), (node) => node.textContent);
    fireEvent.keyDown(view.container.querySelectorAll(".thread-main")[2], { key: "ArrowUp", altKey: true });
    expect(rows()).toEqual(["a", "c", "b"]);
    expect(values.onOpen).not.toHaveBeenCalled();
    fireEvent.contextMenu(view.container.querySelector(".thread-row")!);
    for (const name of ["上移", "下移", "重置手动排序"]) expect(screen.queryByRole("menuitem", { name })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(rows()).toEqual(["a", "c", "b"]);
    view.rerender(<ThreadHistoryList {...values} disabled />);
    fireEvent.keyDown(view.container.querySelectorAll(".thread-main")[2], { key: "ArrowUp", altKey: true });
    expect(rows()).toEqual(["a", "c", "b"]);
  });
  it("keeps full long names in the tooltip and rename input", () => {
    const name = "完整名称".repeat(30);
    const values = props({ threads: [{ ...thread("long"), name }] });
    const prompt = vi.fn(() => name);
    vi.stubGlobal("prompt", prompt);
    const view = render(<ThreadHistoryList {...values} />);
    const main = view.container.querySelector<HTMLButtonElement>(".thread-main")!;
    expect(main.title).toContain(name);
    expect(main.querySelector(".thread-title")?.textContent).toBe(name.slice(0, 59) + "…");
    fireEvent.contextMenu(main.closest(".thread-row")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    expect(prompt).toHaveBeenCalledWith("重命名会话", name);
    expect(values.onRename).not.toHaveBeenCalled();
  });
  it("switches between sessions and archives without reloading the current view", () => {
    const values = props();
    const view = render(<ThreadHistoryList {...values} />);
    const toggle = screen.getByRole("button", { name: "查看归档会话" });
    expect(view.container.querySelector(".history-toolbar")?.textContent).toBe("");
    fireEvent.keyDown(toggle, { key: "ArrowLeft" });
    fireEvent.keyDown(toggle, { key: "ArrowRight", altKey: true });
    expect(values.onShowArchived).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    view.rerender(<ThreadHistoryList {...values} archived threads={[]} />);
    expect(screen.getByRole("navigation", { name: "已归档会话" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "返回会话列表" })).toBe(toggle);
    expect(view.container.querySelector(".history-toolbar")?.textContent).toBe("");
    fireEvent.keyDown(toggle, { key: "ArrowRight" });
    fireEvent.click(toggle);
    expect(values.onArchive).not.toHaveBeenCalled();
    expect(values.onUnarchive).not.toHaveBeenCalled();
    expect(values.onShowArchived).toHaveBeenCalledTimes(2);
    expect(values.onShowArchived).toHaveBeenNthCalledWith(1, true);
    expect(values.onShowArchived).toHaveBeenNthCalledWith(2, false);
    expect(screen.queryByRole("button", { name: "分叉 Session" })).toBeNull();
  });

  it("disables Fork while running and restores from the archived view", () => {
    const onUnarchive = vi.fn();
    const onOpen = vi.fn();
    const { rerender } = render(<ThreadHistoryList {...props({
      runningThreadIds: new Set(["thread-1"]),
    })} />);
    rerender(<ThreadHistoryList {...props({ archived: true, onOpen, onUnarchive })} />);
    expect(screen.getByRole("button", { name: /thread-1/ }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "恢复 Session" }));
    expect(onOpen).not.toHaveBeenCalled();
    expect(onUnarchive).toHaveBeenCalledWith("thread-1");
  });

  it("keeps row actions separate from the title and opens the full menu from the context menu", () => {
    render(<ThreadHistoryList {...props()} />);

    const row = screen.getByRole("button", { name: /thread-1/ }).closest(".thread-row");
    expect(row).not.toBeNull();
    expect(row?.querySelector(".thread-copy")).toBeTruthy();
    expect(row?.querySelector(".thread-actions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "更多操作" })).toBeNull();

    fireEvent.contextMenu(row as HTMLElement);

    expect(row?.classList.contains("action-open")).toBe(true);
    expect(row?.querySelector(".thread-actions")?.classList.contains("menu-open")).toBe(true);
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "复制 Session ID" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "重命名" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "复制 Session ID" }));

    fireEvent.keyDown(screen.getByRole("menu"), { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "永久删除" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(row?.classList.contains("action-open")).toBe(false);
  });

  it("keeps the row actions available without opening the menu", () => {
    render(<ThreadHistoryList {...props()} />);

    const row = screen.getByRole("button", { name: /thread-1/ }).closest(".thread-row")!;
    expect(row.querySelectorAll(".thread-actions .compact-icon-button")).toHaveLength(2);
    expect(within(row as HTMLElement).getByRole("button", { name: "置顶" })).toBeTruthy();
    expect(within(row as HTMLElement).getByRole("button", { name: "归档" })).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("anchors the keyboard context menu to the row instead of the viewport origin", () => {
    render(<ThreadHistoryList {...props()} />);

    const row = screen.getByRole("button", { name: /thread-1/ }).closest(".thread-row") as HTMLElement;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ left: 10, top: 100, right: 240, bottom: 156, width: 230, height: 56, x: 10, y: 100, toJSON: () => ({}) });
    fireEvent.contextMenu(row, { clientX: 0, clientY: 0 });

    const menu = screen.getByRole("menu") as HTMLElement;
    expect(menu.style.top).toBe("152px");
  });

  it("reports copy feedback inline without a permanent timestamp row", async () => {
    render(<ThreadHistoryList {...props({ threads: [{ ...thread("thread-1"), path: "C:\\sessions\\1.jsonl" }] })} />);

    fireEvent.contextMenu(screen.getByRole("button", { name: /thread-1/ }).closest(".thread-row")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "复制 Session 路径" }));

    expect(await screen.findByText("已复制 Session 路径")).toBeTruthy();
    expect(writeClipboardText).toHaveBeenCalledWith("C:\\sessions\\1.jsonl");
    expect(screen.getByText("已复制 Session 路径").classList.contains("thread-feedback")).toBe(true);
  });
});
