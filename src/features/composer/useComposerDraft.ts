import { useCallback, useState, type SetStateAction } from "react";
import type { FileMention, ImageAttachment, ExtensionMention } from "../runtime/sessionInput";
import type { QueuedTurnInput } from "../runtime/useQueuedTurns";
import type { ComposerIntent } from "./composerIntent";

function emptyDraft() {
  return {
    queuedEdit: null as QueuedTurnInput | null,
    key: Symbol(), revision: { text: "" }, skills: [] as ExtensionMention[],
    mentions: [] as FileMention[], images: [] as ImageAttachment[], intent: "default" as ComposerIntent,
  };
}

type Draft = ReturnType<typeof emptyDraft>;
type Drafts = { home: string; id: string; current: Draft; saved: Map<string, Draft>; adopted?: string };

function isEmpty(draft: Draft) {
  return !draft.queuedEdit && !draft.revision.text && !draft.images.length && !draft.skills.length && !draft.mentions.length && draft.intent === "default";
}

function projectDraft(project: string) {
  return project ? "project:" + project : "";
}

function switchDraft(state: Drafts, home: string, id: string, created?: string): Drafts {
  const saved = new Map(state.saved);
  const current = state.current;
  if (state.home && home !== state.home) return { home, id, current: emptyDraft(), saved: new Map() };
  if (state.id === id) return { ...state, home };
  if ((!state.id || state.id.startsWith("project:")) && created === id && state.adopted !== id) return { ...state, home, id, adopted: id };
  saved.set(state.id, current);
  // Keep recent empty drafts too: file selection or clipboard import may still be pending.
  if (saved.size > 64) {
    for (const [id, d] of saved) {
      if (isEmpty(d)) {
        saved.delete(id);
        break;
      }
    }
  }
  const next = saved.get(id) ?? emptyDraft();
  saved.delete(id);
  return { home, id, current: next, saved, adopted: state.adopted };
}

function apply<T>(next: SetStateAction<T>, value: T) {
  return typeof next === "function" ? (next as (previous: T) => T)(value) : next;
}

export function useComposerDraft(directory: string, threadId: string, created?: string, project = "") {
  const id = threadId || projectDraft(project);
  const [state, setState] = useState<Drafts>(() => ({ home: directory, id, current: emptyDraft(), saved: new Map() }));
  // A temporary disconnect has no home. Only a confirmed directory change discards the old scope.
  const home = directory || state.home;
  if (home !== state.home || id !== state.id) setState(switchDraft(state, home, id, created));
  const { revision, mentions, images, skills, intent, key } = state.current;
  const update = useCallback((change: (draft: Draft) => Draft) => {
    setState(value => {
      if (value.current.key === key) return { ...value, current: change(value.current) };
      // Async acknowledgements belong to the submitting draft, even after adoption or navigation.
      for (const [id, draft] of value.saved) {
        if (draft.key === key) return { ...value, saved: new Map(value.saved).set(id, change(draft)) };
      }
      return value;
    });
  }, [key]);
  const setQueuedEdit = useCallback((queuedEdit: QueuedTurnInput | null, expected?: QueuedTurnInput) => update(d => expected && expected !== d.queuedEdit ? d : ({ ...d, queuedEdit })), [update]);
  const setDraft = useCallback((next: SetStateAction<string>) => update(d => ({ ...d, revision: { text: apply(next, d.revision.text) } })), [update]);
  const setSkills = useCallback((next: SetStateAction<ExtensionMention[]>) => update(d => ({ ...d, skills: apply(next, d.skills) })), [update]);
  const setMentions = useCallback((next: SetStateAction<FileMention[]>) => update(d => ({ ...d, mentions: apply(next, d.mentions) })), [update]);
  const setImages = useCallback((next: SetStateAction<ImageAttachment[]>) => update(d => ({ ...d, images: apply(next, d.images) })), [update]);
  const setComposerIntent = useCallback((next: SetStateAction<ComposerIntent>) => update(d => ({ ...d, intent: apply(next, d.intent) })), [update]);

  // Choosing a folder in the composer moves this draft. Sidebar shortcuts switch drafts instead.
  function retarget(project: string) {
    const target = projectDraft(project);
    setState(value => {
      const previous = value.saved.get(target);
      if (value.current.key !== key || (previous && !isEmpty(previous))) return value;
      const saved = new Map(value.saved);
      saved.delete(target);
      return { ...value, id: target, saved, current: { ...value.current, mentions: [] } };
    });
  }

  function clearSubmitted() {
    update(d => ({
      ...d,
      revision: d.revision === revision ? { text: "" } : d.revision,
      skills: d.skills.filter(item => !skills.includes(item)),
      mentions: d.mentions.filter(item => !mentions.includes(item)),
      images: d.images.filter(item => !images.includes(item)),
    }));
  }

  function appendDraft(item: Pick<QueuedTurnInput, "text" | "mentions" | "skills" | "images">) {
    update(d => {
      const text = [d.revision.text, item.text].filter(Boolean).join("\n\n");
      const start = text.length - item.text.length;
      const added = item.skills.filter(skill => !d.skills.some(existing => existing.path === skill.path));
      return {
        ...d, revision: { text },
        skills: [...d.skills, ...added.map(skill => start ? { ...skill, offset: start + (skill.offset ?? 0) } : skill)],
        mentions: [...d.mentions, ...item.mentions],
        images: [...d.images, ...(item.images ?? [])],
      };
    });
  }

  return { revision, queuedEdit: state.current.queuedEdit, setQueuedEdit, draft: revision.text, setDraft, mentions, setMentions, images, setImages, skills, setSkills,
    composerIntent: intent, setComposerIntent, clearSubmitted, appendDraft, retarget };
}
