export type ResizablePanel = "sidebar" | "inspector";
export type InspectorView = "home" | "files" | "chat" | "goal";

export const DEFAULT_SIDEBAR_WIDTH = 248;
const DEFAULT_INSPECTOR_WIDTH = 288;
const FILE_INSPECTOR_WIDTH = 400;
const EDITOR_INSPECTOR_WIDTH = 480;
const THREE_PANEL_BREAKPOINT = 1180;
export const FILE_EDGE_SNAP = 16;

const MIN_CONVERSATION_WIDTH = 440;
export const PANEL_LIMITS: Record<ResizablePanel, { minimum: number; maximum: number }> = {
  sidebar: { minimum: 200, maximum: 420 },
  inspector: { minimum: 240, maximum: 760 },
};

interface WorkspaceBounds {
  left: number;
  right: number;
  width: number;
}

export function defaultInspectorWidth(view: InspectorView) {
  if (view === "chat" || view === "goal") return EDITOR_INSPECTOR_WIDTH;
  return view === "files" ? FILE_INSPECTOR_WIDTH : DEFAULT_INSPECTOR_WIDTH;
}

export function resizedPanelWidth(
  panel: ResizablePanel | "files",
  pointerX: number,
  bounds: WorkspaceBounds,
  oppositePanelWidth: number,
  currentSidebarWidth = 0,
) {
  const desiredWidth = panel === "sidebar" ? pointerX - bounds.left : bounds.right - pointerX;
  if (panel === "files") {
    return pointerX < bounds.left + oppositePanelWidth + FILE_EDGE_SNAP
      ? bounds.width - oppositePanelWidth
      : Math.max(PANEL_LIMITS.inspector.minimum, desiredWidth);
  }
  const limits = PANEL_LIMITS[panel];
  const available = bounds.width - MIN_CONVERSATION_WIDTH;
  // Once the grid has compressed the inspector, let it follow the divider in both directions.
  const compressed = panel === "sidebar" && currentSidebarWidth + oppositePanelWidth > available;
  const opposite = bounds.width < THREE_PANEL_BREAKPOINT ? 0
    : compressed ? PANEL_LIMITS.inspector.minimum : oppositePanelWidth;
  const maximum = Math.min(limits.maximum, available - opposite);
  return Math.max(limits.minimum, Math.min(desiredWidth, maximum));
}
