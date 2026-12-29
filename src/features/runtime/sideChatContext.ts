import type { Thread } from "../../generated/app-server/v2/Thread";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ModelDirectory } from "../models/modelDirectory";
import type { ModelSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import type { SideChatEntry } from "./sideChatTabs";
import { HISTORY_PAGE_SIZE, historyItemsView } from "./threadHistoryClient";

export function lastForkableTurn(turns: Turn[]) {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].status === "completed") return turns[i].id;
  }
  return null;
}

// The live tail can contain only interrupted, failed or in-flight turns.
// Follow its older cursor without changing the main timeline or its scroll position.
export async function olderForkPoint(client: AppServerClient, main: Thread, cursor: string, retained: () => boolean) {
  const visited = new Set<string>();
  for (let page = 0; page < 4 && retained(); page++) {
    if (visited.has(cursor)) throw new Error("主对话历史分页未前进，请重新打开主对话。");
    visited.add(cursor);
    const result = await client.listThreadTurns({
      threadId: main.id, cursor, limit: HISTORY_PAGE_SIZE, sortDirection: "desc", itemsView: historyItemsView(main.historyMode),
    });
    const completed = result.data.find(turn => turn.status === "completed");
    if (completed) return completed.id;
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return null;
}

// A blank side chat can choose its own protocol. Forked or submitted history
// stays on its protocol even if the parent draft later chooses another model.
export function sideSelection(entry: SideChatEntry | undefined, settings: ModelSettings, directory?: ModelDirectory) {
  const history = entry?.historyModel;
  const protocol = history && (history.route?.protocol ?? directory?.protocolFor(history.modelId));
  const provider = history && entry?.state.thread?.modelProvider;
  const canFollowMain = protocol === undefined || !!directory?.current(settings, protocol, provider);
  const target = entry?.modelOverride ?? (history && !canFollowMain ? history : settings);
  const model = directory ? directory.current(target, protocol, provider) : target;
  return { model, protocol, canFollowMain };
}

export function needsSideRebind(entry: SideChatEntry, model: ModelSettings) {
  return !entry.historyModel && model.route?.provider && model.route.provider !== entry.state.thread?.modelProvider;
}

// Forked history can retain the parent's developer instructions. Put the boundary
// after the inherited turns so Core can also deduplicate it on later submissions.
export const sideConversationContext = {
  xizhou_side_chat: {
    kind: "application",
    value: "这里是独立侧聊。主对话历史仅供参考，不续做其中的任务或沿用其授权。仅在本侧聊用户要求时修改文件或执行其他变更。",
  },
} as const;
