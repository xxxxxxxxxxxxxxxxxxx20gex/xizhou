/// <reference lib="es2022.intl" />
import type { Thread } from "../../generated/app-server/v2/Thread";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

const titleParser = unified().use(remarkParse).use(remarkGfm);

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const titles = new WeakMap<Thread, { name: Thread["name"]; preview: string; full: string; display: string }>();

function titleText(thread: Thread) {
  if (thread.name?.trim()) return thread.name.trim();
  const tree = titleParser.parse(thread.preview);
  function plain(node: { type: string; value?: string; alt?: string | null; children?: readonly Parameters<typeof plain>[0][] }): string {
    if (node.type === "html" || node.type === "definition") return "";
    if (node.type === "image" || node.type === "imageReference") return node.alt || "";
    if (node.type === "break") return " ";
    if (node.value !== undefined) return node.value;
    const separator = ["root", "list", "listItem", "blockquote", "table", "tableRow", "footnoteDefinition"].includes(node.type) ? " " : "";
    return node.children?.map(plain).join(separator) || "";
  }
  return plain(tree).replace(/\s+/g, " ").trim() || "未命名会话";
}

export const PINNED_THREAD_SECTION_ID = "01984de2-8f74-7c91-a3b2-5c5e937cf318";

export function isThreadPinned(thread: Thread) {
  return thread.section?.id === PINNED_THREAD_SECTION_ID;
}

function displayTitle(full: string) {
  const title = full.replace(/\s+/g, " ");
  if (title.length <= 60) return title;
  let count = 0, end = 0;
  for (const { index } of graphemes.segment(title)) {
    if (++count === 60) end = index;
    if (count > 60) return title.slice(0, end).trimEnd() + "…";
  }
  return title;
}

// Both the caption and tooltip are rendered on every selection. Let the
// parsed preview expire with the history row, including after a home change.
function titlesFor(thread: Thread) {
  const cached = titles.get(thread);
  if (cached && cached.name === thread.name && cached.preview === thread.preview) return cached;
  const full = titleText(thread);
  const value = { name: thread.name, preview: thread.preview, full, display: displayTitle(full) };
  titles.set(thread, value);
  return value;
}

export function threadTitle(thread: Thread) {
  return titlesFor(thread).display;
}

export function threadFullTitle(thread: Thread) {
  return titlesFor(thread).full;
}

/** Put pinned sessions first, then keep the remaining fork branches in server recency order. */
export function orderThreadsByBranch(threads: Thread[]): Thread[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const children = new Map<string, Thread[]>();
  const roots: Thread[] = [];

  for (const thread of threads) {
    const parentId = thread.forkedFromId;
    if (parentId && byId.has(parentId)) {
      const siblings = children.get(parentId) ?? [];
      siblings.push(thread);
      children.set(parentId, siblings);
    } else {
      roots.push(thread);
    }
  }

  const ordered: Thread[] = [];
  const visited = new Set<string>();
  const append = (thread: Thread) => {
    if (visited.has(thread.id)) return;
    visited.add(thread.id);
    ordered.push(thread);
    for (const child of children.get(thread.id) ?? []) append(child);
  };
  roots.forEach(append);
  threads.forEach(append);
  return [
    ...ordered.filter(isThreadPinned),
    ...ordered.filter((thread) => !isThreadPinned(thread)),
  ];
}

/** The sidebar indents at most two levels, and only within the visible group. */
export function threadBranchIndent(thread: Thread, group: ReadonlyMap<string, Thread>) {
  const parent = thread.forkedFromId && group.get(thread.forkedFromId);
  if (!parent) return 0;
  return parent.forkedFromId && parent.forkedFromId !== parent.id && group.has(parent.forkedFromId) ? 2 : 1;
}

export function threadReference(thread: Thread) {
  return normalizeThreadPath(thread.path) || thread.id;
}

export function threadReferenceKind(thread: Thread) {
  return normalizeThreadPath(thread.path) ? "路径" : "ID";
}

/** Return a user-facing Windows path instead of the Win32 extended-path form. */
export function normalizeThreadPath(path: string | null | undefined) {
  const trimmed = path?.trim() ?? "";
  const unquoted = trimmed.length >= 2 && unquotedPair(trimmed)
    ? trimmed.slice(1, -1)
    : trimmed;
  return unquoted.startsWith("\\\\?\\") ? unquoted.slice(4) : unquoted;
}

function unquotedPair(value: string) {
  const first = value[0];
  const last = value[value.length - 1];
  return (first === '"' && last === '"') || (first === "'" && last === "'");
}
