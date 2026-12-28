import { memo, useLayoutEffect, useMemo, type RefObject } from "react";
import { FileCog, FileWarning, LoaderCircle } from "lucide-react";
import { formatFileSize, type FilePreview } from "../../shared/filePreview";
import { headingLine } from "../../shared/headingAnchor";
import { ConversationLinkContext } from "../threads/ConversationLink";
import { MarkdownContent } from "../threads/MarkdownContent";
import type { LinkActions } from "../threads/conversationLinks";
import { PdfPreview } from "./PdfPreview";
import { projectName } from "./workspaceState";
import "./FileReader.css";

interface Props extends LinkActions {
  path: string;
  preview?: FilePreview;
  error?: string;
  source: boolean;
  top: number;
  scroll: RefObject<HTMLDivElement | null>;
  selection: { anchor?: string } | null;
  onRetry: () => void;
  onAnnotate: () => void;
}

const Document = memo(MarkdownContent);

const SourceLines = memo(function SourceLines({ lines, index }: { lines: string[]; index: number }) {
  return <pre>{lines.map((line, i) =>
    <span key={i} className="preview-line" aria-current={i === index ? "location" : undefined}>
      <i aria-hidden="true">{i + 1}</i><code>{line || " "}</code>
    </span>)}</pre>;
});

function TextPreview({ path, preview, scroll, source, top, selection, onOpenPath, onOpenThread, onOpenError }:
  Props & { preview: Extract<FilePreview, { kind: "text" }> }) {
  const { content, truncated } = preview;
  const anchor = selection?.anchor;
  const lines = useMemo(() => source ? content.split("\n") : [], [source, content]);
  const index = useMemo(() => {
    if (!anchor) return -1;
    const line = /^L(\d+)(?:C\d+)?(?:-L?\d+)?$/i.exec(anchor);
    return line ? Number(line[1]) - 1 : headingLine(content, anchor);
  }, [anchor, content]);
  const found = index >= 0 && index < lines.length;
  const directory = path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = top;
  }, [scroll, source, top]);
  useLayoutEffect(() => {
    if (anchor) scroll.current?.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "center" });
  }, [anchor, selection, scroll]);

  return <div className={source ? "explorer-code-preview" : "explorer-document"} ref={scroll}
    role="region" aria-label={source ? "文件源码" : "文档正文"} tabIndex={0}>
    {truncated && <div className="preview-truncated">文件较大，仅显示前 200 KB / 4000 行。</div>}
    {anchor && !found && <div className="preview-truncated" role="alert">预览中未找到指定位置</div>}
    {source ? <SourceLines lines={lines} index={index} /> :
      <ConversationLinkContext.Provider value={{ onOpenPath, onOpenThread, onOpenError }}>
        <Document linkDirectory={directory}>{content}</Document>
      </ConversationLinkContext.Provider>}
  </div>;
}

export function FileReader(props: Props) {
  const { path, error, preview, onAnnotate, onRetry } = props;
  if (error) return <div className="explorer-empty error" role="alert">
    <FileWarning aria-hidden="true" /><strong>无法预览文件</strong><p>{error}</p>
    <button type="button" onClick={onRetry}>重试</button>
  </div>;
  if (!preview) return <div className="explorer-empty" role="status">
    <LoaderCircle className="preview-spinner" aria-hidden="true" />正在读取文件…
  </div>;
  switch (preview.kind) {
    case "binary":
      return <div className="explorer-empty"><FileCog aria-hidden="true" /><strong>二进制文件</strong>
        <p>该文件共 {formatFileSize(preview.byteSize)}，不适合以文本方式显示。</p></div>;
    case "tooLarge":
      return <div className="explorer-empty"><FileWarning aria-hidden="true" /><strong>文件过大，暂不预览</strong>
        <p>该文件共 {formatFileSize(preview.byteSize)}，超过 20 MiB 预览上限。</p></div>;
    case "image":
      return <div className="explorer-image-preview">
        <button type="button" onClick={onAnnotate} title="打开图片预览与批注" aria-label="打开图片预览与批注">
          <img src={preview.dataUrl} alt={projectName(path)} />
        </button>
      </div>;
    case "pdf":
      return <PdfPreview dataUrl={preview.dataUrl} name={projectName(path)} />;
    case "text":
      return <TextPreview {...props} preview={preview} />;
  }
}
