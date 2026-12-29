import type { ExtensionMention, FileMention, ImageAttachment } from "./sessionInput";
import type { ModelSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import { initialAgentSessionState, type AgentSessionState } from "./sessionState";

export interface SideDraft {
  text: string;
  mentions: FileMention[];
  skills: ExtensionMention[];
  images: ImageAttachment[];
  plan: boolean;
}

export const emptySideDraft: SideDraft = { text: "", mentions: [], skills: [], images: [], plan: false };

export interface SideChatEntry {
  id: number;
  parentId: string | null;
  state: AgentSessionState;
  client: AppServerClient | null;
  submitting: boolean;
  running: boolean;
  error: string;
  draft: SideDraft;
  lastPlan?: boolean;
  completedTurnId: string | null;
  historyModel?: ModelSettings;
  modelOverride: ModelSettings | null;
  forkPoint: string | null;
  retryingMessage: string | null;
}

export function sideChatTitle(entry: SideChatEntry) {
  const message = entry.state.turns[0]?.items.find(item => item.type === "userMessage");
  return message?.content.find(input => input.type === "text")?.text.slice(0, 160).trim().split("\n", 1)[0];
}

// A tab exists before Core returns a thread ID and survives a context refresh.
// All parents share one bounded collection, including in-flight creations.
export class SideChatTabs {
  private nextId = 1;
  private selected = new Map<string | null, SideChatEntry>();
  readonly all = new Set<SideChatEntry>();

  active(parentId: string | null) {
    return this.selected.get(parentId);
  }

  clear() {
    this.all.clear();
    this.selected.clear();
  }

  findThread(threadId: string) {
    for (const entry of this.all) {
      if (entry.state.thread?.id === threadId) return entry;
    }
  }

  forParent(parentId: string | null) {
    return [...this.all].filter(entry => entry.parentId === parentId);
  }

  create(parentId: string | null) {
    const entry: SideChatEntry = {
      id: this.nextId++, parentId, state: initialAgentSessionState, client: null,
      submitting: true, running: false, error: "", draft: emptySideDraft,
      completedTurnId: null, modelOverride: null, forkPoint: null, retryingMessage: null,
    };
    this.all.add(entry);
    this.selected.set(parentId, entry);
    return entry;
  }

  get(parentId: string | null, id: number) {
    return this.forParent(parentId).find(item => item.id === id);
  }

  select(parentId: string | null, id: number) {
    const tab = this.get(parentId, id);
    if (tab) this.selected.set(parentId, tab);
  }

  /** Returns whether the selected tab was removed. */
  remove(entry: SideChatEntry, restore?: SideChatEntry) {
    if (!this.all.delete(entry) || this.active(entry.parentId) !== entry) return false;
    const siblings = this.forParent(entry.parentId);
    const next = restore && this.all.has(restore) ? restore
      : siblings.find(item => item.id > entry.id) ?? siblings[siblings.length - 1];
    if (next) this.selected.set(entry.parentId, next);
    else this.selected.delete(entry.parentId);
    return true;
  }

  adoptDraft(parentId: string) {
    const selected = this.active(null);
    if (!selected) return;
    for (const tab of this.forParent(null)) tab.parentId = parentId;
    this.selected.delete(null);
    this.selected.set(parentId, selected);
  }
}
