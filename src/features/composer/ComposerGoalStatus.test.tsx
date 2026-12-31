// @vitest-environment happy-dom

import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import { useGoalInspector } from "../app/useGoalInspector";
import { useResizablePanels } from "../layout/useResizablePanels";
import type { AgentSession } from "../runtime/useAgentSession";
import { ComposerGoalStatus } from "./ComposerGoalStatus";
import { GoalEditor } from "./GoalEditor";

afterEach(cleanup);

const goal: ThreadGoal = {
  threadId: "thread-1",
  objective: "完成权威状态接入",
  status: "active",
  tokenBudget: null,
  tokensUsed: 4800,
  timeUsedSeconds: 131,
  createdAt: 1,
  updatedAt: 1,
};

function Fixture({ current = goal, onClear = vi.fn(), onChange = vi.fn() }: {
  current?: ThreadGoal | null;
  onClear?: () => Promise<void>;
  onChange?: AgentSession["setThreadGoal"];
}) {
  const layout = useResizablePanels();
  const [error, setUiError] = useState("");
  const session = {
    threadGoal: current, currentThreadId: () => current?.threadId ?? null, codexHome: "fixture", openingThreadId: null, setThreadGoal: onChange,
  } as AgentSession;
  const panel = useGoalInspector({ ...layout, session, clearActiveGoal: onClear, setUiError });
  return <>
    {current && <ComposerGoalStatus key={panel.key} goal={current} running busy={panel.busy} editing={panel.visible}
      editRef={panel.editRef} onEdit={panel.open} onClear={panel.clear} onToggle={panel.toggle} />}
    <GoalEditor goal={current} threadId={current?.threadId ?? goal.threadId} editing={layout.inspectorView === "goal"}
      onClose={panel.close} onHide={panel.hide} editorRef={panel.editorRef}
      maximized={false} onToggleMaximize={vi.fn()} busy={panel.busy} onSave={panel.save} />
    {error && <span role="alert">{error}</span>}
  </>;
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const text = () => screen.getByLabelText<HTMLTextAreaElement>("目标内容");
const change = (field: Element, value: string) => fireEvent.change(field, { target: { value } });

describe("目标控制条和侧栏", () => {
  it("shows the Core clock and toggles only the status without rewriting usage", async () => {
    const save = vi.fn().mockResolvedValue(goal);
    const { rerender } = render(<Fixture onChange={save} />);
    expect(screen.getByText("2m 11s")).toBeTruthy();
    expect(screen.getByText("目标进行中")).toBeTruthy();
    await act(async () => fireEvent.click(button("暂停目标")));
    expect(save).toHaveBeenCalledWith({ threadId: goal.threadId, status: "paused" });
    expect(screen.queryByLabelText("目标内容")).toBeNull();
    rerender(<Fixture current={{ ...goal, status: "paused" }} onChange={save} />);
    await act(async () => fireEvent.click(button("继续目标")));
    expect(save).toHaveBeenLastCalledWith({ threadId: goal.threadId, status: "active" });
    rerender(<Fixture current={{ ...goal, status: "complete" }} />);
    expect(screen.queryByLabelText("继续目标")).toBeNull();
  });

  it("opens editing from the summary, requires explicit clear, and cancels on Escape", async () => {
    const clear = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<Fixture onClear={clear} />);
    fireEvent.click(screen.getByText(goal.objective));
    expect(text().value).toBe(goal.objective);
    expect(document.activeElement).toBe(text());
    fireEvent.click(button("清除当前目标"));
    fireEvent.keyDown(button("取消"), { key: "Escape" });
    expect(clear).not.toHaveBeenCalled();
    fireEvent.click(button("清除当前目标"));
    await act(async () => fireEvent.click(button("清除")));
    expect(clear).toHaveBeenCalledOnce();
    change(text(), "清除前草稿");
    rerender(<Fixture current={null} />);
    expect(screen.queryByLabelText("目标内容")).toBeNull();
    rerender(<Fixture current={{ ...goal, objective: "同一秒新建的目标" }} />);
    fireEvent.click(button("编辑目标"));
    expect(text().value).toBe("同一秒新建的目标");
  });

  it("sends a budget-only patch, including explicit null, and blocks invalid values", async () => {
    const save = vi.fn().mockResolvedValue(goal);
    const { rerender } = render(<Fixture onChange={save} />);
    fireEvent.click(button("编辑目标"));
    fireEvent.click(screen.getByRole("button", { name: /预算/ }));
    const budget = screen.getByLabelText("Token 预算");
    change(budget, "-1");
    expect(button("保存").disabled).toBe(true);
    change(budget, "45000");
    await act(async () => fireEvent.click(button("保存")));
    expect(save).toHaveBeenLastCalledWith({ threadId: goal.threadId, tokenBudget: 45000 });
    rerender(<Fixture current={{ ...goal, tokenBudget: 45000 }} onChange={save} />);
    change(budget, "");
    await act(async () => fireEvent.click(button("保存")));
    expect(save).toHaveBeenLastCalledWith({ threadId: goal.threadId, tokenBudget: null });
  });

  it("preserves drafts across updates and navigation, and uses the latest values on revert", () => {
    const { rerender } = render(<Fixture />);
    fireEvent.click(button("编辑目标"));
    change(text(), "原会话草稿");
    rerender(<Fixture current={{ ...goal, tokensUsed: 5600, timeUsedSeconds: 140 }} />);
    expect(text().value).toBe("原会话草稿");
    expect(button("保存").disabled).toBe(false);
    fireEvent.click(button("关闭目标编辑"));
    expect(document.activeElement).toBe(button("编辑目标"));
    rerender(<Fixture current={{ ...goal, threadId: "other" }} />);
    fireEvent.click(button("编辑目标"));
    expect(text().value).toBe(goal.objective);
    fireEvent.click(button("关闭目标编辑"));
    rerender(<Fixture current={{ ...goal, objective: "来自内核的修改" }} />);
    fireEvent.click(button("编辑目标"));
    expect(text().value).toBe("原会话草稿");
    expect(button("保存").disabled).toBe(true);
    fireEvent.click(button("载入最新目标"));
    expect(text().value).toBe("来自内核的修改");
    expect(button("保存").disabled).toBe(true);
  });

  it("keeps a failed draft for retry, and saves changed text as paused only once with Ctrl+S", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("未连接")).mockResolvedValue(goal);
    render(<Fixture onChange={save} />);
    fireEvent.click(button("编辑目标"));
    change(text(), " 新目标 ");
    fireEvent.keyDown(text(), { ctrlKey: true, altKey: true, key: "s" });
    expect(save).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(button("保存")));
    expect(screen.getByRole("alert").textContent).toBe("未连接");
    expect(text().value).toBe(" 新目标 ");
    await act(async () => {
      fireEvent.keyDown(text(), { ctrlKey: true, key: "s", repeat: true });
      fireEvent.keyDown(text(), { ctrlKey: true, key: "s" });
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ threadId: goal.threadId, status: "paused", objective: "新目标" });
    expect(button("保存").disabled).toBe(true);
  });
});
