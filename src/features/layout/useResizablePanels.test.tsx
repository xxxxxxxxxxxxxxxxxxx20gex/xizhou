// @vitest-environment happy-dom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_SIDEBAR_WIDTH } from "./panelLayout";
import { useResizablePanels } from "./useResizablePanels";

describe("useResizablePanels", () => {
  it("keeps user sizing separate for chat, goals, files and the home view", () => {
    const { result } = renderHook(useResizablePanels);
    act(() => result.current.setInspectorView("chat"));
    const handle = document.createElement("div");
    const grid = document.createElement("section");
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900);
    handle.getBoundingClientRect = () => new DOMRect(960, 0, 6, 900);
    result.current.workspaceGridRef.current = grid;
    act(() => result.current.resizePanelByKey({
      currentTarget: handle, key: "ArrowLeft", preventDefault() {},
    } as React.KeyboardEvent<HTMLDivElement>, "inspector"));
    expect(result.current.inspectorWidth).toBe(496);
    act(() => result.current.setInspectorView("files"));
    expect(result.current.inspectorWidth).toBe(400);
    act(() => result.current.setInspectorView("goal"));
    expect(result.current.inspectorWidth).toBe(480);
    act(() => result.current.setInspectorView("home"));
    expect(result.current.inspectorWidth).toBe(288);
    act(() => result.current.setInspectorView("chat"));
    expect(result.current.inspectorWidth).toBe(496);
  });

  it("moves the left divider from its current position after the chat has been clamped", () => {
    const { result } = renderHook(useResizablePanels);
    const grid = document.createElement("section");
    const handle = document.createElement("div");
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900);
    result.current.workspaceGridRef.current = grid;
    function step(key: string, x: number) {
      handle.getBoundingClientRect = () => new DOMRect(x - 7, 0, 14, 900);
      act(() => result.current.resizePanelByKey({
        currentTarget: handle, key, preventDefault() {},
      } as React.KeyboardEvent<HTMLDivElement>, "sidebar"));
    }
    step("ArrowRight", 404);
    act(() => { result.current.setInspectorView("chat"); result.current.setInspectorOpen(true); });
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 1180, 900);
    step("ArrowLeft", 420);
    expect(result.current.sidebarWidth).toBe(404);
    step("ArrowRight", 404);
    expect(result.current.sidebarWidth).toBe(420);
    expect(result.current.inspectorWidth).toBe(480);
  });

  it("opens the session sidebar and collapses the inspector by default", () => {
    const { result } = renderHook(useResizablePanels);

    expect(result.current.sidebarOpen).toBe(true);
    expect(result.current.inspectorOpen).toBe(false);
    expect(result.current.workspaceGridStyle).toEqual({
      "--sidebar-width": `${DEFAULT_SIDEBAR_WIDTH}px`,
      "--inspector-width": "0px",
    });
  });

  it("keeps the file split width for restore and lets the keyboard pull the edge back", () => {
    const { result } = renderHook(useResizablePanels);
    const grid = document.createElement("section");
    const handle = document.createElement("div");
    const width = window.innerWidth;
    grid.getBoundingClientRect = () => new DOMRect(0, 0, width, 720);
    result.current.workspaceGridRef.current = grid;
    act(() => { result.current.setInspectorView("files"); result.current.setInspectorOpen(true); });
    function step(key: string, x: number) {
      handle.getBoundingClientRect = () => new DOMRect(x, 0, 8, 720);
      act(() => result.current.resizePanelByKey({
        currentTarget: handle, key, preventDefault() {},
      } as React.KeyboardEvent<HTMLDivElement>, "inspector"));
    }
    step("ArrowLeft", width - 400);
    const edge = DEFAULT_SIDEBAR_WIDTH;
    step("ArrowLeft", edge + 16);
    expect(result.current.inspectorMaximized).toBe(true);
    expect(result.current.inspectorMaxWidth).toBe(width - edge);
    expect(result.current.inspectorWidth).toBe(width - edge);
    act(() => result.current.setSidebarOpen(false));
    expect(result.current.inspectorWidth).toBe(width);
    act(() => result.current.setSidebarOpen(true));
    expect(result.current.inspectorWidth).toBe(width - edge);
    act(() => result.current.setInspectorMaximized(false));
    expect(result.current.inspectorWidth).toBe(416);
    act(() => result.current.setInspectorMaximized(true));
    step("ArrowRight", edge);
    expect(result.current.inspectorMaximized).toBe(false);
    expect(result.current.inspectorWidth).toBe(width - edge - 16);
  });
});
