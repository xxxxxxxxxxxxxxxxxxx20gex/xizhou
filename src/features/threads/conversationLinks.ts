import type { Processor } from "unified";
import { protectedMarkdownRanges } from "./fileCitations";

export interface LinkActions {
  onOpenPath?: (path: string, anchor?: string) => void | Promise<void>;
  onOpenThread?: (id: string) => void | Promise<boolean>;
  onOpenError?: (message: string) => void;
}

type LinkTarget =
  | { type: "external"; value: string }
  | { type: "thread"; value: string }
  | { type: "fragment"; value: string }
  | { type: "localPath"; value: string; anchor?: string };

function decode(value: string) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

export function markdownLinkTarget(href: string): LinkTarget | null {
  const value = href.trim();
  if (!value) return null;
  if (value.startsWith("#")) return { type: "fragment", value: decode(value.slice(1)) };
  const thread = /^(?:codex|xizhou):\/\/threads\/([\w-]+)\/?(?:[?#].*)?$/i.exec(value);
  if (thread) return { type: "thread", value: thread[1] };
  if (/^(https?:\/\/|mailto:|tel:)/i.test(value)) return { type: "external", value };
  if (value.startsWith("//") && webHost.test(value.slice(2))) return { type: "external", value: "https:" + value };
  if (webHost.test(value)) {
    const local = /^(localhost|127\.0\.0\.1):/i.test(value);
    return { type: "external", value: (local ? "http://" : "https://") + value };
  }
  const hash = value.indexOf("#");
  let path = hash < 0 ? value : value.slice(0, hash);
  let anchor = hash < 0 ? "" : decode(value.slice(hash + 1));
  if (/^file:/i.test(path)) {
    try {
      const url = new URL(path);
      path = url.hostname && url.hostname !== "localhost"
        ? "\\\\" + url.hostname + url.pathname.replace(/\//g, "\\") : url.pathname;
    } catch { return null; }
  }
  path = decode(path).replace(/^\/([a-zA-Z]:[\\/])/, "$1");
  if (path.startsWith("//")) path = path.replace(/\//g, "\\");
  const location = /:(\d+)(?::\d+)?$/.exec(path);
  if (location && /[.\\/]/.test(path)) {
    path = path.slice(0, location.index);
    anchor ||= "L" + location[1];
  }
  if (!path || (/^[a-z][a-z\d+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path))) return null;
  return { type: "localPath", value: path, ...(anchor && { anchor }) };
}

export function localResourcePath(path: string) {
  if (!/^file:/i.test(path)) return path;
  const target = markdownLinkTarget(path);
  return target?.type === "localPath" && /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(target.value) ? target.value : null;
}

// Match known hosts without a scheme. Keep ambiguous extensions such as .md for project files.
const host = /(?:www\.[\w.-]+|(?:[\w-]+\.)+(?:com|org|net|edu|gov|io|dev|app|cn|co|ai)|(?:localhost|127\.0\.0\.1):\d+)(?=[:/?#]|[^\w.-]|\.($|\s)|$)/i;
const webHost = new RegExp("^" + host.source, "i");
const fileName = /\.(?:md|mdx|markdown|txt|pdf|csv|ods|jsonl?|ya?ml|toml|xml|xlsx?|docx?|pptx?|log|rs|tsx?|jsx?|mjs|cjs|py|ipynb|parquet|java|go|rb|php|cs|cpp|c|h|html?|css|scss|vue|svelte|ps1|sh|sql|avif|bmp|png|webp|jpe?g|gif|svg|mov|mp[34]|wav|webm|zip)(?:$|:\d|#)/i;
const address = /(?:https?|file|codex|xizhou):\/\/|mailto:|tel:|\/?[a-z]:[\\/]|\.{1,2}[\\/]|\\\\/;
const tail = /(?:(?![,;](?:https?|file|codex|xizhou):\/\/)[^\s<>"`，。！？、；：（）【】“”‘’])/;
const email = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/;
const relative = /(?:[\w.@-]+|(?<!\p{L})\p{Script=Han}+)(?:[\\/][\p{L}\d_.@-]+)*(?:\.\w+(?::\d+(?::\d+)?)?|[\\/](?![\p{L}\d_.@-]))/u;
const reference = new RegExp(
  String.raw`(?<![\w@./\\-])(?:` + [
    String.raw`(?<=["“])(?<quoted>(?:[a-z]:[\\/]|\.{1,2}[\\/]|\\\\)[^"“”\r\n<>|?*]+)(?=["”])`,
    "(?:" + address.source + ")" + tail.source + "+",
    "(?<mail>" + email.source + ")",
    "(?:" + host.source + ")(?::\\d+)?(?:[/?#]" + tail.source + "*)?",
    "(?<file>" + relative.source + "(?:#" + tail.source + "+)?)",
  ].join("|") + ")",
  "giu",
);

export interface TextLink { start: number; end: number; href: string; label: string }

// In a typed Windows path the hash can be part of the filename, as in C:\photos\A#1.png.
function literalHref(label: string) {
  const hash = label.indexOf("#");
  if (hash < 0 || !/^(?:[a-z]:[\\/]|\\\\)/i.test(label) || fileName.test(label.slice(0, hash))) return label;
  return fileName.test(label.slice(hash + 1)) ? label.replace("#", "%23") : label;
}

export function* textLinks(text: string): Generator<TextLink> {
  if (!/[.:\\/]/.test(text)) return;
  for (const match of text.matchAll(reference)) {
    let start = match.index!;
    if (match.groups?.quoted) {
      const label = match[0];
      yield { start, end: start + label.length, href: literalHref(label), label };
      continue;
    }
    let label = match[0].replace(/[.,;:!?']+$/, "");
    const emphasis = label.match(/(\*{1,3}|~{1,2})$/)?.[0];
    if (emphasis && text.slice(start - emphasis.length, start) === emphasis) label = label.slice(0, -emphasis.length);
    if (label.endsWith(")") || label.endsWith("]")) {
      const trimmed = label.replace(/[)\]]+$/, "");
      const open = trimmed.match(/[([]/g)?.length ?? 0;
      const closed = trimmed.match(/[)\]]/g)?.length ?? 0;
      label = label.slice(0, trimmed.length + Math.max(0, open - closed));
    }
    if (match.groups?.file) {
      if (!fileName.test(label) && !/[\\/]$/.test(label)) continue;
      // In prose there may be no space between an instruction and a Chinese file name.
      const verb = /^(?:请)?(?:打开|参见|查看|参考|阅读)(?=\p{Script=Han})/u.exec(label);
      if (verb) {
        start += verb[0].length;
        label = label.slice(verb[0].length);
      }
    }
    yield { start, end: start + label.length, href: match.groups?.mail ? "mailto:" + label : literalHref(label), label };
  }
}

export function inlineHref(text: string) {
  if (/^[\p{Script=Han}][^\\/\r\n]*$/u.test(text) && fileName.test(text)) return text;
  const match = textLinks(text).next().value;
  if (match?.start === 0) {
    if (match.end === text.length) return match.href;
    if (fileName.test(match.label) && /\s/.test(text[match.end])) return;
  }
  // Inline code delimits Windows paths containing spaces and directories without extensions.
  if (/\s-{1,2}\w|[<>"|?*\r\n]/.test(text)) return;
  if (/^(?:[a-z]:[\\/]|file:\/\/|\.{1,2}[\\/]|\\\\)/i.test(text)) return literalHref(text);
  if (/^[\w.-]+[\\/]/.test(text) && (fileName.test(text) || /[\\/]$/.test(text))) return text;
}

// Preserve literal Windows separators and URL emphasis characters before Markdown consumes them.
export function protectBareLinks(markdown: string) {
  const escapedPath = /\\[\\.!#()[\]_-]/;
  if (!escapedPath.test(markdown) && !(markdown.includes("://") && /[_~*]/.test(markdown))) return markdown;
  let ranges: [number, number][] | undefined;
  let result = "";
  let cursor = 0;
  for (const { start, end, label } of textLinks(markdown)) {
    let replacement: string;
    if (/^https?:\/\//i.test(label) && /[_~*].*[_~*]/.test(label)) replacement = "<" + label + ">";
    else if (escapedPath.test(label)) replacement = label.replace(/\\/g, "\\\\");
    else continue;
    ranges ??= protectedMarkdownRanges(markdown);
    if (ranges.some(([from, to]) => start < to && end > from)) continue;
    result += markdown.slice(cursor, start) + replacement;
    cursor = end;
  }
  return cursor ? result + markdown.slice(cursor) : markdown;
}

type Node = {
  type: string; url?: string; alt?: string; children?: Node[]; value?: string; position?: unknown;
};

function linkText(text: string) {
  const nodes: Node[] = [];
  let offset = 0;
  for (const { start, end, href, label } of textLinks(text)) {
    if (start > offset) nodes.push({ type: "text", value: text.slice(offset, start) });
    nodes.push({ type: "link", url: href, children: [{ type: "text", value: label }] });
    offset = end;
  }
  if (offset < text.length) nodes.push({ type: "text", value: text.slice(offset) });
  return nodes;
}

export function remarkConversationLinks(this: Processor) {
  // Parse adjacent [links](...) before GFM consumes a whole Chinese sentence.
  this.data().micromarkExtensions?.push({ disable: { null: ["protocolAutolink", "wwwAutolink"] } });
  return (tree: Node) => {
    function visit(node: Node, inLink = false) {
      if (!node.children) return;
      node.children = node.children.flatMap((child): Node[] => {
        if (child.type === "image" || child.type === "imageReference") {
          const label = { type: "text", value: child.alt || "打开图片" };
          return [inLink ? label : { ...child, type: child.type === "image" ? "link" : "linkReference", children: [label] }];
        }
        if (!inLink) {
          if (child.type === "text" && child.value) return linkText(child.value);
          // GFM's second pass emits implicit links without source positions.
          if (child.type === "link" && !child.position && child.children?.[0]?.value && !child.url?.startsWith("mailto:")) {
            return linkText(child.children[0].value);
          }
          if (child.type === "inlineCode" && child.value) {
            const href = inlineHref(child.value);
            if (href) return [{ type: "link", url: href, children: [child] }];
          }
        }
        visit(child, inLink || child.type === "link" || child.type === "linkReference");
        return [child];
      });
    }
    visit(tree);
  };
}
