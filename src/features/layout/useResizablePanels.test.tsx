// @vitest-environment happy-dom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_SIDEBAR_WIDTH } from "./panelLayout";
import { useResizablePanels } from "./useResizablePanels";

describe("useResizablePanels", () => {
  it("keeps user sizing separate for chat, files and the home view", () => {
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
    act(() => result.current.setInspectorView("home"));
    expect(result.current.inspectorWidth).toBe(288);
    act(() => result.current.setInspectorView("chat"));
    expect(result.current.inspectorWidth).toBe(496);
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
});
