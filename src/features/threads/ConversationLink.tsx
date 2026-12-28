import { openUrl } from "@tauri-apps/plugin-opener";
import { File } from "lucide-react";
import { type ReactNode, createContext, useContext } from "react";
import { errorMessage } from "../../shared/errors";
import { resolveAbsoluteLinkedPath } from "../../shared/projectPath";
import { headingIndex } from "../../shared/headingAnchor";
import { labelText, parseMarkdown } from "../../shared/markdownText";
import { type LinkActions, inlineHref, markdownLinkTarget, textLinks, type TextLink } from "./conversationLinks";

export const ConversationLinkContext = createContext<LinkActions>({});

function followFragment(link: HTMLElement, fragment: string) {
  const root = link.closest(".markdown-content") ?? link.closest(".conversation-turn");
  if (!root) return false;
  const headings = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"));
  const target = Array.from(root.querySelectorAll<HTMLElement>("[id]")).find(el => el.id === fragment)
    ?? headings[headingIndex(headings.map(el => el.textContent ?? ""), fragment)];
  if (!target) return false;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center" });
  return true;
}

export function ConversationLink({ href, children, title, id, linkDirectory, ...actions }: LinkActions & {
  href?: string; children: ReactNode; title?: string; id?: string; linkDirectory?: string;
}) {
  const defaults = useContext(ConversationLinkContext);
  const target = href && markdownLinkTarget(href);
  if (!target) return <span>{children}</span>;
  const external = target.type === "external";
  const path = target.type === "localPath" && linkDirectory
    ? resolveAbsoluteLinkedPath(linkDirectory, target.value)
    : target.type === "localPath" ? target.value : undefined;
  if (path === null) return <span>{children}</span>;
  return <a className="conversation-link" href={external ? target.value : href} id={id}
    title={title || path || target.value} data-local-path={path}
    target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined}
    onClick={async event => {
      event.preventDefault();
      try {
        if (target.type === "external") await openUrl(target.value);
        else if (target.type === "fragment") {
          if (!followFragment(event.currentTarget, target.value)) throw new Error("没有找到对应的章节");
        } else if (target.type === "thread") {
          const open = actions.onOpenThread ?? defaults.onOpenThread;
          if (!open) throw new Error("当前界面无法打开会话");
          if (await open(target.value) === false) throw new Error("无法打开该会话，请检查会话是否可见");
        } else {
          const open = actions.onOpenPath ?? defaults.onOpenPath;
          if (!open) throw new Error("当前界面无法打开本机文件");
          if (target.anchor) await open(path ?? target.value, target.anchor);
          else await open(path ?? target.value);
        }
      } catch (error) {
        (actions.onOpenError ?? defaults.onOpenError)?.(errorMessage(error));
      }
    }}>
    {path && <File className="markdown-file-icon" aria-hidden="true" />}{children}
  </a>;
}

// Keep plain user messages intact except for explicit references. Never turn code blocks into links.
function plainLinks(text: string) {
  if (!/\]\(|`|\]\[|^ {0,3}~~~|^ {4}\S/m.test(text)) return textLinks(text);
  const links: TextLink[] = [];
  const tree = parseMarkdown(text);
  const definitions = new Map(tree.children.flatMap(n => n.type === "definition" ? [[n.identifier, n.url] as const] : []));
  let cursor = 0;
  function scan(end: number) {
    for (const link of textLinks(text.slice(cursor, end))) links.push({ ...link, start: cursor + link.start, end: cursor + link.end });
  }
  function visit(node: typeof tree.children[number]) {
    if (node.type === "code" || node.type === "inlineCode" || node.type === "link" || node.type === "linkReference" || node.type === "definition" || node.type === "image" || node.type === "imageReference") {
      const start = node.position!.start.offset!;
      const end = node.position!.end.offset!;
      scan(start);
      cursor = end;
      if (node.type === "code" || node.type === "definition") return;
      if (node.type === "inlineCode") {
        const href = inlineHref(node.value);
        if (href) links.push({ start, end, href, label: text.slice(start, end) });
        return;
      }
      const href = node.type === "linkReference" || node.type === "imageReference" ? definitions.get(node.identifier) : node.url;
      const label = labelText(node);
      if (href) links.push({ start, end, href, label: label || href });
    } else if ("children" in node) node.children.forEach(visit);
  }
  tree.children.forEach(visit);
  scan(text.length);
  return links;
}

export function ConversationText({ children, verbatim = false }: { children: string; verbatim?: boolean }) {
  // Output may contain JSON, commands or entire files. Keep every character and only link explicit addresses.
  if (verbatim && !children.includes("://")) return children;
  const parts: ReactNode[] = [];
  let cursor = 0;
  const links = verbatim ? textLinks(children) : plainLinks(children);
  for (const { start, end, href, label } of links) {
    if (verbatim && !href.includes("://")) continue;
    parts.push(children.slice(cursor, start), <ConversationLink key={start} href={href}>{label}</ConversationLink>);
    cursor = end;
  }
  return cursor ? <>{parts}{children.slice(cursor)}</> : children;
}
