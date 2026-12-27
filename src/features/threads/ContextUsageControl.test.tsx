// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ContextUsageControl } from "./ContextUsageControl";

afterEach(cleanup);

it("keeps unknown usage focusable and guards compression during a turn and a pending request", async () => {
  let finish!: () => void;
  const onCompact = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const { rerender } = render(<ContextUsageControl usage={null} running onCompact={onCompact} />);
  const button = screen.getByRole("button", { name: /暂无用量记录/ });
  expect(button.textContent).not.toContain("0 tokens");
  expect(button.textContent).not.toContain("0%");
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(onCompact).not.toHaveBeenCalled();
  rerender(<ContextUsageControl usage={null} running={false} onCompact={onCompact} />);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onCompact).toHaveBeenCalledOnce();
  finish();
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
});

it("shows the restored window and cumulative count independently, including an unknown limit", () => {
  const usage = { last: { totalTokens: 22_400 }, total: { totalTokens: 33_800 }, modelContextWindow: 258_400 };
  const props = { running: false, onCompact: vi.fn() };
  const { rerender } = render(<ContextUsageControl usage={usage} {...props} />);
  const button = screen.getByRole("button", { name: /22,400 \/ 258,400 tokens · 8.7%.*33,800 tokens/ });
  expect(button.textContent).toContain("9%");
  rerender(<ContextUsageControl usage={{ ...usage, modelContextWindow: null }} {...props} />);
  expect(button.textContent).toContain("—");
  expect(button.getAttribute("aria-label")).toMatch(/22,400 tokens · 模型未上报上下文窗口.*33,800 tokens/);
  expect(props.onCompact).not.toHaveBeenCalled();
});
