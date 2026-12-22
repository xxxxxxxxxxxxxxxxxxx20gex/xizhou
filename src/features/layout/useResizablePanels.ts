import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import {
  defaultInspectorWidth,
  type InspectorView,
  DEFAULT_SIDEBAR_WIDTH,
  resizedPanelWidth,
  type ResizablePanel,
} from "./panelLayout";

type WorkspaceGridStyle = CSSProperties & {
  "--sidebar-width": string;
  "--inspector-width": string;
  "--inspector-max-width"?: string;
};

export function useResizablePanels() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [inspectorView, setInspectorView] = useState<InspectorView>("home");
  const [widths, setWidths] = useState<Partial<Record<InspectorView, number>>>({});
  const inspectorWidth = widths[inspectorView] ?? defaultInspectorWidth(inspectorView);
  function commitInspectorWidth() {
    const width = inspectorWidthRef.current;
    setWidths(previous => ({ ...previous, [inspectorView]: width }));
  }
  const [resizingPanel, setResizingPanel] = useState<ResizablePanel | null>(null);
  const sidebarWidthRef = useRef(DEFAULT_SIDEBAR_WIDTH);
  const inspectorWidthRef = useRef(inspectorWidth);
  const workspaceGridRef = useRef<HTMLElement>(null);
  const resizingPanelRef = useRef<ResizablePanel | null>(null);
  const pendingResizeRef = useRef<{ panel: ResizablePanel; clientX: number } | null>(null);
  const resizeBoundsRef = useRef<DOMRect | null>(null);
  const grabOffset = useRef(0);
  const resizeFrameRef = useRef<number | null>(null);

  function applyResize(panel: ResizablePanel, clientX: number) {
    const bounds = resizeBoundsRef.current ?? workspaceGridRef.current?.getBoundingClientRect();
    if (!bounds) return;
    if (panel === "sidebar") {
      const width = resizedPanelWidth(panel, clientX, bounds, inspectorOpen ? inspectorWidth : 0, sidebarWidth);
      sidebarWidthRef.current = width;
      workspaceGridRef.current?.style.setProperty("--sidebar-width", `${width}px`);
      return;
    }

    const width = resizedPanelWidth(panel, clientX, bounds, sidebarOpen ? sidebarWidth : 0);
    inspectorWidthRef.current = width;
    workspaceGridRef.current?.style.setProperty("--inspector-width", `${width}px`);
  }

  function flushResize() {
    const pending = pendingResizeRef.current;
    pendingResizeRef.current = null;
    if (resizeFrameRef.current !== null) {
      window.cancelAnimationFrame(resizeFrameRef.current);
      resizeFrameRef.current = null;
    }
    if (pending) applyResize(pending.panel, pending.clientX);
  }

  function dividerPosition(element: HTMLDivElement, panel: ResizablePanel) {
    const bounds = element.getBoundingClientRect();
    return panel === "sidebar" ? bounds.left + bounds.width / 2 : bounds.left;
  }

  function resizePanelByKey(event: KeyboardEvent<HTMLDivElement>, panel: ResizablePanel) {
    if (resizingPanelRef.current || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    applyResize(panel, dividerPosition(event.currentTarget, panel) + (event.key === "ArrowLeft" ? -16 : 16));
    if (panel === "sidebar") setSidebarWidth(sidebarWidthRef.current);
    else commitInspectorWidth();
  }

  function beginPanelResize(event: PointerEvent<HTMLDivElement>, panel: ResizablePanel) {
    if (event.button !== 0) return;
    event.preventDefault();
    resizingPanelRef.current = panel;
    grabOffset.current = event.clientX - dividerPosition(event.currentTarget, panel);
    resizeBoundsRef.current = workspaceGridRef.current?.getBoundingClientRect() ?? null;
    setResizingPanel(panel);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resizePanel(event: PointerEvent<HTMLDivElement>, panel: ResizablePanel) {
    if (resizingPanelRef.current !== panel) return;
    pendingResizeRef.current = { panel, clientX: event.clientX - grabOffset.current };
    if (resizeFrameRef.current === null) {
      resizeFrameRef.current = window.requestAnimationFrame(() => {
        resizeFrameRef.current = null;
        const pending = pendingResizeRef.current;
        pendingResizeRef.current = null;
        if (pending) applyResize(pending.panel, pending.clientX);
      });
    }
  }

  function finishPanelResize(event: PointerEvent<HTMLDivElement>) {
    flushResize();
    setSidebarWidth(sidebarWidthRef.current);
    if (resizingPanelRef.current === "inspector") commitInspectorWidth();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    resizingPanelRef.current = null;
    resizeBoundsRef.current = null;
    setResizingPanel(null);
  }

  useEffect(() => () => {
    pendingResizeRef.current = null;
    if (resizeFrameRef.current !== null) window.cancelAnimationFrame(resizeFrameRef.current);
  }, []);

  useEffect(() => { sidebarWidthRef.current = sidebarWidth; }, [sidebarWidth]);
  useEffect(() => { inspectorWidthRef.current = inspectorWidth; }, [inspectorWidth]);

  const workspaceGridStyle = {
    "--sidebar-width": sidebarOpen ? `${sidebarWidth}px` : "0px",
    "--inspector-width": inspectorOpen ? `${inspectorWidth}px` : "0px",
  } as WorkspaceGridStyle;

  return {
    workspaceGridRef,
    workspaceGridStyle,
    sidebarOpen,
    setSidebarOpen,
    inspectorOpen,
    setInspectorOpen,
    sidebarWidth,
    inspectorWidth,
    inspectorView,
    setInspectorView,
    resizingPanel,
    beginPanelResize,
    resizePanelByKey,
    resizePanel,
    finishPanelResize,
  };
}
