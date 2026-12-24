import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from "react";
import { ConversationLinkContext } from "./ConversationLink";
import type { LinkActions } from "./conversationLinks";
import { TimelineNavigation } from "./TimelineNavigation";
import type { McpToolCallProgressNotification } from "../../generated/app-server/v2/McpToolCallProgressNotification";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { ThreadReadState } from "../../generated/app-server/v2/ThreadReadState";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { TurnPlanUpdatedNotification } from "../../generated/app-server/v2/TurnPlanUpdatedNotification";
import type { HistoryWindow } from "../runtime/useHistoryWindow";
import type { ThreadProcessEvent } from "../runtime/sessionState";
import { ConversationTurn } from "./ConversationTurn";
import { useSummaryFrame } from "./useSummaryFrame";
import { confirmedAnswers } from "../runtime/asyncQuestionReply";
import "./ConversationTimeline.css";

interface Props extends LinkActions {
  turns: Turn[];
  historyWindow?: HistoryWindow;
  positions?: Map<string, { id: string; offset: number }>;
  storageScope?: string;
  running: boolean;
  onEditMessage?: (item: Extract<ThreadItem, { type: "userMessage" }>) => void;
  onAnswerQuestions?: (text: string) => Promise<boolean> | boolean;
  retryingMessage?: string | null;
  threadId?: string | null;
  readState?: ThreadReadState;
  windowRestore?: number;
  onMarkRead?: (threadId: string, receipt: ThreadReadState, read: boolean) => Promise<void>;
  forkDisabled?: boolean;
  onFork?: (threadId: string, lastTurnId: string) => void;
  plansByTurnId?: Record<string, TurnPlanUpdatedNotification>;
  activeItemTurnIds?: Record<string, string>;
  mcpProgressByItemId?: Record<string, McpToolCallProgressNotification>;
  processEventsByTurnId?: Record<string, ThreadProcessEvent[]>;
  readFile?: (path: string) => Promise<string>;
  pathExists?: (path: string) => Promise<boolean>;
  onOpenInExplorer?: (path: string) => void | Promise<void>;
}

const AT_BOTTOM_THRESHOLD = 8;
const MANUAL_SCROLL_SETTLE_MS = 320;
const EMPTY_PLANS: Record<string, TurnPlanUpdatedNotification> = {};
const EMPTY_ACTIVE_ITEMS: Record<string, string> = {};
const EMPTY_MCP_PROGRESS: Record<string, McpToolCallProgressNotification> = {};
const EMPTY_PROCESS_EVENTS: Record<string, ThreadProcessEvent[]> = {};

// Timeline actions often close over the current draft or project. Keep the
// latest committed handler without invalidating every historical turn.
function useTimelineAction<A extends unknown[], R>(action: ((...args: A) => R) | undefined, unavailable: R) {
  const current = useRef(action);
  useLayoutEffect(() => { current.current = action; }, [action]);
  const invoke = useCallback((...args: A) => current.current ? current.current(...args) : unavailable, [unavailable]);
  return action ? invoke : undefined;
}

// Share only overlapping reads within this timeline. A later request must
// see file changes, and a completed preview must not stay in a path cache.
function sharePending<T>(read?: (path: string) => Promise<T>) {
  if (!read) return undefined;
  const pending = new Map<string, Promise<T>>();
  return (path: string) => {
    const existing = pending.get(path);
    if (existing) return existing;
    const request = read(path).finally(() => pending.delete(path));
    pending.set(path, request);
    return request;
  };
}

function isAtBottom(scroller: HTMLElement): boolean {
  return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= AT_BOTTOM_THRESHOLD;
}

export function ConversationTimeline({ onOpenThread, onOpenError, ...props }: Props) {
  const edit = useTimelineAction(props.onEditMessage, undefined);
  const answer = useTimelineAction(props.onAnswerQuestions, false);
  const fork = useTimelineAction(props.onFork, undefined);
  const open = useTimelineAction(props.onOpenPath, undefined);
  const reveal = useTimelineAction(props.onOpenInExplorer, undefined);
  const openError = useTimelineAction(onOpenError, undefined);
  const openThread = useTimelineAction(onOpenThread, undefined);
  const links = useMemo(() => ({ onOpenPath: open, onOpenThread: openThread, onOpenError: openError }), [open, openThread, openError]);
  return <ConversationLinkContext.Provider value={links}>
    <Timeline {...props} onEditMessage={edit} onAnswerQuestions={answer} onFork={fork}
      onOpenPath={open} onOpenInExplorer={reveal} />
  </ConversationLinkContext.Provider>;
}

const Timeline = memo(function Timeline({
  turns,
  positions, storageScope, historyWindow,
  running,
  onEditMessage: edit,
  onAnswerQuestions: answer,
  retryingMessage = null,
  threadId = null,
  readState,
  windowRestore,
  onMarkRead,
  forkDisabled = false,
  onFork,
  plansByTurnId = EMPTY_PLANS,
  activeItemTurnIds = EMPTY_ACTIVE_ITEMS,
  mcpProgressByItemId = EMPTY_MCP_PROGRESS,
  processEventsByTurnId = EMPTY_PROCESS_EVENTS,
  readFile,
  pathExists,
  onOpenPath: open,
  onOpenInExplorer: reveal,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const followLatestRef = useRef(true);
  const atBottomRef = useRef(true);
  const initializedRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const scrollFrame = useRef<number | null>(null);
  const manualScrollLockRef = useRef(false);
  const manualScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchorRef = useRef<{ id: string; offset: number } | null>(null);
  const savePage = useRef(historyWindow?.savePage);
  useLayoutEffect(() => { savePage.current = historyWindow?.savePage; }, [historyWindow?.savePage]);
  const positionKey = JSON.stringify([storageScope, threadId]);
  useLayoutEffect(() => () => {
    if (!positions || !threadId) return;
    positions.delete(positionKey);
    if (!followLatestRef.current && anchorRef.current) {
      positions.set(positionKey, anchorRef.current);
      savePage.current?.(anchorRef.current.id);
    }
    if (positions.size > 64) positions.delete(positions.keys().next().value!);
  }, [positions, positionKey, threadId]);
  const previousThreadIdRef = useRef(threadId);
  const summaryFrame = useSummaryFrame(historyWindow?.reveal);
  const [atBottom, setAtBottom] = useState(true);
  const attemptedReceipt = useRef<string | null>(null);
  const latest = turns[turns.length - 1];
  const jump = historyWindow?.jump;
  const fork = useCallback((turnId: string) => { if (threadId) onFork?.(threadId, turnId); }, [onFork, threadId]);
  const readAttachment = useMemo(() => sharePending(readFile), [readFile]);
  const checkAttachment = useMemo(() => sharePending(pathExists), [pathExists]);
  useEffect(() => {
    // The first unread turn can precede the last reply. A missing turn may
    // still be in flight, and a manual threadStart mark requires an explicit open.
    if (!atBottom || running || !threadId || !onMarkRead || readState?.firstUnread?.type !== "turn"
      || latest?.status === "inProgress") return;
    const first = readState.firstUnread.turnId;
    if (latest?.id !== first && !turns.some(turn => turn.id === first)) return;
    const acknowledge = () => {
      if (!atBottomRef.current || document.visibilityState !== "visible" || !document.hasFocus() || !scrollerRef.current
        || !isAtBottom(scrollerRef.current) || attemptedReceipt.current === readState.revision) return;
      attemptedReceipt.current = readState.revision;
      void onMarkRead(threadId, readState, true);
    };
    acknowledge();
    // WebView2 can retain DOM focus while hidden. Native restore precedes set_focus.
    const frame = windowRestore && attemptedReceipt.current !== readState.revision ? requestAnimationFrame(acknowledge) : null;
    window.addEventListener("focus", acknowledge);
    document.addEventListener("visibilitychange", acknowledge);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("focus", acknowledge);
      document.removeEventListener("visibilitychange", acknowledge);
    };
  }, [atBottom, jump, latest, onMarkRead, readState, running, threadId, turns, windowRestore]);
  const [hasNewActivity, setHasNewActivity] = useState(false);
  const [visibleStartIndex, setVisibleStartIndex] = useState(Math.max(0, turns.length - 1));
  const previousActivityRef = useRef({ running, turns, processEventsByTurnId });
  const messages = useMemo(() => turns.map(turn => turn.items.find(item => item.type === "userMessage")), [turns]);
  const latestTurns = historyWindow?.latestTurns;
  const questionReplies = useMemo(() => {
    if (!turns.some(turn => turn.items.some(item => item.type === "agentMessage" && item.questions?.length))) return;
    return confirmedAnswers(latestTurns && latestTurns !== turns ? [...turns, ...latestTurns] : turns);
  }, [latestTurns, turns]);

  const setProgrammaticScroll = useCallback((callback: () => void) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    programmaticScrollRef.current = true;
    callback();
    if (scrollFrame.current !== null) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      programmaticScrollRef.current = false;
    });
  }, []);

  const updateVisibleStart = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const children = scroller.children;
    const threshold = scroller.scrollTop + 24;
    let low = 0, high = children.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((children[mid] as HTMLElement).offsetTop <= threshold) low = mid + 1;
      else high = mid;
    }
    const nextIndex = Math.max(0, low - 1);
    setVisibleStartIndex(nextIndex);
    let index = nextIndex;
    const top = scroller.scrollTop + 1;
    while (index > 0 && (children[index] as HTMLElement).offsetTop > top) index--;
    const candidate = children[index] as HTMLElement | undefined;
    const anchor = candidate && candidate.offsetTop + candidate.offsetHeight > top
      ? candidate : children[index + 1] as HTMLElement | undefined;
    if (anchor) anchorRef.current = {
      id: anchor.dataset.turnId ?? "",
      offset: anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
    };
  }, []);

  const updateBottomState = useCallback((nextAtBottom: boolean) => {
    atBottomRef.current = nextAtBottom;
    setAtBottom((current) => current === nextAtBottom ? current : nextAtBottom);
  }, []);

  const markManualScroll = useCallback(() => {
    manualScrollLockRef.current = true;
    followLatestRef.current = false;
    if (manualScrollTimerRef.current !== null) clearTimeout(manualScrollTimerRef.current);
    manualScrollTimerRef.current = setTimeout(() => {
      manualScrollTimerRef.current = null;
      manualScrollLockRef.current = false;
      const scroller = scrollerRef.current;
      if (scroller && isAtBottom(scroller)) {
        atBottomRef.current = true;
        followLatestRef.current = true;
        setAtBottom(true);
        setHasNewActivity(false);
      }
    }, MANUAL_SCROLL_SETTLE_MS);
  }, []);

  const handleScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const scroller = event.currentTarget;
    const userInitiated = !programmaticScrollRef.current;
    if (userInitiated) markManualScroll();
    const nextAtBottom = isAtBottom(scroller);
    updateBottomState(nextAtBottom);
    updateVisibleStart();
    if (userInitiated && nextAtBottom) setHasNewActivity(false);
    if (userInitiated && scroller.scrollTop <= 2 && historyWindow?.older && !historyWindow.error) void historyWindow.load("older");
  }, [historyWindow, markManualScroll, updateBottomState, updateVisibleStart]);

  const scrollToTop = useCallback((top: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    setProgrammaticScroll(() => {
      if (typeof scroller.scrollTo === "function") scroller.scrollTo({ top, behavior: "auto" });
      if (scroller.scrollTop !== top) scroller.scrollTop = top;
    });
  }, [setProgrammaticScroll]);

  const scrollToTurn = useCallback((index: number) => {
    const scroller = scrollerRef.current;
    const target = scroller?.querySelector<HTMLElement>(`[data-turn-index="${index}"]`);
    if (!target) return;
    followLatestRef.current = false;
    updateBottomState(false);
    scrollToTop(target.offsetTop);
    setVisibleStartIndex(index);
  }, [scrollToTop, updateBottomState]);

  const returnToLatest = historyWindow?.newer || historyWindow?.restoring || historyWindow?.focus ? historyWindow.goLatest : undefined;
  const scrollToLatest = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    followLatestRef.current = true;
    returnToLatest?.();
    setHasNewActivity(false);
    scrollToTop(Math.max(0, scroller.scrollHeight - scroller.clientHeight));
    updateBottomState(true);
  }, [returnToLatest, scrollToTop, updateBottomState]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!jump || !scroller) return;
    followLatestRef.current = true;
    scrollToTop(Math.max(0, scroller.scrollHeight - scroller.clientHeight));
    updateBottomState(true);
    setHasNewActivity(false);
  }, [jump, scrollToTop, updateBottomState]);

  const focus = historyWindow?.focus;
  const focusedTurn = focus && turns.find(turn => turn.id === focus.turnId);
  useLayoutEffect(() => {
    if (!focus || !focusedTurn) return;
    const scroller = scrollerRef.current;
    const message = Array.from(scroller?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [])
      .find(el => el.dataset.messageId === focus.itemId && el.closest<HTMLElement>("[data-turn-id]")?.dataset.turnId === focus.turnId);
    if (!message || !scroller) return;
    const disclosure = message.closest("details");
    if (disclosure) disclosure.open = true;
    followLatestRef.current = false;
    updateBottomState(false);
    scrollToTop(scroller.scrollTop + message.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 64);
    updateVisibleStart();
    message.classList.add("history-match");
    return () => message.classList.remove("history-match");
  }, [focus, focusedTurn, scrollToTop, updateBottomState, updateVisibleStart]);

  useEffect(() => {
    const previous = previousActivityRef.current;
    previousActivityRef.current = { running, turns, processEventsByTurnId };
    if (!atBottom && (
      previous.running !== running
      || previous.turns !== turns
      || previous.processEventsByTurnId !== processEventsByTurnId
    )) setHasNewActivity(true);
  }, [atBottom, processEventsByTurnId, running, turns]);

  useLayoutEffect(() => () => {
    if (manualScrollTimerRef.current !== null) clearTimeout(manualScrollTimerRef.current);
    if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = null;
    programmaticScrollRef.current = false;
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const conversation = scroller?.parentElement?.parentElement;
    if (!scroller || !conversation?.classList.contains("conversation")) return;
    const composer = conversation.querySelector<HTMLElement>(":scope > .composer-wrap");
    if (!composer) return;
    // The main scroller spans the full conversation; reserve space for the
    // overlaid composer without moving its scrollbar or navigation controls.
    const update = () => {
      const height = `${composer.getBoundingClientRect().height}px`;
      if (scroller.style.paddingBottom === height) return;
      const wasAtBottom = isAtBottom(scroller);
      // Keep this local to the scroller. An inherited CSS variable invalidates every turn.
      scroller.style.paddingBottom = height;
      scroller.style.scrollPaddingBottom = height;
      if (wasAtBottom) {
        scrollToTop(Math.max(0, scroller.scrollHeight - scroller.clientHeight));
        updateBottomState(true);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(composer, { box: "border-box" });
    return () => {
      observer.disconnect();
      scroller.style.removeProperty("padding-bottom");
      scroller.style.removeProperty("scroll-padding-bottom");
    };
  }, [scrollToTop, updateBottomState]);

  // Content is streamed into existing turns and can change height many times.
  // Preserve the user's visual anchor while they browse history; only the
  // follow-latest path is allowed to move the viewport.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      // Batched Markdown and validated attachments can grow after the
      // parent's layout effect, including just after the final notification.
      if (followLatestRef.current && atBottomRef.current && !manualScrollLockRef.current) {
        const bottom = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        if (scroller.scrollTop !== bottom) scrollToTop(bottom);
        return;
      }
      const anchor = anchorRef.current;
      if (!anchor || followLatestRef.current || atBottomRef.current) return;
      const target = Array.from(scroller.children).find(el => (el as HTMLElement).dataset.turnId === anchor.id);
      if (!target) return;
      const nextOffset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const delta = nextOffset - anchor.offset;
      if (Math.abs(delta) > 0.5) {
        setProgrammaticScroll(() => { scroller.scrollTop += delta; });
        anchor.offset = nextOffset - delta;
      }
    });
    observer.observe(scroller);
    for (const child of scroller.children) observer.observe(child);
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(records => {
      for (const record of records) {
        for (const child of record.removedNodes) if (child instanceof Element) observer.unobserve(child);
        for (const child of record.addedNodes) if (child instanceof Element) observer.observe(child);
      }
    });
    mutations?.observe(scroller, { childList: true });
    return () => { mutations?.disconnect(); observer.disconnect(); };
  }, [scrollToTop, setProgrammaticScroll]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || turns.length === 0) return;
    if (previousThreadIdRef.current !== threadId) {
      previousThreadIdRef.current = threadId;
      initializedRef.current = false;
      followLatestRef.current = true;
      manualScrollLockRef.current = false;
      if (manualScrollTimerRef.current !== null) {
        clearTimeout(manualScrollTimerRef.current);
        manualScrollTimerRef.current = null;
      }
      setHasNewActivity(false);
      updateBottomState(true);
    }
    if (historyWindow?.restoring) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      if (focus) return;
      const saved = positions?.get(positionKey);
      if (saved) {
        const index = turns.findIndex(turn => turn.id === saved.id);
        const frame = scroller.children[index] as HTMLElement | undefined;
        if (frame) {
          anchorRef.current = saved;
          followLatestRef.current = false;
          scrollToTop(frame.offsetTop - saved.offset);
          updateBottomState(false);
          updateVisibleStart();
          return;
        }
      }
      scrollToTop(Math.max(0, scroller.scrollHeight - scroller.clientHeight));
      updateBottomState(true);
      return;
    }
    const anchor = anchorRef.current;
    if (!followLatestRef.current && anchor) {
      const frame = scroller.children[turns.findIndex(turn => turn.id === anchor.id)] as HTMLElement | undefined;
      if (frame && Math.abs(frame.offsetTop - anchor.offset - scroller.scrollTop) > 1) scrollToTop(frame.offsetTop - anchor.offset);
    }
    if ((running || latest?.status === "completed") && followLatestRef.current && atBottomRef.current && !manualScrollLockRef.current) {
      const bottom = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (scroller.scrollTop !== bottom) scrollToTop(bottom);
      updateBottomState(true);
    }
    updateVisibleStart();
  }, [focus, historyWindow?.restoring, positions, positionKey, activeItemTurnIds, latest?.status, mcpProgressByItemId, plansByTurnId, processEventsByTurnId, running, scrollToTop, threadId, turns, updateBottomState, updateVisibleStart]);

  return (
    <div className="timeline-shell">
      <div
        ref={scrollerRef}
        className="timeline"
        data-testid="timeline-scroller"
        onScroll={handleScroll}
        onPointerDown={() => { programmaticScrollRef.current = false; }}
        tabIndex={0}
      >
        {turns.map((turn, turnIndex) => (
          <div
            className={`conversation-turn-frame ${turnIndex === 0 ? "first" : "separated"} ${turnIndex === turns.length - 1 ? "last" : ""}`}
            ref={turn.itemsView === "summary" ? summaryFrame : undefined}
            data-turn-index={turnIndex}
            data-turn-id={turn.id}
            key={turn.id}
          >
            {turnIndex === 0 && historyWindow?.older && <button type="button" className="history-page-link earlier"
              disabled={historyWindow.busy || historyWindow.restoring} onClick={() => { followLatestRef.current = false; updateVisibleStart(); void historyWindow.load("older"); }}>
              {historyWindow.busy ? "正在读取…" : "加载更早消息"}
            </button>}
            <ConversationTurn
              turn={turn}
              focused={turn === focusedTurn}
              active={running && turn.status === "inProgress"}
              retryingMessage={running && turn.status === "inProgress" ? retryingMessage : null}
              canFork={Boolean(onFork && threadId && !forkDisabled && turn.status !== "inProgress" && !(running && turnIndex === turns.length - 1))}
              onFork={fork}
              onEditMessage={!running && !forkDisabled && turn.status !== "inProgress" && turnIndex === turns.length - 1 ? edit : undefined}
              onAnswerQuestions={historyWindow?.newer || historyWindow?.restoring ? undefined : answer}
              questionReplies={questionReplies && turn.items.some(item => item.type === "agentMessage" && item.questions?.length) ? questionReplies : undefined}
              plan={plansByTurnId[turn.id]}
              activeItemTurnIds={turn.status === "inProgress" ? activeItemTurnIds : EMPTY_ACTIVE_ITEMS}
              mcpProgressByItemId={turn.status === "inProgress" ? mcpProgressByItemId : EMPTY_MCP_PROGRESS}
              processEvents={processEventsByTurnId[turn.id]}
              readFile={readAttachment}
              pathExists={checkAttachment}
              onOpenPath={open}
              onOpenInExplorer={reveal}
            />
            {historyWindow?.issue(turn) && <div className="history-detail-error" role="alert">
              {historyWindow.issue(turn)}
              <button type="button" className="secondary-button" onClick={() => historyWindow.retry(turn)}>重试明细</button>
            </div>}
            {turnIndex === turns.length - 1 && historyWindow?.newer && <button type="button" className="history-page-link"
              disabled={historyWindow.busy || historyWindow.restoring} onClick={() => { followLatestRef.current = false; updateVisibleStart(); void historyWindow.load("newer"); }}>
              加载后续消息
            </button>}
          </div>
        ))}
      </div>
      {historyWindow?.error && <div className="history-page-error" role="alert">{historyWindow.error}</div>}
      <TimelineNavigation messages={messages} visibleIndex={atBottom ? turns.length - 1 : visibleStartIndex}
        showControls={!atBottom || !!returnToLatest} hasNewActivity={hasNewActivity}
        onTurn={scrollToTurn} onLatest={scrollToLatest} />
    </div>
  );
});
