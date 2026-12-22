import type { Thread } from "../../generated/app-server/v2/Thread";

export const PINNED_THREAD_SECTION_ID = "01984de2-8f74-7c91-a3b2-5c5e937cf318";

export function isThreadPinned(thread: Thread) {
  return thread.section?.id === PINNED_THREAD_SECTION_ID;
}
