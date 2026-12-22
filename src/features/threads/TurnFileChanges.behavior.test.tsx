// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TurnFileChanges } from "./TurnFileChanges";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";

afterEach(cleanup);
const items: Extract<ThreadItem, { type: "fileChange" }>[] = [{ type: "fileChange", id: "file", status: "completed", changes: [{ path: "index.html", kind: { type: "add" }, diff: "" }] }];
it("opens generated files and locates them in Explorer", () => {
  const open = vi.fn();
  const reveal = vi.fn();
  render(<TurnFileChanges items={items} onOpenPath={open} onOpenInExplorer={reveal} />);
  fireEvent.click(screen.getByText("index.html"));
  fireEvent.click(screen.getByRole("button", { name: /定位/ }));
  expect(open).toHaveBeenCalledWith("index.html");
  expect(reveal).toHaveBeenCalledWith("index.html");
});
it("reuses unchanged patches during streaming and tracks changed counts and callbacks", () => {
  const read = vi.fn(() => "+a\n+b");
  const file = { ...items[0], changes: [{ ...items[0].changes[0], get diff() { return read(); } }] };
  const first = vi.fn(), next = vi.fn();
  const view = render(<TurnFileChanges items={[file]} onOpenPath={first} />);
  const total = () => view.container.querySelector(".turn-file-changes-total")?.textContent;
  expect(total()).toBe("+2");
  view.rerender(<TurnFileChanges items={[file]} onOpenPath={first} />);
  expect(read).toHaveBeenCalledOnce();
  const update = { ...items[0], id: "another", changes: [{ ...items[0].changes[0], diff: "-old\n+new" }] };
  view.rerender(<TurnFileChanges items={[file, update]} onOpenPath={first} />);
  expect(total()).toBe("+3-1");
  expect(screen.getByText("文件变更 · 1")).toBeTruthy();
  view.rerender(<TurnFileChanges items={[file, update]} onOpenPath={next} />);
  fireEvent.click(screen.getByText("index.html"));
  expect(next).toHaveBeenCalledWith("index.html");
  expect(first).not.toHaveBeenCalled();
});

it("shows opening failures", async () => {
  render(<TurnFileChanges items={items} onOpenPath={async () => { throw new Error("File missing"); }} />);
  fireEvent.click(screen.getByText("index.html"));
  expect((await screen.findByRole("alert")).textContent).toBe("File missing");
});
