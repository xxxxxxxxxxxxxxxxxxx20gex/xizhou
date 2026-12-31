import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { PersonalPackage } from "../extensions/pluginPackages";
import { refreshSelectedSkills } from "../commands/skillSelection";
import { errorMessage } from "../../shared/errors";
import { parseSlashCommand, type SlashCommandId } from "../commands/slashCommands";
import type { AgentSession } from "../runtime/useAgentSession";
import { ThreadRevertHistoryError } from "../runtime/useThreadRevert";
import { userMessagePresentation } from "../runtime/userMessagePresentation";
import { extensionMentions, validatedUserInput } from "../runtime/sessionInput";
import { collaborationModeForIntent, toggleComposerIntent, type SelectableComposerIntent } from "./composerIntent";
import type { useComposerDraft } from "./useComposerDraft";

interface Props {
  session: AgentSession;
  composer: ReturnType<typeof useComposerDraft>;
  setUiError: (message: string) => void;
  setSlashMenuDismissed: (dismissed: boolean) => void;
  onOpenSketch?: () => void;
}

export function useComposerSubmission({ session, composer, setUiError, setSlashMenuDismissed, onOpenSketch }: Props) {
  const { draft, setDraft, mentions, setMentions, images, setImages, skills, setSkills, clearSubmitted, appendDraft } = composer;
  const [editingMessage, setEditingMessage] = useState<{ threadId: string; turnId: string } | null>(null);
  const [commandNotice, setCommandNotice] = useState("");
  const [commandPanel, setCommandPanel] = useState<"attachments" | "skills" | "mcp" | "review" | { plugins: string | PersonalPackage } | null>(null);
  const { composerIntent, setComposerIntent } = composer;
  const pendingEdit = useRef<typeof editingMessage>(null);
  const submittingDraft = useRef<typeof composer.revision | null>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const collaborationMode = collaborationModeForIntent(composerIntent);

  const pendingPlan = useRef<{ changed: boolean } | null>(null);
  const threadId = session.thread?.id ?? null;
  useEffect(() => setEditingMessage(null), [threadId]);
  useLayoutEffect(() => () => {
    pendingPlan.current = null;
    pendingEdit.current = null;
  }, [threadId, session.codexHome]);
  useLayoutEffect(() => {
    if (pendingPlan.current) pendingPlan.current.changed = true;
  }, [draft, mentions, images, skills, composerIntent]);

  async function selectComposerIntent(selected: SelectableComposerIntent, toggle = true) {
    if (session.running) throw new Error("当前任务完成后才能切换计划或目标模式");
    const next = toggle ? toggleComposerIntent(composerIntent, selected) : selected;
    if (next === "plan" && composerIntent !== "plan" && session.thread) {
      if (pendingPlan.current) return;
      const check = { changed: false };
      pendingPlan.current = check;
      try {
        const activeGoal = session.threadGoal ?? await session.getThreadGoal();
        if (pendingPlan.current !== check || session.currentThreadId() !== threadId) return;
        if (!toggle && check.changed) throw Error("草稿已修改，请确认后重新发送。");
        if (activeGoal?.status === "active") throw new Error("请先在目标栏暂停当前目标，再切换到计划模式。");
      } catch (error) {
        if (pendingPlan.current === check && session.currentThreadId() === threadId) throw error;
        return;
      } finally {
        if (pendingPlan.current === check) pendingPlan.current = null;
      }
    }
    setComposerIntent(next);
    setCommandNotice("");
    return next;
  }

  async function sendDraft(message: string, mode = collaborationMode) {
    const receipt = session.send(message, mentions, skills, mode, images);
    clearSubmitted();
    let accepted = false;
    try {
      accepted = await receipt;
      return accepted;
    } finally {
      // Restore to the same draft even if thread/start assigned its ID in the meantime.
      if (!accepted) appendDraft({ text: draft, mentions, skills, images });
    }
  }

  async function submitGoal(objective: string) {
    if (mentions.length > 0 || images.length > 0 || skills.length > 0) {
      throw new Error("目标模式目前只支持文字，请移除附件、插件和技能后再提交目标");
    }
    if (session.threadGoal) throw new Error("当前会话已有目标，请在目标栏继续、修改或清除。");
    if (session.running || session.submitting) return;
    setCommandNotice("正在确认目标…");
    try {
      if (!await session.send(objective, [], [], "default", [], objective)) return;
    } finally { setCommandNotice(""); }
    clearSubmitted();
    setComposerIntent("default");
  }

  async function clearActiveGoal() {
    try {
      if (await session.clearThreadGoal() && session.currentThreadId() === threadId) {
        setCommandNotice("目标已清除。");
      }
    } catch (error) {
      if (session.currentThreadId() === threadId) setUiError(errorMessage(error));
    }
  }

  async function runSlashCommand(id: SlashCommandId, args = "", clearDraft = true) {
    setSlashMenuDismissed(true);
    const submitsMessage = args && (id === "plan" || (id === "goal" && args.toLowerCase() !== "clear"));
    if (clearDraft && !submitsMessage) setDraft((current) => args ? "" : current.replace(/(^|\s)\/[^\s/]*$/, "$1"));
    setUiError("");
    setCommandNotice("");
    try {
      if (id === "skills") { setCommandPanel("skills"); return; }
      if (id === "plugins") { setCommandPanel({ plugins: args }); return; }
      if (id === "mcp") { setCommandPanel("mcp"); return; }
      if (id === "绘图") { onOpenSketch?.(); return; }
      if (id === "review") {
        if (session.running) throw new Error("当前任务完成后才能启动代码审查");
        if (!args) { setCommandPanel("review"); return; }
        if (await session.startReview({ type: "custom", instructions: args })) {
          setCommandNotice("已在当前会话启动代码审查。");
        }
        return;
      }
      if (id === "plan") {
        const selected = await selectComposerIntent("plan", !args);
        if (!args || !selected || session.currentThreadId() !== threadId) return;
        if (await sendDraft(args, "plan")) {
          setCommandNotice("计划请求已发送，Codex 将先输出计划而不是直接实施。");
        }
        return;
      }
      if (id === "compact") {
        if (args) throw new Error("用法：/compact");
        if (session.running) throw new Error("当前任务完成后才能压缩这个 Session");
        await session.compactThread();
        setCommandNotice("已开始压缩当前 Session，上下文摘要会通过时间线返回。");
        return;
      }
      if (!args) {
        await selectComposerIntent("goal");
        return;
      }
      if (args.toLocaleLowerCase() === "clear") {
        if (!session.thread) throw new Error("当前没有可清除目标的 Session");
        await session.clearThreadGoal();
        setComposerIntent("default");
        setCommandNotice("目标已清除。");
      } else {
        await selectComposerIntent("goal", false);
        await submitGoal(args);
      }
    } catch (error) {
      setUiError(errorMessage(error));
    }
  }

  async function submit() {
    const message = draft.trim();
    if (!message && mentions.length === 0 && images.length === 0) return;
    if (editingMessage) {
      if (pendingEdit.current) return;
      pendingEdit.current = editingMessage;
      const isCurrent = () => pendingEdit.current === editingMessage && session.currentThreadId() === editingMessage.threadId;
      try {
        const replacement = validatedUserInput(message, mentions, skills, images);
        await session.revertLastMessage(editingMessage.threadId, editingMessage.turnId, replacement);
        if (!isCurrent()) return;
        setEditingMessage(null);
        if (await session.send(message, mentions, skills, collaborationMode, images)) {
          clearSubmitted();
          if (isCurrent()) setCommandNotice("");
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof ThreadRevertHistoryError) setEditingMessage(null);
        setUiError(errorMessage(error));
      } finally {
        if (pendingEdit.current === editingMessage) pendingEdit.current = null;
      }
      return;
    }
    const command = parseSlashCommand(message);
    if (command) {
      await runSlashCommand(command.id, command.args);
      return;
    }
    if (composerIntent === "goal") {
      try {
        await submitGoal(message);
      } catch (error) {
        setUiError(errorMessage(error));
      }
      return;
    }
    if (!session.running) {
      if (await sendDraft(message)) setCommandNotice("");
    } else if (!session.thread) {
      setUiError("会话正在创建，请稍后发送下一条消息。");
    } else if (session.queue(message, mentions, skills, collaborationMode, images)) {
      clearSubmitted();
      setCommandNotice("");
    } else {
      setUiError("当前消息未能加入发送队列");
    }
  }

  async function steerCurrentTurn() {
    const message = draft.trim();
    if ((!message && mentions.length === 0 && images.length === 0) || !session.canSteer) return;
    setCommandNotice("正在发送引导消息…");
    if (await session.steer(message, mentions, skills, images)) {
      clearSubmitted();
      setCommandNotice("引导消息已发送，正在处理…");
    } else {
      setCommandNotice("");
    }
  }

  async function steerQueuedTurn(queued: (typeof session.queuedTurns)[number]) {
    if (!session.canSteer) return;
    await session.removeQueued(queued.id);
    if (!await session.steer(queued.text, queued.mentions, queued.skills, queued.images)) {
      appendDraft(queued);
      throw new Error("引导发送失败，消息已保留在输入框，请重新发送。");
    }
  }

  async function submitWithMode(mode: "queue" | "steer") {
    const { revision } = composer;
    if (submittingDraft.current === revision) return;
    submittingDraft.current = revision;
    try {
      if (!editingMessage && mode === "steer") {
        if (parseSlashCommand(draft.trim())) {
          setUiError("Steer 只支持普通消息，不能直接引导斜杠命令");
          return;
        }
        await steerCurrentTurn();
      } else {
        await submit();
      }
    } finally {
      if (submittingDraft.current === revision) submittingDraft.current = null;
    }
  }

  async function saveQueuedTurn(item: (typeof session.queuedTurns)[number]) {
    const threadId = session.thread?.id;
    if (!threadId) throw Error("会话已关闭，请先核对队列。");
    if (item.skills.length && refreshSelectedSkills(item.skills, await session.listSkills(true)).length !== item.skills.length) {
      throw Error("引用的技能已不可用，请移除后保存。");
    }
    for (const file of [...item.mentions, ...(item.images ?? [])]) {
      if (file.path && !await session.pathExists(file.path)) throw Error("附件不可用，请移除后保存：" + file.name);
    }
    if (session.currentThreadId() !== threadId) throw Error("会话已切换，请重新核对。");
    await session.modifyQueue(threadId, item);
  }

  async function editQueuedTurn(turn: (typeof session.queuedTurns)[number]) {
    if (draft.trim() || mentions.length || images.length || skills.length) throw new Error("请先处理当前草稿，再编辑待发送消息。");
    await session.removeQueued(turn.id);
    appendDraft(turn);
    if (turn.addFailure) return;
    setComposerIntent(turn.collaborationMode === "plan" ? "plan" : "default");
  }

  function editLastMessage(item: Extract<ThreadItem, { type: "userMessage" }>) {
    const turn = session.turns[session.turns.length - 1];
    if (!session.thread || session.openingThreadId || session.running || session.submitting || !turn || turn.status === "inProgress") return;
    if (turn.items.filter((entry) => entry.type === "userMessage").length !== 1 || !turn.items.some((entry) => entry.id === item.id)) {
      setUiError("该回合包含追加指令，暂不支持单独替换其中一条消息。");
      return;
    }
    if (draft || mentions.length || images.length || skills.length) {
      setUiError("请先发送或清空当前草稿，再编辑历史消息。");
      return;
    }
    const message = userMessagePresentation(item);
    setEditingMessage({ threadId: session.thread.id, turnId: turn.id });
    setDraft(message.text);
    setMentions(message.files);
    setImages(message.images);
    setSkills(extensionMentions(item.content));
    composerRef.current?.querySelector<HTMLElement>(".composer-input")?.focus();
  }

  return {
    commandNotice,
    setCommandNotice,
    commandPanel,
    setCommandPanel,
    composerIntent,
    setComposerIntent,
    composerRef,
    runSlashCommand,
    submitWithMode,
    steerQueuedTurn,
    editQueuedTurn, saveQueuedTurn,
    editLastMessage,
    editingMessage,
    clearActiveGoal,
  };
}
