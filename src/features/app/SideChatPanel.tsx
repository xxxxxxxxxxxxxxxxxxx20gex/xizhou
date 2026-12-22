import { ArrowUp, ChevronLeft, MessageCirclePlus, Plus, RefreshCw, Square, X } from "lucide-react";
import { useRef, type FormEvent, type KeyboardEvent } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import { ComposerResizeHandle } from "../composer/ComposerResizeHandle";
import { ScopedModelPicker } from "../models/ScopedModelPicker";
import { ConversationTimeline } from "../threads/ConversationTimeline";
import { PanelExpandIcon, SidebarIcon } from "../../shared/PanelIcons";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { SideChat } from "../runtime/useSideChat";
import "./SideChatPanel.css";

interface Props {
  chat: SideChat;
  loadModels: () => Promise<Model[]>;
  maximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onBack?: () => void;
  onHide?: () => void;
}

function SideChatHeader({ chat, maximized, onToggleMaximize, onClose, onBack, onHide }: Omit<Props, "loadModels">) {
  const restartDialog = useRef<HTMLDialogElement>(null);
  const firstMessage = chat.turns[0]?.items.find(item => item.type === "userMessage");
  const title = firstMessage?.content.find(input => input.type === "text")?.text.slice(0, 160).trim().split("\n", 1)[0] || "侧边聊天";
  const restartLabel = chat.hasNewContext ? "读取最新主对话并新建侧聊" : "新建侧聊";
  const canRestart = !!chat.thread && !chat.running && !chat.submitting;

  return <>
    <header className="side-chat-header">
      <div className="side-chat-title-group">
        {onBack && <CompactIconButton className="side-chat-back" onClick={onBack} label="返回功能区" icon={<ChevronLeft aria-hidden="true" />} />}
        <div className="side-chat-tab">
          <MessageCirclePlus aria-hidden="true" />
          <strong title={title}>{title}</strong>
          <CompactIconButton onClick={onClose} label="关闭侧边聊天" title="关闭并清空侧聊" icon={<X aria-hidden="true" />} />
        </div>
        {chat.turns.length > 0 && <CompactIconButton
          className={chat.hasNewContext ? "side-chat-refresh" : undefined}
          disabled={!canRestart} label={restartLabel} icon={chat.hasNewContext ? <RefreshCw aria-hidden="true" /> : <Plus aria-hidden="true" />}
          onClick={() => restartDialog.current?.showModal()} />}
      </div>
      <div className="side-chat-actions">
        <CompactIconButton onClick={onToggleMaximize} label={maximized ? "恢复侧边栏宽度" : "最大化侧边栏"}
          icon={<PanelExpandIcon expanded={maximized} />} />
        {onHide && <CompactIconButton onClick={onHide} label="收起侧边聊天" title="收起并保留侧聊" icon={<SidebarIcon />} />}
      </div>
    </header>
    <dialog ref={restartDialog} className="confirmation-dialog" aria-label="新建侧聊" onKeyDown={event => event.stopPropagation()}>
      <h2>新建侧聊？</h2>
      <p>当前侧聊记录将清空，草稿和模型选择会保留。{chat.inheritedContext || chat.hasNewContext ? "将读取主对话最近完成的回复。" : ""}</p>
      <footer>
        <button className="secondary-button" type="button" onClick={() => restartDialog.current?.close()}>取消</button>
        <button className="primary-button" type="button" disabled={!canRestart}
          onClick={() => { restartDialog.current?.close(); void chat.restartChat(); }}>新建</button>
      </footer>
    </dialog>
  </>;
}

export function SideChatPanel(props: Props) {
  const { chat, loadModels } = props;
  const draft = chat.draft;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const preparing = !chat.thread;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!chat.thread || !draft.trim() || chat.running || chat.submitting) return;
    await chat.sendDraft();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <section className="side-chat-panel" aria-label="侧边聊天">
      <SideChatHeader {...props} />
      {chat.error && <div className="side-chat-error" role="alert">{chat.error}</div>}
      <div className="side-chat-body">
        {chat.turns.length > 0 ? (
          <ConversationTimeline
            turns={chat.turns}
            running={chat.running}
            retryingMessage={chat.retryingMessage}
            threadId={chat.thread?.id}
            onAnswerQuestions={chat.answerQuestions}
            forkDisabled
            plansByTurnId={chat.plansByTurnId}
            activeItemTurnIds={chat.activeItemTurnIds}
            mcpProgressByItemId={chat.mcpProgressByItemId}
            processEventsByTurnId={chat.processEventsByTurnId}
          />
        ) : (
          <div className="side-chat-empty">
            <strong>{preparing ? "正在准备侧聊…" : chat.hasNewContext ? "主对话有新回复" : chat.inheritedContext ? "已读取主对话" : "独立侧聊"}</strong>
            {!preparing && (chat.hasNewContext
              ? <button type="button" disabled={chat.submitting} onClick={() => void chat.restartChat()}>读取最新回复</button>
              : <span>{chat.inheritedContext ? "截至最近一次完整回复 · " : ""}只读访问</span>)}
          </div>
        )}
      </div>
      <form className="side-chat-composer" onSubmit={submit}>
        <ComposerResizeHandle inputRef={inputRef} variant="edge" />
        <textarea ref={inputRef} autoFocus aria-label="侧聊消息" value={draft} onChange={(event) => chat.setDraft(event.target.value)} onKeyDown={handleKeyDown}
          placeholder={!chat.thread ? "正在准备侧聊…" : chat.running ? "可先起草，回复后再发送…" : "输入侧聊消息…"}
          disabled={!chat.thread} readOnly={chat.submitting} rows={2} />
        <div className="side-chat-composer-footer">
          <ScopedModelPicker scope="侧聊" settings={chat.modelSettings} loadModels={loadModels}
            disabled={!chat.thread} running={chat.running} followsMain={chat.followsMain} onChange={chat.setModelOverride} />
          {chat.running ? (
            <button type="button" className="stop-button" onClick={() => void chat.interrupt()} title="停止侧边聊天" aria-label="停止侧边聊天"><Square aria-hidden="true" /></button>
          ) : (
            <button type="submit" className="send-button" disabled={!chat.thread || !draft.trim() || chat.submitting} title="Enter 发送 · Shift+Enter 换行" aria-label="发送"><ArrowUp aria-hidden="true" /></button>
          )}
        </div>
      </form>
    </section>
  );
}
