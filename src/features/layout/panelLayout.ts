export type ResizablePanel = "sidebar" | "inspector";
export type InspectorView = "home" | "files" | "chat";

export const DEFAULT_SIDEBAR_WIDTH = 248;
const DEFAULT_INSPECTOR_WIDTH = 288;
const FILE_INSPECTOR_WIDTH = 400;
const CHAT_INSPECTOR_WIDTH = 480;
const THREE_PANEL_BREAKPOINT = 1180;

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
  if (view === "chat") return CHAT_INSPECTOR_WIDTH;
  return view === "files" ? FILE_INSPECTOR_WIDTH : DEFAULT_INSPECTOR_WIDTH;
}

export function resizedPanelWidth(
  panel: ResizablePanel,
  pointerX: number,
  bounds: WorkspaceBounds,
  oppositePanelWidth: number,
  currentSidebarWidth = 0,
) {
  const limits = PANEL_LIMITS[panel];
  const desiredWidth = panel === "sidebar" ? pointerX - bounds.left : bounds.right - pointerX;
  const available = bounds.width - MIN_CONVERSATION_WIDTH;
  // Once the grid has compressed the inspector, let it follow the divider in both directions.
  const compressed = panel === "sidebar" && currentSidebarWidth + oppositePanelWidth > available;
  const opposite = bounds.width < THREE_PANEL_BREAKPOINT ? 0
    : compressed ? PANEL_LIMITS.inspector.minimum : oppositePanelWidth;
  const maximum = Math.min(limits.maximum, available - opposite);
  return Math.max(limits.minimum, Math.min(desiredWidth, maximum));
}
