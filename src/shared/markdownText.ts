import { unified } from "unified";
import remarkParse from "remark-parse";

const parser = unified().use(remarkParse);

export function parseMarkdown(source: string) {
  return parser.parse(source);
}

export type MarkdownNode = ReturnType<typeof parseMarkdown>["children"][number];

export function labelText(node: MarkdownNode): string {
  if ("value" in node) return node.value;
  if ("alt" in node) return node.alt ?? "";
  return "children" in node ? node.children.map(labelText).join("") : "";
}
