import type { Thread } from "../../generated/app-server/v2/Thread";

export const SIDE_CHAT_SOURCE = "xizhou-side-chat";
export const PLUGIN_SOURCE = "xizhou-plugin";

export function isMainConversation(thread: Thread) {
  return !thread.ephemeral && !thread.attachedToThreadId
    && thread.threadSource !== SIDE_CHAT_SOURCE && thread.threadSource !== PLUGIN_SOURCE
    && !(typeof thread.source === "object" && "subAgent" in thread.source);
}
