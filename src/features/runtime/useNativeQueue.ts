import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RpcNotSentError, RpcResponseError, type AppServerClient } from "./appServerClient";
import type { ThreadQueueListResponse } from "../../generated/app-server/v2/ThreadQueueListResponse";
import { MAX_QUEUED_TURNS_PER_THREAD, localCopies, useQueuedTurns, type QueuedTurnInput } from "./useQueuedTurns";
import { userMessagePresentation } from "./userMessagePresentation";
import { buildUserInput, extensionMentions, validatedUserInput } from "./sessionInput";
import { errorMessage } from "../../shared/errors";
import { reportActivity } from "../../plugins/workspaceActivity";

interface Props {
  codexHome?: string;
  ensureConnected: () => Promise<AppServerClient>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  reportError: (threadId: string, message: string) => void;
}

interface QueueActivity {
  adds: Map<string, Promise<string>>;
  deletes: Map<string, Promise<void>>;
  refreshing?: Promise<void>;
  dirty: boolean;
  mutating: boolean;
  starting: boolean;
}

async function readQueue(client: AppServerClient, threadId: string, current: () => boolean) {
  const data: ThreadQueueListResponse["data"] = [];
  const cursors = new Set<string>();
  let page = await client.listQueuedSubmissions({ threadId });
  while (current()) {
    data.push(...page.data);
    const cursor = page.nextCursor;
    if (cursor === null) return data;
    // Bound even empty pages. A single local queue can fit in ten one-item pages.
    if (cursors.has(cursor) || cursors.size >= MAX_QUEUED_TURNS_PER_THREAD - 1) {
      throw new Error("队列分页异常，请重新打开会话核对。");
    }
    cursors.add(cursor);
    page = await client.listQueuedSubmissions({ threadId, cursor });
  }
}

function reconcileQueue(data: ThreadQueueListResponse["data"], existing: QueuedTurnInput[], pending: QueueActivity) {
  const byId = new Map(existing.map(item => [item.id, item]));
  const next = data.map((item): QueuedTurnInput => {
    const preserved = byId.get(item.clientUserMessageId);
    byId.delete(item.clientUserMessageId);
    if (preserved && !item.input.length) return { ...preserved, addFailure: undefined, serverId: item.id };
    const { text, files, images } = userMessagePresentation({ type: "userMessage", id: item.id, clientId: item.clientUserMessageId, content: item.input });
    const skills = extensionMentions(item.input);
    return {
      id: item.clientUserMessageId, serverId: item.id, text,
      mentions: files.map(file => preserved?.mentions.find(m => m.path === file.path) ?? file),
      skills: skills.map(skill => preserved?.skills.find(s => s.path === skill.path) ?? skill),
      images: images.map(image => preserved?.images?.find(i => image.path ? i.path === image.path
        : image.fileId ? i.fileId === image.fileId : i.url === image.url) ?? image),
      collaborationMode: preserved?.collaborationMode ?? "default",
    };
  });
  // A snapshot taken before acknowledgement must keep pending items visible.
  for (const item of byId.values()) {
    if (item.addFailure || pending.adds.has(item.id) || pending.deletes.has(item.id)) next.push(item);
  }
  return next;
}

export function useNativeQueue({ ensureConnected, ensureActiveThread, reportError, codexHome }: Props) {
  const { queuedTurns, get, enqueue, setServerId, remove: removeItem, replaceThread, clear: clearStored } = useQueuedTurns();
  const [unsupported, setUnsupported] = useState({ edit: false, reorder: false });
  const active = useRef(new Map<string, QueueActivity>());

  // Entry identity separates a reopened session from requests still settling on its old connection.
  const activity = useCallback((threadId: string) => {
    let entry = active.current.get(threadId);
    if (!entry) {
      entry = { adds: new Map(), deletes: new Map(), dirty: false, mutating: false, starting: false };
      active.current.set(threadId, entry);
    }
    return entry;
  }, []);
  const release = useCallback((threadId: string, entry: QueueActivity) => {
    if (active.current.get(threadId) === entry && !entry.refreshing && !entry.mutating &&
        !entry.starting && !entry.adds.size && !entry.deletes.size) active.current.delete(threadId);
  }, []);
  const invalidateThread = useCallback((threadId: string, retainLocal = false) => {
    active.current.delete(threadId);
    replaceThread(threadId, retainLocal ? localCopies(get(threadId)) : []);
  }, [get, replaceThread]);
  useEffect(() => () => { active.current = new Map(); }, []);

  const refresh = useCallback((threadId: string) => {
    const entry = activity(threadId);
    if (entry.refreshing) {
      entry.dirty = true;
      return entry.refreshing;
    }
    // An edit must wait for the same follow-up read as a concurrent queue notification.
    entry.refreshing = (async () => {
      try {
        const client = await ensureConnected();
        while (active.current.get(threadId) === entry) {
          entry.dirty = false;
          const data = await readQueue(client, threadId, () => active.current.get(threadId) === entry && !entry.dirty);
          if (active.current.get(threadId) !== entry) return;
          if (!data || entry.dirty) continue;
          replaceThread(threadId, reconcileQueue(data, get(threadId), entry));
          return;
        }
      } catch (error) {
        if (active.current.get(threadId) === entry) throw error;
      } finally {
        entry.refreshing = undefined;
        release(threadId, entry);
      }
    })();
    return entry.refreshing;
  }, [activity, ensureConnected, get, release, replaceThread]);

  const sync = useCallback((threadId: string) => {
    void refresh(threadId).catch(error => reportError(threadId, `队列状态同步失败：${errorMessage(error)}`));
  }, [refresh, reportError]);

  const afterMutation = useCallback((threadId: string, entry: QueueActivity) => {
    if (active.current.get(threadId) === entry) sync(threadId);
  }, [sync]);

  const add = useCallback((threadId: string, input: Omit<QueuedTurnInput, "id">) => {
    const id = `queued-turn-${crypto.randomUUID()}`;
    if (!enqueue(threadId, input, id)) { reportError(threadId, `当前 Session 最多排队 ${MAX_QUEUED_TURNS_PER_THREAD} 条消息`); return false; }
    const entry = activity(threadId);
    let attempted = false;
    const promise = ensureConnected().then(async (client) => {
      if (active.current.get(threadId) !== entry) throw new Error("会话已重置");
      const submission = buildUserInput(input.text, input.mentions, input.skills, input.images);
      attempted = true;
      const response = await client.addQueuedSubmission({ threadId, clientUserMessageId: id, input: submission });
      if (active.current.get(threadId) === entry) setServerId(threadId, id, response.queuedSubmission.id);
      return response.queuedSubmission.id;
    });
    entry.adds.set(id, promise);
    void promise.catch((error) => {
      if (active.current.get(threadId) !== entry) return;
      const current = get(threadId);
      if (current.some(item => item.id === id && item.serverId)) return;
      const rejected = !attempted || error instanceof RpcNotSentError || error instanceof RpcResponseError;
      replaceThread(threadId, current.map(item => item.id === id
        ? { ...item, addFailure: rejected ? "rejected" : "unknown" } : item));
      reportError(threadId, `${rejected ? "入队失败，可恢复编辑" : "入队未确认，请先核对会话，避免重复发送"}：${errorMessage(error)}`);
    }).finally(() => {
      entry.adds.delete(id);
      afterMutation(threadId, entry);
    });
    return true;
  }, [activity, afterMutation, enqueue, ensureConnected, get, replaceThread, reportError, setServerId]);

  const remove = useCallback((threadId: string, id: string): Promise<void> => {
    const previous = active.current.get(threadId)?.deletes.get(id);
    if (previous) return previous;
    const queued = get(threadId).find((item) => item.id === id);
    if (!queued) return Promise.reject(new Error("消息已离开待发送队列，请检查会话。"));
    if (queued.addFailure) {
      removeItem(threadId, id);
      return Promise.resolve();
    }
    const runtime = active.current;
    const entry = activity(threadId);
    const checkCurrent = () => {
      if (runtime !== active.current) throw new Error("Runtime 已重置，请重新检查队列。");
      if (runtime.get(threadId) !== entry) throw new Error("Session 已关闭，请重新检查队列。");
    };
    const promise = (async () => {
      const serverId = queued.serverId ?? await entry.adds.get(id);
      checkCurrent();
      if (!serverId) throw new Error("消息尚未完成入队，请稍后重试。");
      const client = await ensureConnected();
      checkCurrent();
      const response = await client.deleteQueuedSubmission({ threadId, queuedSubmissionId: serverId });
      checkCurrent();
      if (!response.deleted) throw new Error("消息已离开待发送队列，可能已开始执行，无法撤回。");
      if (entry.refreshing) entry.dirty = true;
      removeItem(threadId, id);
      reportActivity("undo");
    })().finally(() => {
      entry.deletes.delete(id);
      afterMutation(threadId, entry);
    });
    entry.deletes.set(id, promise);
    return promise;
  }, [activity, afterMutation, ensureConnected, get, removeItem]);

  const modify = useCallback(async (threadId: string, change: QueuedTurnInput | string[]) => {
    const entry = activity(threadId);
    if (entry.mutating) throw Error("正在同步队列，请稍后再试。");
    const current = () => active.current.get(threadId) === entry;
    let applied = false;
    entry.mutating = true;
    try {
      const client = await ensureConnected();
      if (!current()) throw Error("会话已重置，请先核对队列。");
      const rows = get(threadId).filter(item => item.serverId && !item.addFailure);
      if (Array.isArray(change)) {
        const ids = new Set(change);
        if (ids.size !== rows.length || change.length !== ids.size || rows.some(item => !ids.has(item.serverId!))) {
          throw Error("队列已变化，请按当前顺序重试。");
        }
        await client.reorderQueuedSubmissions({ threadId, queuedSubmissionIds: change });
      } else {
        const queuedSubmissionId = change.serverId;
        if (!queuedSubmissionId || !rows.some(item => item.serverId === queuedSubmissionId && item.id === change.id)) {
          throw Error("原消息已离开队列，请核对会话。");
        }
        const input = validatedUserInput(change.text.trim(), change.mentions, change.skills, change.images ?? []);
        await client.updateQueuedSubmission({ threadId, queuedSubmissionId, input });
      }
      applied = true;
      if (current()) await refresh(threadId);
      if (!current()) throw Error("会话已重置，请先核对队列。");
    } catch (error) {
      if (!applied && current()) {
        afterMutation(threadId, entry);
        if (error instanceof RpcResponseError && error.message.startsWith("-32601:")) {
          const key = Array.isArray(change) ? "reorder" : "edit";
          setUnsupported(value => ({ ...value, [key]: true }));
          throw Error("当前内核不支持此操作，请核对队列。");
        }
      }
      throw error;
    } finally {
      entry.mutating = false;
      release(threadId, entry);
    }
  }, [activity, afterMutation, ensureConnected, get, refresh, release]);

  const start = useCallback(async (threadId: string) => {
    const next = get(threadId).find(item => !item.addFailure);
    if (!next) return false;
    const entry = activity(threadId);
    if (entry.deletes.has(next.id) || entry.starting) return false;
    entry.starting = true;
    const current = () => active.current.get(threadId) === entry;
    try {
      const [serverId, { client, threadId: activeId }] = await Promise.all([
        next.serverId ?? entry.adds.get(next.id), ensureActiveThread(),
      ]);
      if (!serverId || !current() || threadId !== activeId) return false;
      await client.startQueuedSubmission({ threadId, queuedSubmissionId: serverId });
      if (!current()) return false;
      await refresh(threadId);
      return current();
    } catch (error) {
      if (current()) reportError(threadId, `无法恢复队列消息：${errorMessage(error)}`);
      return false;
    } finally {
      entry.starting = false;
      release(threadId, entry);
    }
  }, [activity, ensureActiveThread, get, refresh, release, reportError]);

  const clear = useCallback((retainLocal = false) => {
    active.current = new Map();
    setUnsupported({ edit: false, reorder: false });
    clearStored(retainLocal);
  }, [clearStored]);
  const lastHome = useRef(codexHome);
  useLayoutEffect(() => {
    if (!codexHome) return;
    if (lastHome.current && lastHome.current !== codexHome) clear();
    lastHome.current = codexHome;
  }, [codexHome, clear]);
  return { queuedTurns, get, modify, unsupported, clearThread: invalidateThread, clear, add, remove, start, refresh, sync };
}
