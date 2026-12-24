import { ArrowUp, ChevronLeft, MessageCirclePlus, Plus, RefreshCw, Square, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import type { ModelDirectory } from "../models/modelDirectory";
import { ComposerResizeHandle } from "../composer/ComposerResizeHandle";
import { ScopedModelPicker } from "../models/ScopedModelPicker";
import { TransientNotice } from "../../shared/TransientNotice";
import type { LinkActions } from "../threads/conversationLinks";
import { ConversationTimeline } from "../threads/ConversationTimeline";
import { PanelExpandIcon, SidebarIcon } from "../../shared/PanelIcons";
import { threadButtonState } from "../../shared/threadButtonState";
import { CompactIconButton } from "../../shared/CompactIconButton";
import type { SideChat } from "../runtime/useSideChat";
import "./SideChatPanel.css";

interface Props extends Pick<LinkActions, "onOpenPath" | "onOpenThread"> {
  chat: SideChat;
  loadModels: ModelDirectory["choices"];
  maximized: boolean;
  onToggleMaximize: () => void;
  onClose: (id: number) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  addingDisabled?: boolean;
  onBack?: () => void;
  onHide?: () => void;
}

function SideChatTabList({ chat, onClose }: Pick<Props, "chat" | "onClose">) {
  const strip = useRef<HTMLDivElement>(null);
  const { tabs, activeTabId } = chat;
  useLayoutEffect(() => {
    const container = strip.current;
    const selected = container?.querySelector<HTMLElement>(".side-chat-tab.active");
    if (!container || !selected) return;
    const reveal = () => {
      const start = selected.offsetLeft;
      const end = start + selected.offsetWidth;
      if (start < container.scrollLeft) container.scrollLeft = start;
      else if (end > container.scrollLeft + container.clientWidth) container.scrollLeft = end - container.clientWidth;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeTabId, tabs.length]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next;
    switch (event.key) {
      case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    chat.selectTab(tabs[next].id);
    strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
  }

  return <div className="side-chat-tabs" role="tablist" aria-label="侧聊标签" ref={strip}
    onWheel={event => {
      const el = event.currentTarget;
      if (!event.deltaX && el.scrollWidth > el.clientWidth) el.scrollLeft += event.deltaY;
    }}>
    {tabs.map((tab, index) => {
      const active = tab.id === activeTabId;
      const message = tab.firstTurn?.items.find(item => item.type === "userMessage");
      const title = message?.content.find(input => input.type === "text")?.text.slice(0, 160).trim().split("\n", 1)[0]
        || (tabs.length === 1 ? "侧边聊天" : `侧聊 ${index + 1}`);
      const status = tab.error ? "出错" : tab.running ? "运行中" : "";
      return <div key={tab.id} className={`side-chat-tab${active ? " active" : ""}`} role="presentation">
        <button type="button" role="tab" id={`side-chat-tab-${tab.id}`} aria-selected={active}
          aria-controls={active ? "side-chat-content" : undefined} tabIndex={active ? 0 : -1}
          onClick={() => chat.selectTab(tab.id)} onKeyDown={event => navigate(event, index)}
          title={status ? `${title} · ${status}` : title}>
          {status ? <span className={tab.error ? "tab-error" : "tab-running"} role="img" aria-label={status} />
            : <MessageCirclePlus aria-hidden="true" />}
          <span className="side-chat-name">{title}</span>
        </button>
        <CompactIconButton onClick={() => onClose(tab.id)} label={active ? "关闭侧边聊天" : `关闭 ${title}`}
          tabIndex={active ? 0 : -1} title={`关闭并清空「${title}」`} icon={<X aria-hidden="true" />} />
      </div>;
    })}
  </div>;
}

function SideChatHeader({
  chat, maximized, onToggleMaximize, onClose, onBack, onHide, addingDisabled, focusInput,
}: Omit<Props, "loadModels" | "inputRef"> & { focusInput: () => void }) {
  const restartDialog = useRef<HTMLDialogElement>(null);
  const restart = threadButtonState(addingDisabled, !chat.thread || chat.running || chat.submitting);

  return <>
    <header className="side-chat-header">
      <div className="side-chat-title-group">
        {onBack && <CompactIconButton className="side-chat-back" onClick={onBack} label="返回功能区" icon={<ChevronLeft aria-hidden="true" />} />}
        <SideChatTabList chat={chat} onClose={onClose} />
        <CompactIconButton className="side-chat-add" label="新建侧聊" icon={<Plus aria-hidden="true" />}
          {...threadButtonState(addingDisabled, !chat.thread)} onClick={() => { focusInput(); void chat.addChat(); }} />
        {chat.turns.length > 0 && chat.hasNewContext && <CompactIconButton
          className="side-chat-refresh" {...restart} label="读取最新主对话" icon={<RefreshCw aria-hidden="true" />}
          onClick={() => restartDialog.current?.showModal()} />}
      </div>
      <div className="side-chat-actions">
        <CompactIconButton onClick={onToggleMaximize} label={maximized ? "恢复侧边栏宽度" : "最大化侧边栏"}
          icon={<PanelExpandIcon expanded={maximized} />} />
        {onHide && <CompactIconButton onClick={onHide} label="收起侧边聊天" title="收起并保留侧聊" icon={<SidebarIcon />} />}
      </div>
    </header>
    <dialog ref={restartDialog} className="confirmation-dialog" aria-label="刷新当前侧聊" onKeyDown={event => event.stopPropagation()}>
      <h2>刷新当前侧聊？</h2>
      <p>读取主对话最近完成的回复，清空当前标签的记录，保留草稿和模型选择。</p>
      <footer>
        <button className="secondary-button" type="button" onClick={() => restartDialog.current?.close()}>取消</button>
        <button className="primary-button" type="button" {...restart}
          onClick={() => { restartDialog.current?.close(); focusInput(); void chat.restartChat(); }}>刷新</button>
      </footer>
    </dialog>
  </>;
}

export function SideChatPanel(props: Props) {
  const { chat, loadModels } = props;
  const draft = chat.draft;
  const [linkError, setLinkError] = useState("");
  const localInput = useRef<HTMLTextAreaElement>(null);
  const inputRef = props.inputRef ?? localInput;
  const preparing = !chat.thread;
  function focusInput() {
    inputRef.current?.focus({ preventScroll: true });
  }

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
      <SideChatHeader {...props} focusInput={focusInput} />
      {chat.error && <div className="side-chat-error" role="alert">{chat.error}</div>}
      <div className="side-chat-body" role="tabpanel" id="side-chat-content" aria-labelledby={`side-chat-tab-${chat.activeTabId}`}>
        {chat.turns.length > 0 ? (
          <ConversationTimeline key={chat.thread?.id}
            turns={chat.turns}
            onOpenPath={props.onOpenPath}
            onOpenThread={props.onOpenThread}
            onOpenError={setLinkError}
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
              ? <button type="button" {...threadButtonState(props.addingDisabled, chat.submitting)} onClick={() => { focusInput(); void chat.restartChat(); }}>读取最新回复</button>
              : <span>{chat.inheritedContext ? "截至最近一次完整回复 · " : ""}只读访问</span>)}
          </div>
        )}
      </div>
      <form className="side-chat-composer" onSubmit={submit}>
        <ComposerResizeHandle inputRef={inputRef} variant="edge" />
        <TransientNotice key={chat.activeTabId} message={linkError} onDismiss={() => setLinkError("")} />
        {chat.modelNotice && <div role="status" className="model-route-notice">{chat.modelNotice}</div>}
        <textarea ref={inputRef} aria-label="侧聊消息" value={draft} onChange={(event) => chat.setDraft(event.target.value)} onKeyDown={handleKeyDown}
          placeholder={!chat.thread ? "正在准备侧聊…" : chat.running ? "可先起草，回复后再发送…" : "输入侧聊消息…"}
          readOnly={preparing || chat.submitting} rows={2} />
        <div className="side-chat-composer-footer">
          <ScopedModelPicker key={chat.thread?.id} scope="侧聊" settings={chat.modelSettings} loadModels={loadModels}
            protocol={chat.protocol} canFollowMain={chat.canFollowMain}
            disabled={!chat.thread || chat.submitting} running={chat.running} followsMain={chat.followsMain} onChange={chat.setModelOverride} />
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
