// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { TurnActivityGroup, TurnWorkStatus } from "./TurnActivityGroup";

function renderActivity(active: boolean, startedAt: number | null, durationMs: number | null, retryingMessage: string | null = null) {
  return render(<TurnWorkStatus active={active} startedAt={startedAt} durationMs={durationMs} retryingMessage={retryingMessage} />);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("TurnActivityGroup timing", () => {

  it("updates elapsed time while a turn is running", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-14T10:00:05Z"));
    const startedAt = Date.now() / 1_000 - 5;

    renderActivity(true, startedAt, null);
    expect(screen.getByText("正在处理 5s")).toBeTruthy();

    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByText("正在处理 6s")).toBeTruthy();
  });

  it("renders the processing header before the first activity item", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-14T10:00:05Z"));
    const startedAt = Date.now() / 1_000 - 5;

    renderActivity(true, startedAt, null);
    expect(screen.getByText("正在处理 5s")).toBeTruthy();
    expect(screen.queryByText("正在等待模型响应")).toBeNull();
  });

  it("freezes the final duration after completion", () => {
    renderActivity(false, 100, 8_421);

    expect(screen.getByText("已处理 8s")).toBeTruthy();
  });

  it("keeps a reconnect notice inside the active process status", () => {
    const view = renderActivity(true, Date.now() / 1_000, null, "Reconnecting... 1/5");

    expect(screen.getByText("Reconnecting... 1/5").closest(".turn-work-status")).toBeTruthy();
    view.rerender(
      <TurnWorkStatus active={false} startedAt={100} durationMs={8_000} retryingMessage="Reconnecting... 1/5" />,
    );
    expect(screen.queryByText("Reconnecting... 1/5")).toBeNull();
  });

  it("clears its timer when removed", () => {
    vi.useFakeTimers();
    const view = renderActivity(true, Date.now() / 1_000, null);
    expect(vi.getTimerCount()).toBe(1);

    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("reads a Core imageView file URL as a local file in the activity", async () => {
  const readFile = vi.fn(async () => "AA==");
  const view = render(<TurnActivityGroup items={[{ type: "imageView", id: "image", path: "file:///C:/work/My%20Image.png" }]} active={false} turnId="turn-1" activeItemTurnIds={{}} mcpProgressByItemId={{}} readFile={readFile} />);

  fireEvent.click(view.getByText("已查看 1 张图片"));
  await waitFor(() => expect(readFile).toHaveBeenCalledWith("C:/work/My Image.png"));
  expect(view.getByRole("link", { name: "My Image.png" }).title).toBe("C:/work/My Image.png");
});

it("groups only adjacent operations and reflects active image views and compactions", async () => {
  const readFile = vi.fn(async () => "AA==");
  const items: ThreadItem[] = [
    { type: "imageView", id: "one", path: "C:/work/one.png" },
    { type: "imageView", id: "two", path: "C:/work/two.png" },
    { type: "agentMessage", id: "message", phase: "commentary", text: "核对调整后的界面",
      moderation: null, memoryCitation: null, questions: null, delivery: null },
    { type: "imageView", id: "three", path: "C:/work/three.png" },
    { type: "contextCompaction", id: "compact" },
    { type: "reasoning", id: "progress", summary: ["**整理改动**\n\n检查排版和交互"], content: [] },
  ];
  const props = { items, active: true, turnId: "t", mcpProgressByItemId: {}, readFile };
  const view = render(<TurnActivityGroup {...props} activeItemTurnIds={{ three: "t", compact: "t" }} />);
  expect(screen.getByText("正在查看 1 张图片")).toBeTruthy();
  expect(screen.getByText("正在压缩上下文")).toBeTruthy();
  expect(screen.getByText("整理改动")).toBeTruthy();
  expect(readFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("已查看 2 张图片"));
  await waitFor(() => expect(readFile).toHaveBeenCalledTimes(2));
  expect(readFile).not.toHaveBeenCalledWith("C:/work/three.png");
  view.rerender(<TurnActivityGroup {...props} activeItemTurnIds={{}} />);
  expect(screen.getByText("上下文已压缩")).toBeTruthy();
  expect(screen.getByText("已查看 1 张图片")).toBeTruthy();
  expect(readFile).toHaveBeenCalledTimes(2);
  expect(view.container.textContent).toMatch(/2 张图片.*核对调整后的界面.*1 张图片.*上下文已压缩/s);
});

it("counts command items once and keeps declined and failed commands distinct", () => {
  const command: Extract<ThreadItem, { type: "commandExecution" }> = {
    type: "commandExecution", id: "cmd", command: "pnpm test", status: "completed", pluginId: null,
    scriptPath: null, cwd: "C:/work", processId: null, source: "agent", aggregatedOutput: null,
    exitCode: 0, durationMs: 800, commandActions: [{ type: "unknown", command: "pnpm test" }],
  };
  const items: ThreadItem[] = [
    command, { ...command, id: "fail", status: "failed", exitCode: 1 },
    { ...command, id: "decline", status: "declined", exitCode: null },
    { type: "contextCompaction", id: "compact" },
    { ...command, id: "last", status: "declined", exitCode: null },
  ];
  render(<TurnActivityGroup items={items} active={false} turnId="t" activeItemTurnIds={{}} mcpProgressByItemId={{}} />);
  expect(screen.getByText("已执行 2 条命令 · 1 条失败 · 1 条未执行")).toBeTruthy();
  expect(screen.getByText("1 条命令未执行")).toBeTruthy();
});
