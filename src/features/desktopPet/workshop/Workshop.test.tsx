// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PluginAgent } from "@xizhou/plugin-api";
import { readPlan, savePlan } from "./plans";
import { templates } from "./templates";
import Workshop from "./Workshop";

vi.mock("./plans", async original => ({
  ...await original<typeof import("./plans")>(), readPlan: vi.fn(), savePlan: vi.fn(),
}));
vi.mock("@xyflow/react", () => ({
  ReactFlowProvider: ({ children }: React.PropsWithChildren) => children,
  useReactFlow: () => ({ fitView: vi.fn() }),
}));
vi.mock("./Canvas", async () => ({
  Stage: (await import("react")).createContext(null), Canvas: () => null,
}));
vi.mock("./Palette", () => ({ Palette: () => null }));
vi.mock("../whiteDog", () => ({ stageDog: async () => undefined }));

const pet = { clips: [], mode: "inline" as const, editLibrary: vi.fn() };
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it.each(["active", "draft"])("does not offer a writable fallback after a failed %s read", async slot => {
  const draft = { ...templates(), name: "原草稿" };
  const active = { ...templates(), name: "原方案" };
  vi.mocked(readPlan).mockImplementation(async key => {
    if (key === slot) throw Error("读取失败");
    return key === "draft" ? draft : active;
  });
  render(<Workshop visible pet={pet} close={vi.fn()} />);
  const error = await screen.findByRole("alert");
  expect(error.textContent).toContain("读取失败");
  expect(screen.queryByText("保存草稿")).toBeNull();
  fireEvent.keyDown(error, { key: "s", ctrlKey: true });
  expect(savePlan).not.toHaveBeenCalled();
  vi.mocked(readPlan).mockImplementation(async key => key === "draft" ? draft : active);
  fireEvent.click(screen.getByText("重试"));
  await screen.findByDisplayValue("原草稿");
  await act(async () => fireEvent.click(screen.getByText("保存草稿")));
  expect(savePlan).toHaveBeenCalledWith("draft", draft);
});

it("keeps AI work through export confirmation and saving, but cancels on a real edit", async () => {
  const ask = vi.fn<PluginAgent>(({ signal }) => new Promise(resolve => {
    signal.addEventListener("abort", () => resolve(""), { once: true });
  }));
  vi.mocked(readPlan).mockResolvedValue(templates());
  render(<Workshop visible pet={pet} close={vi.fn()} askAgent={ask} />);
  const input = await screen.findByLabelText<HTMLTextAreaElement>("AI 编排要求");
  fireEvent.change(input, { target: { value: "加一个等待" } });
  fireEvent.submit(input.form!);
  const { signal } = ask.mock.calls[0][0];
  fireEvent.click(screen.getByLabelText("导出分享"));
  fireEvent.click(screen.getByText("取消"));
  await act(async () => fireEvent.click(screen.getByText("保存草稿")));
  expect(signal.aborted).toBe(false);
  fireEvent.change(screen.getByLabelText("方案名称"), { target: { value: "手改" } });
  expect(signal.aborted).toBe(true);
  expect(input.value).toBe("加一个等待");
});

it("applies an AI reply only after the user finishes the pending confirmation", async () => {
  const ask: PluginAgent = async ({ tools }) => {
    const read = tools.find(t => t.name === "pet_read_canvas")!;
    const edit = tools.find(t => t.name === "pet_edit_canvas")!;
    const { steps } = JSON.parse(await read.call({}));
    await edit.call({ steps, name: "新的问候" });
    return "完成";
  };
  vi.mocked(readPlan).mockResolvedValue(templates());
  render(<Workshop visible pet={pet} close={vi.fn()} askAgent={ask} />);
  const input = await screen.findByLabelText<HTMLTextAreaElement>("AI 编排要求");
  fireEvent.change(input, { target: { value: "改个名字" } });
  await act(async () => {
    fireEvent.submit(input.form!);
    fireEvent.click(screen.getByLabelText("导出分享"));
  });
  expect(screen.queryByText("新的问候")).toBeNull();
  fireEvent.click(screen.getByText("取消"));
  expect(screen.getByText("新的问候")).toBeTruthy();
  expect(screen.getByText("未保存")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("撤销"));
  expect(screen.getByText("打个招呼")).toBeTruthy();
});
