import { invoke } from "@tauri-apps/api/core";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadTurnsListParams } from "../../generated/app-server/v2/ThreadTurnsListParams";
import type { ThreadTurnsListResponse } from "../../generated/app-server/v2/ThreadTurnsListResponse";
import type { AppServerClient } from "./appServerClient";
import { errorMessage } from "../../shared/errors";
import { threadPermissions, type PermissionDisplayMode } from "../approvals/permissionModes";
import type { ContextUsage } from "../threads/contextUsage";

type ListTurns = (params: ThreadTurnsListParams) => Promise<ThreadTurnsListResponse>;

export interface SavedThreadSummary {
  permission: PermissionDisplayMode | null;
  tokenUsage: ContextUsage | null;
}

// thread/read doesn't include permissions or usage. Never resume just to paint the toolbar.
export async function readSavedThreadSummary(threadId: string, log: (message: string) => void, projectFolders?: string[]) {
  try {
    return await invoke<SavedThreadSummary | null>("read_saved_thread_summary", { threadId, ...(projectFolders && { projectFolders }) });
  } catch {
    log("未能读取已保存的会话权限和上下文用量。");
    return null;
  }
}

export function readSavedThreadForks(threadIds: string[]) {
  return invoke<Record<string, string | null>>("read_saved_thread_forks", { threadIds });
}

// Adapt fresh RPC responses only. Never rewrite saved turns or project references.
export function relocatePastedImages(turns: Array<Pick<Thread["turns"][number], "items">>, origins: string[], home: string) {
  const normalize = (path: string) => path.replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
  const previous = new Set(origins.map(normalize));
  for (const turn of turns) for (const item of turn.items) {
    if (item.type !== "userMessage") continue;
    for (const input of item.content) {
      if (input.type !== "localImage") continue;
      const match = /^(.*)\\attachments\\(pasted-\d+\.(?:png|jpe?g|gif|webp|bmp|avif))$/.exec(normalize(input.path));
      if (match && previous.has(match[1])) input.path = `${home}\\attachments\\${match[2]}`;
    }
  }
}

function historyUnavailable(error: unknown) {
  const message = errorMessage(error);
  return message.includes("paginated threads do not support thread/read(includeTurns=true)")
    || message.includes("includeTurns is unavailable before first user message")
    || message.includes("ephemeral threads do not support includeTurns");
}

export const HISTORY_PAGE_SIZE = 16;

// Legacy sessions accept turn cursors but cannot retrieve individual items.
export function historyItemsView(mode?: Thread["historyMode"]) {
  return mode === "legacy" ? "full" : "summary";
}

export async function resumeWithHistory(client: AppServerClient, threadId: string, mode?: Thread["historyMode"]) {
  const params = { threadId, excludeTurns: true };
  const initialTurnsPage = { limit: HISTORY_PAGE_SIZE, sortDirection: "desc", itemsView: historyItemsView(mode) } as const;
  let response;
  try {
    response = await client.resumeThread({ ...params, initialTurnsPage });
  } catch (error) {
    if (!historyUnavailable(error) && !errorMessage(error).includes("list_turns is not supported yet")) throw error;
    // An unpersisted first turn cannot be paged. Keep the live metadata and settings.
    response = await client.resumeThread(params);
    let thread = response.thread;
    try {
      thread = (await client.readThread({ threadId, includeTurns: true })).thread;
    } catch (readError) {
      if (!historyUnavailable(readError)) throw readError;
    }
    return { thread, permissions: threadPermissions(response) };
  }
  const page = response.initialTurnsPage;
  const permissions = threadPermissions(response);
  // The mode can change during background migration or be absent from a search hit.
  if (page && (response.thread.historyMode !== "legacy" || page.data.every(turn => turn.itemsView === "full"))) {
    const thread = { ...response.thread, turns: [...page.data].reverse() };
    return { thread, permissions, history: { older: page.nextCursor } };
  }
  return { ...await client.hydrateThreadHistory(response.thread, undefined), permissions };
}

/**
 * Reads Core's paginated history without adding a second history format in xizhou.
 * The server returns newest-first pages; the UI consumes chronological turns.
 */
export async function hydrateThreadHistory(
  listTurns: ListTurns,
  thread: Thread,
  cursor: string | null | undefined,
  limit = 200,
) {
  const turns: Thread["turns"] = [];
  while (cursor !== null && turns.length < limit) {
    const page = await listTurns({
      threadId: thread.id,
      cursor: cursor ?? null,
      limit: Math.max(1, Math.min(limit - turns.length, 200)),
      sortDirection: "desc",
      itemsView: "full",
    });
    if (page.nextCursor && (!page.data.length || page.nextCursor === cursor)) throw new Error("历史分页未前进，请重新打开会话。");
    turns.push(...page.data);
    cursor = page.nextCursor;
  }
  return { thread: { ...thread, turns: turns.slice(0, limit).reverse() } };
}
