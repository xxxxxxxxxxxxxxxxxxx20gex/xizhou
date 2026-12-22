// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionModeSelector } from "./PermissionModeSelector";

afterEach(cleanup);

async function renderSelector(value: "read" | "workspace" | "full" = "workspace", denied = "") {
  const onChange = vi.fn();
  const onReviewerChange = vi.fn();
  render(
    <PermissionModeSelector
      loadProfiles={async () => [":read-only", ":workspace", ":danger-full-access"].map(id => ({ id, allowed: id !== denied, description: null }))}
      onError={vi.fn()}
      value={value}
      reviewer="user"
      onChange={onChange}
      onReviewerChange={onReviewerChange}
    />,
  );
  await act(async () => { fireEvent.click(screen.getByRole("button")); });
  return { onChange, onReviewerChange };
}

describe("PermissionModeSelector", () => {
  it("does not apply draft permissions before the saved thread reports its own settings", async () => {
    const onChange = vi.fn();
    render(<PermissionModeSelector value={null} reviewer="user" onError={vi.fn()} onChange={onChange} onReviewerChange={vi.fn()}
      loadProfiles={async () => [{ id: ":danger-full-access", allowed: true, description: null }]} />);
    const trigger = screen.getByRole("button", { name: "权限待确认" });
    expect(screen.queryByText("完全访问")).toBeNull();
    await act(async () => { fireEvent.click(trigger); });
    fireEvent.click(screen.getByRole("menuitemradio", { name: /完全访问/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("menuitemcheckbox")).toBeNull();
  });

  it("shows the saved scope on the trigger only until Core confirms the active profile", async () => {
    const props = {
      reviewer: "user" as const, onError: vi.fn(), onChange: vi.fn(), onReviewerChange: vi.fn(),
      loadProfiles: async () => [":read-only", ":danger-full-access"].map(id => ({ id, allowed: true, description: null })),
    };
    const view = render(<PermissionModeSelector {...props} value={null} savedMode="full" />);
    const trigger = screen.getByRole("button", { name: "完全访问" });
    expect(trigger.classList.contains("danger")).toBe(true);
    expect(trigger.title).toContain("上次保存");
    await act(async () => { fireEvent.click(trigger); });
    expect(screen.queryByRole("menuitemradio", { checked: true })).toBeNull();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /完全访问/ }));
    expect(props.onChange).not.toHaveBeenCalled();
    view.rerender(<PermissionModeSelector {...props} value="read" savedMode="full" />);
    expect(trigger.textContent).toBe("只读");
    expect(trigger.classList.contains("danger")).toBe(false);
    expect(screen.getByRole("menuitemradio", { checked: true }).textContent).toContain("只读");
  });

  it("shows the three native sandbox access levels", async () => {
    await renderSelector();

    expect(screen.getByRole("menuitemradio", { name: /只读/ })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /工作区写入/ })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /完全访问/ })).toBeTruthy();
    expect(screen.queryByText("请求批准")).toBeNull();
    expect(screen.queryByText("替我审批")).toBeNull();
  });

  it("skips profiles denied by Core for pointer and keyboard selection", async () => {
    const { onChange } = await renderSelector("workspace", ":danger-full-access");
    fireEvent.click(screen.getByRole("menuitemradio", { name: /完全访问/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox"));
  });

  it("selects a sandbox level independently", async () => {
    const { onChange } = await renderSelector();

    fireEvent.click(screen.getByRole("menuitemradio", { name: /只读/ }));
    expect(onChange).toHaveBeenCalledWith("read");
  });

  it("focuses the current mode and supports arrow navigation and focus return", async () => {
    const { onChange } = await renderSelector();
    const trigger = screen.getByRole("button", { name: /工作区写入/ });
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: /工作区写入/ }));

    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(screen.getAllByRole("menuitemradio")[0]);
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox", { name: /自动风险审查/ }));

    fireEvent.click(screen.getByRole("menuitemradio", { name: /只读/ }));
    expect(onChange).toHaveBeenCalledWith("read");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("offers automatic review only when approvals can occur", async () => {
    const { onReviewerChange } = await renderSelector();

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /自动风险审查/ }));
    expect(onReviewerChange).toHaveBeenCalledWith("auto_review");

    cleanup();
    await renderSelector("full");
    expect(screen.queryByRole("menuitemcheckbox", { name: /自动风险审查/ })).toBeNull();
  });
});
