// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import { ComposerGoalStatus } from "./ComposerGoalStatus";

afterEach(cleanup);

const goal: ThreadGoal = {
  threadId: "thread-1",
  objective: "完成权威状态接入",
  status: "active",
  tokenBudget: null,
  tokensUsed: 0,
  timeUsedSeconds: 0,
  createdAt: 1,
  updatedAt: 1,
};

describe("ComposerGoalStatus", () => {
  it("pauses without rewriting usage and validates the optional budget", async () => {
    const change = vi.fn().mockResolvedValue(goal);
    render(<ComposerGoalStatus goal={goal} onClear={vi.fn()} onChange={change} running />);
    fireEvent.click(screen.getByText("进行中"));
    fireEvent.click(screen.getByText("暂停"));
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith({ threadId: goal.threadId, status: "paused" }));
    fireEvent.click(screen.getByText("进行中"));
    const budget = screen.getByLabelText("Token 预算");
    fireEvent.change(budget, { target: { value: "-1" } });
    expect((screen.getByText("保存") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(budget, { target: { value: "45000" } });
    fireEvent.click(screen.getByText("保存"));
    expect(change).toHaveBeenLastCalledWith({ threadId: goal.threadId, tokenBudget: 45000 });
  });

  it("shows the authoritative objective and duration without making the status text destructive", () => {
    const onClear = vi.fn();
    render(<ComposerGoalStatus goal={{ ...goal, timeUsedSeconds: 131 }} onClear={onClear} onChange={vi.fn()} />);

    fireEvent.click(screen.getByText("目标：完成权威状态接入"));
    expect(onClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "清除当前目标：完成权威状态接入" }));

    expect(screen.getByText("目标：完成权威状态接入")).toBeTruthy();
    expect(screen.getByText("进行中")).toBeTruthy();
    expect(screen.getByText("2m 11s")).toBeTruthy();
    expect(onClear).toHaveBeenCalledOnce();
  });
});
