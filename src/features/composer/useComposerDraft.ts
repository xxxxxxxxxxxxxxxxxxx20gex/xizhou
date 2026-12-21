import { useCallback, useState, type SetStateAction } from "react";
import type { FileMention, ImageAttachment, ExtensionMention } from "../runtime/sessionInput";
import type { QueuedTurnInput } from "../runtime/useQueuedTurns";

export function useComposerDraft() {
  // Identity distinguishes a retyped identical message from the submitted one.
  const [{ revision, skills }, update] = useState({ revision: { text: "" }, skills: [] as ExtensionMention[] });
  const [mentions, setMentions] = useState<FileMention[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const setSkills = useCallback((value: SetStateAction<ExtensionMention[]>) => {
    update(current => ({ ...current, skills: typeof value === "function" ? value(current.skills) : value }));
  }, []);
  const setDraft = useCallback((value: SetStateAction<string>) => {
    update(current => ({ ...current, revision: { text: typeof value === "function" ? value(current.revision.text) : value } }));
  }, []);

  function clearSubmitted() {
    update(current => ({
      revision: current.revision === revision ? { text: "" } : current.revision,
      skills: current.skills.filter(item => !skills.includes(item)),
    }));
    setMentions(current => current.filter(item => !mentions.includes(item)));
    setImages(current => current.filter(item => !images.includes(item)));
  }

  function restoreQueued(item: QueuedTurnInput) {
    // The user may have typed while the server was withdrawing the queued message.
    update(current => {
      const text = [current.revision.text, item.text].filter(Boolean).join("\n\n");
      const start = text.length - item.text.length;
      const added = item.skills.filter(skill => !current.skills.some(existing => existing.path === skill.path));
      return {
        revision: { text },
        skills: [...current.skills, ...added.map(skill => skill.type === "mention" ? skill
          : { ...skill, offset: start + (skill.offset ?? 0) })],
      };
    });
    setMentions(current => [...current, ...item.mentions]);
    setImages(current => [...current, ...(item.images ?? [])]);
  }

  return { draft: revision.text, setDraft, mentions, setMentions, images, setImages, skills, setSkills, clearSubmitted, restoreQueued };
}
