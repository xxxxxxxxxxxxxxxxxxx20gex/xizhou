import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import { questionReplyId } from "../runtime/asyncQuestionReply";

function canShowBody({ moderation }: Extract<ThreadItem, { type: "agentMessage" }>) {
  return moderation?.display ? moderation.display.mode === "show" : !moderation?.moderated;
}

export function presentedItem(item: ThreadItem): ThreadItem {
  if (item.type !== "agentMessage" || !item.moderation) return item;
  const { display } = item.moderation;
  if (canShowBody(item)) {
    if (display?.mode !== "show" || !display.annotation) return item;
    return { ...item, text: `${item.text}\n\n如需帮助，可以联系信任的人或当地心理援助热线。` };
  }
  const text = display?.mode === "hide"
    ? "这条回复已隐藏。如需帮助，可以联系信任的人或当地心理援助热线。"
    : "这条回复无法显示。";
  return { ...item, text, questions: null, memoryCitation: null };
}

export function presentedTurnItem(raw: ThreadItem, replies?: ReadonlyMap<string, string>): ThreadItem {
  const item = presentedItem(raw);
  if (item.type !== "agentMessage" || !item.questions?.length) return item;

  // Core also emits the same question and its options as plain Markdown.
  const prompt = item.questions.flatMap(q => [q.title, ...(q.options ?? []).map(option => "- " + option)]);
  const body = item.text.trim().replace(/(?:\r?\n)+/g, "\n");
  const duplicate = body === prompt.join("\n") || body === item.questions.map(q => q.title).join("\n");
  const answered = item.questions.every((_, index) => replies?.has(questionReplyId(item.id, index)));
  return { ...item, text: duplicate ? "" : item.text, questions: answered ? null : item.questions };
}
