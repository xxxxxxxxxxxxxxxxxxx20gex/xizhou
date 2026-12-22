import { useCallback, useRef, useState } from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { FileMention, ImageAttachment, ExtensionMention } from "./sessionInput";

export const MAX_QUEUED_TURNS_PER_THREAD = 10;

export interface QueuedTurnInput {
  id: string;
  /** app-server queue id; absent while the native add request is pending. */
  serverId?: string;
  addFailure?: "rejected" | "unknown";
  text: string;
  mentions: FileMention[];
  skills: ExtensionMention[];
  images?: ImageAttachment[];
  collaborationMode: ModeKind;
}

function sameItems<T>(a: T[] = [], b: T[] = []) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function sameTurn(a: QueuedTurnInput, b: QueuedTurnInput) {
  return a === b || (a.id === b.id && a.text === b.text && a.serverId === b.serverId &&
    a.addFailure === b.addFailure && a.collaborationMode === b.collaborationMode &&
    sameItems(a.mentions, b.mentions) && sameItems(a.skills, b.skills) && sameItems(a.images, b.images));
}

export function useQueuedTurns() {
  const [queuedTurns, setQueuedTurns] = useState<ReadonlyMap<string, QueuedTurnInput[]>>(() => new Map());
  const queuedTurnsRef = useRef(queuedTurns);

  const replace = useCallback((next: ReadonlyMap<string, QueuedTurnInput[]>) => {
    queuedTurnsRef.current = next;
    setQueuedTurns(next);
  }, []);

  const replaceThread = useCallback((threadId: string, inputs: QueuedTurnInput[]) => {
    const current = queuedTurnsRef.current.get(threadId) ?? [];
    if (current.length === inputs.length && current.every((item, i) => sameTurn(item, inputs[i]))) return;
    const next = new Map(queuedTurnsRef.current);
    if (inputs.length) next.set(threadId, inputs);
    else next.delete(threadId);
    replace(next);
  }, [replace]);

  const enqueue = useCallback((
    threadId: string,
    input: Omit<QueuedTurnInput, "id">,
    id: string,
  ) => {
    const current = queuedTurnsRef.current.get(threadId) ?? [];
    if (current.length >= MAX_QUEUED_TURNS_PER_THREAD) return false;
    replaceThread(threadId, [...current, { ...input, id }]);
    return true;
  }, [replaceThread]);

  const setServerId = useCallback((threadId: string, id: string, serverId: string) => {
    const current = queuedTurnsRef.current.get(threadId);
    if (current) replaceThread(threadId, current.map(item => item.id === id ? { ...item, serverId } : item));
  }, [replaceThread]);

  const remove = useCallback((threadId: string, id: string) => {
    const current = queuedTurnsRef.current.get(threadId);
    if (current) replaceThread(threadId, current.filter(item => item.id !== id));
  }, [replaceThread]);

  const clear = useCallback((retainLocal = false) => {
    if (!queuedTurnsRef.current.size) return;
    const next = new Map<string, QueuedTurnInput[]>();
    if (retainLocal) {
      for (const [threadId, items] of queuedTurnsRef.current) {
        const copies = localCopies(items);
        if (copies.length) next.set(threadId, copies);
      }
    }
    replace(next);
  }, [replace]);

  const get = useCallback(
    (threadId: string) => queuedTurnsRef.current.get(threadId) ?? [],
    [],
  );

  return { queuedTurns, enqueue, setServerId, replaceThread, remove, clear, get };
}

export function localCopies(items: QueuedTurnInput[]): QueuedTurnInput[] {
  return items.filter(item => !item.serverId).map(item => ({ ...item, addFailure: item.addFailure ?? "unknown" }));
}
