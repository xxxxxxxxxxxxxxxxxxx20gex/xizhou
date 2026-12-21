// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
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
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));

const pet = { clips: [], mode: "inline" as const, editLibrary: vi.fn() };
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("waits for a confirmed export, keeps edits after cancellation or failure and reveals only the actual file", async () => {
  vi.mocked(readPlan).mockResolvedValue(templates());
  const destination = "D:/exports/新方案.json";
  vi.mocked(invoke).mockResolvedValueOnce(null).mockRejectedValueOnce("写入失败").mockResolvedValueOnce(destination);
  render(<Workshop visible pet={pet} close={vi.fn()} />);
  const input = await screen.findByLabelText<HTMLInputElement>("方案名称");
  fireEvent.change(input, { target: { value: "新方案" } });
  const start = () => fireEvent.click(screen.getByLabelText("导出分享"));
  async function confirm() {
    start();
    await act(async () => fireEvent.click(screen.getByText("确认导出分享")));
  }
  start();
  fireEvent.click(screen.getByText("取消"));
  expect(invoke).not.toHaveBeenCalled();
  await confirm();
  expect(invoke).toHaveBeenCalledOnce();
  expect(screen.queryByText(/已保存到/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  await confirm();
  expect(screen.getByRole("alert").textContent).toBe("写入失败");
  await confirm();
  expect(screen.getByText(`已保存到 ${destination}`)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input.value).toBe("新方案");
  expect(screen.getByText("未保存")).toBeTruthy();
  expect(savePlan).not.toHaveBeenCalled();
  vi.mocked(revealItemInDir).mockRejectedValueOnce("目录不可用");
  await act(async () => fireEvent.click(screen.getByText("在文件夹中显示")));
  expect(screen.getByRole("alert").textContent).toContain("目录不可用");
  expect(screen.getByText(`已保存到 ${destination}`)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByText("在文件夹中显示")));
  expect(revealItemInDir).toHaveBeenLastCalledWith(destination);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByLabelText("关闭提示"));
  expect(screen.queryByText(/已保存到/)).toBeNull();
});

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

it("keeps AI work through confirmation, saving, renaming and library refresh; stops on explicit cancellation", async () => {
  const ask = vi.fn<PluginAgent>(({ signal }) => new Promise(resolve => {
    signal.addEventListener("abort", () => resolve(""), { once: true });
  }));
  vi.mocked(readPlan).mockResolvedValue(templates());
  const view = render(<Workshop visible pet={pet} close={vi.fn()} askAgent={ask} />);
  const input = await screen.findByLabelText<HTMLTextAreaElement>("AI 编排要求");
  fireEvent.change(input, { target: { value: "加一个等待" } });
  fireEvent.submit(input.form!);
  const { signal } = ask.mock.calls[0][0];
  fireEvent.click(screen.getByLabelText("导出分享"));
  fireEvent.click(screen.getByText("取消"));
  await act(async () => fireEvent.click(screen.getByText("保存草稿")));
  expect(signal.aborted).toBe(false);
  fireEvent.change(screen.getByLabelText("方案名称"), { target: { value: "手改" } });
  view.rerender(<Workshop visible pet={{ ...pet, clips: [{name:"extra"}] }} close={vi.fn()} askAgent={ask} />);
  expect(signal.aborted).toBe(false);
  fireEvent.click(screen.getByLabelText("停止编排"));
  expect(signal.aborted).toBe(true);
  expect(input.value).toBe("加一个等待");
});

async function startDesign() {
  let finish!: () => void;
  const ask = vi.fn<PluginAgent>(async ({ tools }) => {
    const { steps } = JSON.parse(await tools.find(t => t.name === "pet_read_canvas")!.call({}));
    await tools.find(t => t.name === "pet_edit_canvas")!.call({ steps, name: "新问候" });
    await new Promise<void>(resolve => { finish = resolve; });
    return "完成";
  });
  vi.mocked(readPlan).mockResolvedValue(templates());
  render(<Workshop visible pet={pet} close={vi.fn()} askAgent={ask} />);
  const input = await screen.findByLabelText<HTMLTextAreaElement>("AI 编排要求");
  fireEvent.change(input, { target: { value: "修改问候" } });
  await act(async () => fireEvent.submit(input.form!));
  return { ask, input, signal: ask.mock.calls[0][0].signal, complete: () => act(async () => finish()) };
}

it("only applies to the original flow, never a copy, even if navigation happens before completion", async () => {
  const { complete, signal } = await startDesign();
  fireEvent.click(screen.getByLabelText("复制工作流"));
  await complete();
  expect(signal.aborted).toBe(false);
  expect(screen.queryByText("新问候")).toBeNull();
  fireEvent.click(screen.getByText("返回原工作流"));
  expect(screen.getByText("新问候")).toBeTruthy();
  expect(screen.getByText(/副本/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>("选择工作流").value).toBe("0");
});

it("aborts a deleted target even when the next flow takes its index", async () => {
  const { complete, signal } = await startDesign();
  fireEvent.click(screen.getByLabelText("删除工作流"));
  fireEvent.click(screen.getByText("确认删除工作流"));
  expect(signal.aborted).toBe(true);
  await complete();
  expect(screen.queryByText("新问候")).toBeNull();
  expect(screen.getByText("陪伴工作")).toBeTruthy();
});

it.each(["应用 AI 方案", "保留当前画布"])("resolves concurrent edits once: %s", async choice => {
  const { complete, ask, input, signal } = await startDesign();
  const priority = screen.getByLabelText<HTMLSelectElement>("优先级");
  fireEvent.change(priority, { target: { value: "1" } });
  await complete();
  expect(signal.aborted).toBe(false);
  expect(screen.queryByText("新问候")).toBeNull();
  fireEvent.change(priority, { target: { value: "2" } });
  fireEvent.click(screen.getByText(choice));
  if (choice === "应用 AI 方案") {
    expect(screen.getByText("新问候")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("撤销"));
  } else expect(input.value).toBe("修改问候");
  expect(screen.getByText("打个招呼")).toBeTruthy();
  expect(priority.value).toBe("2");
  expect(ask).toHaveBeenCalledTimes(1);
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
