import { useLayoutEffect, useRef, useState } from "react";
import type { useAppController } from "./useAppController";
import type { InspectorView } from "../layout/panelLayout";
import { errorMessage } from "../../shared/errors";

type Controls = Pick<ReturnType<typeof useAppController>,
  "inspectorOpen" | "inspectorView" | "setInspectorOpen" | "setInspectorView" | "setInspectorMaximized"
  | "session" | "clearActiveGoal" | "setUiError">;

export function useGoalInspector({
  inspectorOpen, inspectorView, setInspectorOpen, setInspectorView, setInspectorMaximized,
  session, clearActiveGoal, setUiError,
}: Controls) {
  const goal = session.threadGoal;
  const key = JSON.stringify([session.codexHome, goal?.threadId, goal?.createdAt]);
  const [pending, setPending] = useState(() => new Set<string>());
  const [previous, setPrevious] = useState<{ view: InspectorView; open: boolean }>({ view: "home", open: false });
  const editRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const restoreFocus = useRef(false);
  const editing = inspectorView === "goal";
  const visible = editing && inspectorOpen;

  function open() {
    if (visible) {
      editorRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!editing) setPrevious({ view: inspectorView, open: inspectorOpen });
    setInspectorView("goal");
    setInspectorOpen(true);
    setInspectorMaximized(false);
  }

  function close() {
    restoreFocus.current = true;
    setInspectorMaximized(false);
    setInspectorView(previous.view);
    setInspectorOpen(previous.open);
  }

  function hide() {
    restoreFocus.current = true;
    setInspectorMaximized(false);
    setInspectorOpen(false);
  }

  useLayoutEffect(() => {
    if (editing && !goal) {
      setInspectorView(previous.view);
      if (!previous.open) setInspectorOpen(false);
      setInspectorMaximized(false);
    }
  }, [editing, goal, previous, setInspectorView, setInspectorMaximized, setInspectorOpen]);

  useLayoutEffect(() => {
    if (visible) editorRef.current?.focus({ preventScroll: true });
    else if (restoreFocus.current) editRef.current?.focus({ preventScroll: true });
    restoreFocus.current = false;
  }, [visible]);

  async function run(action: () => Promise<unknown>) {
    setPending(current => new Set(current).add(key));
    try {
      await action();
    } finally {
      setPending(current => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }

  async function toggle() {
    if (!goal) return;
    try {
      await run(() => session.setThreadGoal({
        threadId: goal.threadId, status: goal.status === "active" ? "paused" : "active",
      }));
    } catch (cause) {
      if (session.currentThreadId() === goal.threadId) setUiError(errorMessage(cause));
    }
  }

  return {
    key, editRef, editorRef, open, close, hide, visible, toggle,
    busy: pending.has(key) || session.openingThreadId !== null,
    keepFiles: editing && previous.view === "files",
    clear: () => run(clearActiveGoal),
    save: (change: Parameters<typeof session.setThreadGoal>[0]) => run(() => session.setThreadGoal(change)),
  };
}
