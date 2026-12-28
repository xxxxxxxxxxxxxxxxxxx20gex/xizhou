import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./ContextMenu.css";
import { moveMenuFocus } from "./menuNavigation";

export interface ContextMenuAction {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  shortcut?: string;
  separatorBefore?: boolean;
  run: () => void | Promise<void>;
}

export function ContextMenu({ x, y, actions, anchor, onClose, onError, label }: {
  x: number;
  y: number;
  actions: ContextMenuAction[];
  label: string;
  anchor: HTMLElement;
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const menu = ref.current!;
    const bounds = menu.getBoundingClientRect();
    setPosition({ left: Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8)) });
  }, [x, y, actions.length]);
  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const outside = (event: PointerEvent) => {
      if (anchor.matches('[aria-haspopup="menu"][aria-expanded="true"]') && anchor.contains(event.target as Node)) return;
      if (!menu.contains(event.target as Node)) onClose();
    };
    const dismiss = () => onClose();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
    };
  }, [x, y, onClose, anchor]);

  async function select(action: ContextMenuAction) {
    anchor.focus({ preventScroll: true });
    onClose();
    try { await action.run(); } catch (error) { onError(error); }
  }

  return createPortal(<div ref={ref} className="explorer-context-menu" role="menu" aria-label={label} style={position} onContextMenu={(event) => event.preventDefault()} onKeyDown={(event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      anchor.focus();
      onClose();
      return;
    }
    if (moveMenuFocus(event, ref.current!) || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const action = actions.find(item => item.shortcut === event.key.toUpperCase() && !item.disabled);
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) void select(action);
    }
  }}>
    {actions.map(action => <Fragment key={action.label}>
      {action.separatorBefore && <div role="separator" />}
      <button type="button" role="menuitem" disabled={action.disabled} aria-keyshortcuts={action.shortcut}
        onClick={() => void select(action)}>
        {action.icon}<span>{action.label}</span>
        {action.shortcut && <kbd aria-hidden="true">{action.shortcut}</kbd>}
      </button>
    </Fragment>)}
  </div>, document.body);
}
