import { type MarkdownNode, labelText, parseMarkdown } from "./markdownText";

/** Resolve a Markdown fragment within one message or file, including repeated headings. */
export function headingIndex(headings: string[], fragment: string) {
  const seen = new Map<string, number>();
  const wanted = fragment.trim().toLowerCase().replace(/\s+/g, "-");
  return headings.findIndex(text => {
    if (!text) return false;
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");
    let id = base;
    let suffix = seen.get(base) ?? 0;
    while (seen.has(id)) id = base + "-" + ++suffix;
    seen.set(base, suffix);
    seen.set(id, 0);
    return id === wanted;
  });
}

export function headingLine(source: string, fragment: string) {
  const headings: MarkdownNode[] = [];
  function visit(node: MarkdownNode) {
    if (node.type === "heading") headings.push(node);
    else if ("children" in node) node.children.forEach(visit);
  }
  parseMarkdown(source).children.forEach(visit);
  const index = headingIndex(headings.map(labelText), fragment);
  return (headings[index]?.position?.start.line ?? 0) - 1;
}
