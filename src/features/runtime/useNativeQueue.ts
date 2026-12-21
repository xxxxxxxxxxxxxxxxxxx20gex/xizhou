import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RpcNotSentError, RpcResponseError, type AppServerClient } from "./appServerClient";
import { localCopies, useQueuedTurns, type QueuedTurnInput } from "./useQueuedTurns";
import { userMessagePresentation } from "./userMessagePresentation";
import { buildUserInput, extensionMentions, validatedUserInput } from "./sessionInput";
import { errorMessage } from "../../shared/errors";
import { reportActivity } from "../../plugins/workspaceActivity";

interface Props {
  codexHome?: string;
  ensureConnected: () => Promise<AppServerClient>;
  setError: (message: string) => void;
}

export function useNativeQueue({ ensureConnected, setError, codexHome }: Props) {
  const { queuedTurns, get, enqueue, setServerId, remove: removeItem, replaceThread, clear: clearStored, clearThread } = useQueuedTurns();
  const [unsupported, setUnsupported] = useState({ edit: false, reorder: false });
  const mutating = useRef(new Set<string>());
  const pendingAdds = useRef(new Map<string, Promise<string>>());
  const pendingDeletes = useRef(new Map<string, Promise<void>>());
  const pendingStarts = useRef(new Set<string>());
  const refreshes = useRef(new Map<string, { dirty: boolean }>());
  const generation = useRef(0);
  const threadGenerations = useRef(new Map<string, number>());
  const threadGeneration = useCallback((threadId: string) => threadGenerations.current.get(threadId) ?? 0, []);
  const invalidateThread = useCallback((threadId: string, retainLocal = false) => {
    mutating.current.delete(threadId);
    threadGenerations.current.set(threadId, threadGeneration(threadId) + 1);
    refreshes.current.delete(threadId);
    if (retainLocal) replaceThread(threadId, localCopies(get(threadId)));
    else clearThread(threadId);
  }, [clearThread, threadGeneration, get, replaceThread]);
  useEffect(() => () => {
    generation.current += 1;
    mutating.current.clear();
    threadGenerations.current.clear();
    pendingAdds.current.clear(); pendingDeletes.current.clear(); pendingStarts.current.clear(); refreshes.current.clear();
  }, []);

  const refresh = useCallback(async (threadId: string) => {
    const expectedThreadGeneration = threadGeneration(threadId);
    const pending = refreshes.current.get(threadId);
    if (pending) { pending.dirty = true; return; }
    const operation = { dirty: false };
    refreshes.current.set(threadId, operation);
    try {
      const client = await ensureConnected();
      do {
        if (refreshes.current.get(threadId) !== operation || expectedThreadGeneration !== threadGeneration(threadId)) return;
        operation.dirty = false;
        const response = await client.listQueuedSubmissions({ threadId });
        if (refreshes.current.get(threadId) !== operation || expectedThreadGeneration !== threadGeneration(threadId)) return;
        if (operation.dirty) continue;
        const existing = get(threadId);
        const byId = new Map(existing.map((item) => [item.id, item]));
        const next: QueuedTurnInput[] = response.data.map((item) => {
          const preserved = byId.get(item.clientUserMessageId);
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
        // A snapshot taken before add/delete acknowledgement cannot discard
        // the user's pending operation or report cancellation as complete.
        const ids = new Set(next.map((item) => item.id));
        next.push(...existing.filter((item) => !ids.has(item.id) && (item.addFailure || pendingAdds.current.has(item.id) || pendingDeletes.current.has(item.id))));
        replaceThread(threadId, next);
      } while (operation.dirty);
    } finally {
      if (refreshes.current.get(threadId) === operation) refreshes.current.delete(threadId);
    }
  }, [ensureConnected, get, replaceThread, threadGeneration]);

  const add = useCallback((threadId: string, input: Omit<QueuedTurnInput, "id">) => {
    const id = `queued-turn-${crypto.randomUUID()}`;
    if (!enqueue(threadId, input, id)) { setError("当前 Session 最多排队 10 条消息"); return false; }
    const epoch = generation.current;
    const threadEpoch = threadGeneration(threadId);
    let attempted = false;
    const promise = ensureConnected().then(async (client) => {
      if (epoch !== generation.current || threadEpoch !== threadGeneration(threadId)) throw new Error("会话已重置");
      const submission = buildUserInput(input.text, input.mentions, input.skills, input.images);
      attempted = true;
      const response = await client.addQueuedSubmission({ threadId, clientUserMessageId: id, input: submission });
      if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) setServerId(threadId, id, response.queuedSubmission.id);
      return response.queuedSubmission.id;
    });
    pendingAdds.current.set(id, promise);
    void promise.catch((error) => {
      if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) {
        if (get(threadId).some(item => item.id === id && item.serverId)) return;
        const rejected = !attempted || error instanceof RpcNotSentError || error instanceof RpcResponseError;
        replaceThread(threadId, get(threadId).map(item => item.id === id
          ? { ...item, addFailure: rejected ? "rejected" : "unknown" } : item));
        setError(`${rejected ? "入队失败，可恢复编辑" : "入队未确认，请先核对会话，避免重复发送"}：${errorMessage(error)}`);
      }
    }).finally(() => {
      if (pendingAdds.current.get(id) === promise) {
        pendingAdds.current.delete(id);
        if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) {
          void refresh(threadId).catch((error) => { if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) setError(errorMessage(error)); });
        }
      }
    });
    return true;
  }, [enqueue, ensureConnected, get, refresh, replaceThread, setError, setServerId, threadGeneration]);

  const remove = useCallback((threadId: string, id: string): Promise<void> => {
    const previous = pendingDeletes.current.get(id);
    if (previous) return previous;
    const queued = get(threadId).find((item) => item.id === id);
    if (!queued) return Promise.reject(new Error("消息已离开待发送队列，请检查会话。"));
    if (queued.addFailure) {
      removeItem(threadId, id);
      return Promise.resolve();
    }
    const epoch = generation.current;
    const threadEpoch = threadGeneration(threadId);
    const promise = (async () => {
      const serverId = queued.serverId ?? await pendingAdds.current.get(id);
      if (epoch !== generation.current) throw new Error("Runtime 已重置，请重新检查队列。");
      if (threadEpoch !== threadGeneration(threadId)) throw new Error("Session 已关闭，请重新检查队列。");
      if (!serverId) throw new Error("消息尚未完成入队，请稍后重试。");
      const client = await ensureConnected();
      if (epoch !== generation.current) throw new Error("Runtime 已重置，请重新检查队列。");
      if (threadEpoch !== threadGeneration(threadId)) throw new Error("Session 已关闭，请重新检查队列。");
      const response = await client.deleteQueuedSubmission({ threadId, queuedSubmissionId: serverId });
      if (epoch !== generation.current) throw new Error("Runtime 已重置，请重新检查队列。");
      if (threadEpoch !== threadGeneration(threadId)) throw new Error("Session 已关闭，请重新检查队列。");
      if (!response.deleted) throw new Error("消息已离开待发送队列，可能已开始执行，无法撤回。");
      removeItem(threadId, id);
      reportActivity("undo");
      const activeRefresh = refreshes.current.get(threadId);
      if (activeRefresh) activeRefresh.dirty = true;
    })();
    pendingDeletes.current.set(id, promise);
    void promise.finally(() => {
      if (pendingDeletes.current.get(id) === promise) {
        pendingDeletes.current.delete(id);
        if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) {
          void refresh(threadId).catch((error) => { if (epoch === generation.current && threadEpoch === threadGeneration(threadId)) setError(errorMessage(error)); });
        }
      }
    }).catch(() => undefined);
    return promise;
  }, [ensureConnected, get, refresh, removeItem, setError, threadGeneration]);

  const modify = useCallback(async (threadId: string, change: QueuedTurnInput | string[]) => {
    if (mutating.current.has(threadId)) throw Error("正在同步队列，请稍后再试。");
    const epoch = generation.current;
    const threadEpoch = threadGeneration(threadId);
    const current = () => epoch === generation.current && threadEpoch === threadGeneration(threadId);
    const key = Array.isArray(change) ? "reorder" : "edit";
    mutating.current.add(threadId);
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
    } catch (error) {
      if (current() && error instanceof RpcResponseError && error.message.startsWith("-32601:")) {
        setUnsupported(value => ({ ...value, [key]: true }));
        throw Error("当前内核不支持此操作，请核对队列。");
      }
      throw error;
    } finally {
      if (current()) {
        mutating.current.delete(threadId);
        await refresh(threadId);
      }
    }
  }, [ensureConnected, get, refresh, threadGeneration]);

  const start = useCallback(async (threadId: string) => {
    const next = get(threadId).find(item => !item.addFailure);
    if (!next || pendingDeletes.current.has(next.id) || pendingStarts.current.has(threadId)) return false;
    pendingStarts.current.add(threadId);
    const epoch = generation.current;
    const threadEpoch = threadGeneration(threadId);
    try {
      const serverId = next.serverId ?? await pendingAdds.current.get(next.id);
      if (!serverId || epoch !== generation.current || threadEpoch !== threadGeneration(threadId)) return false;
      const client = await ensureConnected();
      if (epoch !== generation.current || threadEpoch !== threadGeneration(threadId)) return false;
      await client.startQueuedSubmission({ threadId, queuedSubmissionId: serverId });
      if (epoch !== generation.current || threadEpoch !== threadGeneration(threadId)) return false;
      await refresh(threadId);
      return true;
    } catch (error) {
      if (epoch === generation.current) setError(`无法恢复队列消息：${errorMessage(error)}`);
      return false;
    } finally {
      if (epoch === generation.current) pendingStarts.current.delete(threadId);
    }
  }, [ensureConnected, get, refresh, setError, threadGeneration]);

  const clear = useCallback((retainLocal = false) => {
    generation.current += 1;
    mutating.current.clear();
    threadGenerations.current.clear();
    pendingAdds.current.clear(); pendingDeletes.current.clear(); pendingStarts.current.clear(); refreshes.current.clear();
    setUnsupported({ edit: false, reorder: false });
    clearStored(retainLocal);
  }, [clearStored]);
  const lastHome = useRef(codexHome);
  useLayoutEffect(() => {
    if (!codexHome) return;
    if (lastHome.current && lastHome.current !== codexHome) clear();
    lastHome.current = codexHome;
  }, [codexHome, clear]);
  return { queuedTurns, get, modify, unsupported, clearThread: invalidateThread, clear, add, remove, start, refresh };
}
