import { useLayoutEffect, useMemo, useRef, type ClipboardEvent, type KeyboardEvent, type RefObject } from "react";
import type { ExtensionMention } from "../runtime/sessionInput";
import "./ComposerInput.css";

interface Props {
  inputRef: RefObject<HTMLElement | null>;
  value: string;
  skills: ExtensionMention[];
  placeholder: string;
  controls?: string;
  onChange: (text: string, skills?: ExtensionMention[]) => void;
  onBlur: () => void;
  onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

// Only nodes created here are references. Pasted text can never activate a skill.
const tokens = new WeakMap<Node, ExtensionMention>();

function readEditor(editor: HTMLElement) {
  let text = "";
  const skills: ExtensionMention[] = [];
  for (const node of editor.childNodes) {
    const skill = tokens.get(node);
    if (skill) {
      skills.push({ ...skill, offset: text.length });
    } else if (node.nodeName !== "BR") {
      text += node.textContent;
    }
  }
  return { text, skills };
}

function renderEditor(editor: HTMLElement, text: string, skills: ExtensionMention[]) {
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (const skill of skills) {
    const offset = Math.min(text.length, skill.offset ?? 0);
    if (offset > start) fragment.append(text.slice(start, offset));
    const token = document.createElement("span");
    const plugin = skill.type === "mention" || skill.type === "pluginGroup";
    token.className = plugin ? "composer-reference plugin-reference" : "composer-reference";
    token.contentEditable = "false";
    token.textContent = skill.label || skill.name;
    const detail = skill.type === "pluginGroup" ? skill.pluginIds.map(id => id.split("@")[0]).join("、")
      : skill.type === "mention" ? skill.path.slice("plugin://".length) : skill.name;
    token.title = detail + " · 点击移除";
    token.tabIndex = 0;
    token.setAttribute("role", "button");
    token.setAttribute("aria-label", (plugin ? "移除插件 " : "移除技能 ") + token.textContent);
    tokens.set(token, skill);
    fragment.append(token);
    start = offset;
  }
  if (start < text.length) fragment.append(text.slice(start));
  editor.replaceChildren(fragment);
}

export function ComposerInput({ inputRef, value, skills, placeholder, controls, onChange, onBlur, onPaste, onKeyDown }: Props) {
  const inline = useMemo(() => [...skills]
    .sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0)), [skills]);
  const previous = useRef<HTMLElement | null>(null);
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const input = inputRef.current!;
    const old = previous.current;
    previous.current = input;
    const switched = old && old !== input;
    const focus = document.activeElement === input || (switched && document.activeElement === document.body);
    if (switched && old.dataset.manualHeight) {
      input.dataset.manualHeight = "true";
      input.style.height = old.style.height;
    }
    if (input instanceof HTMLTextAreaElement) {
      if (switched && focus) {
        input.focus({ preventScroll: true });
        const pos = caret.current ?? value.length;
        input.setSelectionRange(pos, pos);
      }
      caret.current = null;
    } else {
      // Leave native edits and IME composition in place. Rebuild only after external changes.
      const current = readEditor(input);
      if (current.text !== value || current.skills.length !== inline.length ||
        inline.some((skill, i) => {
          const token = current.skills[i];
          return token.path !== skill.path || token.offset !== Math.min(value.length, skill.offset ?? 0)
            || (skill.type === "pluginGroup" && (token.type !== "pluginGroup" || token.pluginIds !== skill.pluginIds));
        })) {
        renderEditor(input, value, inline);
        if (focus) {
          input.focus({ preventScroll: true });
          window.getSelection()?.collapse(input, input.childNodes.length);
        }
      }
    }
    if (input.dataset.manualHeight && (value || inline.length)) return;
    delete input.dataset.manualHeight;
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }, [inputRef, value, inline]);

  const shared = {
    className: "composer-input",
    "aria-label": "任务内容",
    "aria-controls": controls,
    ref: (node: HTMLElement | null) => { inputRef.current = node; },
    onBlur, onPaste,
  };
  if (!inline.length) {
    return <textarea {...shared} onKeyDown={onKeyDown} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />;
  }

  function readChange(editor: HTMLElement) {
    const current = readEditor(editor);
    const next = current.skills.map(item => {
      const original = inline.find(skill => skill.path === item.path);
      return original && (original.offset ?? 0) === item.offset ? original : item;
    });
    const changed = next.length !== inline.length || next.some((skill, i) => skill !== inline[i]);
    if (!next.length) {
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      if (range && editor.contains(range.endContainer)) {
        range.setStart(editor, 0);
        caret.current = range.toString().length;
      }
    }
    onChange(current.text, changed ? next : undefined);
  }

  return <div {...shared} role="textbox" aria-multiline="true" contentEditable="plaintext-only"
    onInput={event => readChange(event.currentTarget)}
    onKeyDown={event => {
      const token = event.target;
      if (token instanceof HTMLElement && tokens.has(token)) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          token.click();
        }
        return;
      }
      onKeyDown(event);
    }}
    onClick={event => {
      const token = event.target;
      if (!(token instanceof HTMLElement) || !tokens.has(token)) return;
      event.currentTarget.focus({ preventScroll: true });
      token.remove();
      readChange(event.currentTarget);
    }} />;
}
