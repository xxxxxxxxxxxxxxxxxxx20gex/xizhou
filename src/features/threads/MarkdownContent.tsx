import { normalizeFileCitations } from "./fileCitations";
import { ConversationLink } from "./ConversationLink";
import { type LinkActions, protectBareLinks, remarkConversationLinks } from "./conversationLinks";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { MarkdownTable } from "./MarkdownTable";
import "./MarkdownContent.css";

interface Props extends LinkActions {
  children: string;
  className?: string;
  linkDirectory?: string;
}

export function MarkdownContent({ children, className, linkDirectory, ...actions }: Props) {
  return (
    <div className={["markdown-content", className].filter(Boolean).join(" ")}>
      <ReactMarkdown
        remarkPlugins={linkDirectory ? [remarkGfm] : [remarkGfm, remarkConversationLinks]}
        skipHtml
        // Only ConversationLink emits hrefs, after resolving the supported schemes.
        urlTransform={url => url}
        components={{
          table: MarkdownTable,
          img: ({ alt }) => <span>{alt || "图片"}</span>,
          pre: ({ children: codeElement }) => {
            if (!isValidElement(codeElement)) return <pre>{codeElement}</pre>;
            return <MarkdownCodeBlock codeElement={codeElement as ReactElement<{ children?: ReactNode; className?: string }>} />;
          },
          a: ({ children: label, href, title, id }) =>
            <ConversationLink href={href} title={title} id={id} linkDirectory={linkDirectory} {...actions}>{label}</ConversationLink>,
        }}
      >
        {linkDirectory ? children : protectBareLinks(normalizeFileCitations(children))}
      </ReactMarkdown>
    </div>
  );
}
