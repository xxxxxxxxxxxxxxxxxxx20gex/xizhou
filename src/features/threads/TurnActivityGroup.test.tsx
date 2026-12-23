// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TurnActivityGroup, TurnWorkStatus } from "./TurnActivityGroup";

function renderActivity(active: boolean, startedAt: number | null, durationMs: number | null, retryingMessage: string | null = null) {
  return render(<TurnWorkStatus active={active} startedAt={startedAt} durationMs={durationMs} retryingMessage={retryingMessage} />);
}

describe("TurnActivityGroup timing", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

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

  fireEvent.click(view.getByText("查看图片"));
  await waitFor(() => expect(readFile).toHaveBeenCalledWith("C:/work/My Image.png"));
  expect(view.getByText("C:/work/My Image.png")).toBeTruthy();
});
