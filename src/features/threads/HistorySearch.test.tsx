// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Thread } from "../../generated/app-server/v2";
import { HistorySearch, type SearchProps } from "./HistorySearch";

afterEach(cleanup);
function setup(archived = false) {
  const thread = { id: "target", name: "示例", cwd: "C:/work" } as Thread;
  const api = {
    titles: vi.fn().mockResolvedValue({ data: [], nextCursor: null }),
    body: vi.fn().mockResolvedValue({ data: [{ thread, snippet: "🔎 栖舟 中文" }], nextCursor: null }),
    matches: vi.fn().mockResolvedValue({ data: [1,2].map(n => ({ turnId: String(n), itemId: "item" + n, turnCursor: "c" + n })), nextCursor: null }),
    read: vi.fn(async (_id: string, cursor: string) => ({
      id: cursor.slice(1), items: [{ type: "agentMessage", id: "item" + cursor.slice(1), text: "🔎 栖舟 原文" }],
    })),
  };
  const onOpen = vi.fn().mockResolvedValue(true);
  render(<HistorySearch api={api as unknown as SearchProps["api"]} archived={archived} hidden={["c:/hidden"]} disabled={false} onOpen={onOpen} />);
  fireEvent.click(screen.getByRole("button", { name: /搜索.*会话/ }));
  const field = screen.getByLabelText("搜索标题或正文");
  return { api, field, onOpen, thread };
}

it("opens the exact occurrence of identical replies after composition", async () => {
  const { api, field, onOpen } = setup();
  fireEvent.compositionStart(field);
  fireEvent.change(field, { target: { value: "栖舟" } });
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  expect(api.titles).not.toHaveBeenCalled();
  fireEvent.compositionEnd(field);
  await screen.findByText("示例");
  await act(async () => { fireEvent.keyDown(field, { key: "Enter" }); });
  expect(api.read).toHaveBeenCalledWith("target","c1");
  await act(async () => { fireEvent.click(screen.getByLabelText("下一处")); });
  expect(api.read).toHaveBeenCalledWith("target","c2");
  fireEvent.click(screen.getByText("打开会话"));
  expect(onOpen).toHaveBeenCalledWith("target", { turnId: "2", itemId: "item2", turnCursor: "c2" });
});

it("keeps the title fallback, filters private sources and pages past an invisible page", async () => {
  const { api, thread, field } = setup(true);
  api.titles.mockResolvedValueOnce({
    data: [{...thread, cwd:"C:/hidden"}, {...thread, id:"ephemeral", ephemeral:true},
      {...thread, id:"pet", threadSource:"xizhou-plugin"}], nextCursor:"next",
  }).mockResolvedValueOnce({ data:[thread], nextCursor:null });
  api.body.mockRejectedValueOnce(Error("unsupported"));
  fireEvent.change(field, { target: { value:"栖舟" } });
  await screen.findByText(/仅查标题/);
  expect(screen.queryByText("示例")).toBeNull();
  fireEvent.click(screen.getByText("更多标题"));
  await screen.findByText("示例");
  expect(api.titles).toHaveBeenLastCalledWith("栖舟",true,"next");
  expect(screen.queryByText("打开会话")).toBeNull();
});

it("continues looking for body matches while a title is being previewed", async () => {
  const { api, thread, field } = setup();
  let finish!: (data: object) => void;
  api.titles.mockResolvedValue({ data: [thread], nextCursor: null });
  api.body.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  api.read.mockResolvedValueOnce({ id: "1", items: [{ type: "agentMessage", id: "first", text: "标题预览" }] });
  fireEvent.change(field, { target: { value: "栖舟" } });
  fireEvent.click(await screen.findByText("示例"));
  await screen.findByText("标题预览");
  await act(async () => finish({ data: [{ thread, snippet: "包含栖舟" }], nextCursor: null }));
  fireEvent.click(screen.getByLabelText("返回结果"));
  expect(screen.getByText("正文")).toBeTruthy();
});

it("discards an older query and refuses to substitute another message after edits", async () => {
  const { api, field, thread } = setup();
  let finish!: (data: object) => void;
  api.titles.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.change(field, { target: { value: "first" } });
  await waitFor(() => expect(api.titles).toHaveBeenCalledOnce());
  fireEvent.change(field, { target: { value: "栖舟" } });
  await screen.findByText("示例");
  await act(async () => finish({ data: [{ ...thread, name: "过期" }], nextCursor: null }));
  expect(screen.queryByText("过期")).toBeNull();
  api.read.mockResolvedValueOnce({ id:"1", items:[{ type:"agentMessage", id:"other", text:"栖舟" }] });
  fireEvent.click(screen.getByText("示例"));
  await screen.findByText(/已修改或删除/);
  expect(screen.queryByText("打开会话")).toBeNull();
});
