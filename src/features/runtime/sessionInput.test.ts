import { describe, expect, it } from "vitest";
import { buildUserInput, extensionMentions } from "./sessionInput";

describe("buildUserInput", () => {
  it("expands the office draft once per full plugin ID while preserving explicit skills and other sources", () => {
    const docs = { type: "mention" as const, name: "documents", path: "plugin://documents@openai-primary-runtime" };
    const other = { ...docs, path: "plugin://documents@other" };
    const group = { type: "pluginGroup", name: "栖舟办公", path: "group:office", offset: 2,
      pluginIds: ["documents@openai-primary-runtime", "spreadsheets@openai-primary-runtime"] } as const;
    const skill = { name: "documents:documents", path: "C:/word" };
    const sheet = { type: "mention", name: "spreadsheets", path: "plugin://spreadsheets@openai-primary-runtime" };
    for (const items of [[docs, group], [group, docs]]) {
      const input = buildUserInput("请用", [], [...items, other, skill]);
      expect(input.slice(1)).toEqual([docs, sheet, other, { type: "skill", ...skill }]);
      expect(extensionMentions(input)).toEqual([docs, sheet, other, skill]);
    }
  });

  it("preserves plugin references through native input and editing without treating files as extensions", () => {
    const plugin = { type: "mention" as const, name: "docs", path: "plugin://docs@xizhou-local" };
    const skill = { name: "docs:word", path: "C:/skills/SKILL.md" };
    const input = buildUserInput("写一份", [], [{ ...plugin, label: "Docs", offset: 1 }, { ...skill, label: "Word 文档", offset: 1 }]);
    expect(input).toEqual([{ type: "text", text: "写一份", text_elements: [] }, plugin, { type: "skill", ...skill }]);
    expect(extensionMentions([...input, { type: "mention", name: "notes", path: "C:/notes" }])).toEqual([plugin, skill]);
  });

  it("sends file paths as text elements and skills as native inputs", () => {
    expect(buildUserInput(
      "review this",
      [{ name: "App.tsx", path: "C:\\work\\App.tsx" }],
      [{ name: "code-review", path: "C:\\skills\\code-review\\SKILL.md" }],
    )).toEqual([
      {
        type: "text",
        text: "review this\n\nAttached files:\n- C:\\work\\App.tsx",
        text_elements: [{
          byteRange: { start: 31, end: 46 },
          placeholder: "App.tsx",
        }],
      },
      { type: "skill", name: "code-review", path: "C:\\skills\\code-review\\SKILL.md" },
    ]);
  });

  it("uses UTF-8 byte offsets for paths containing non-ASCII characters", () => {
    const input = buildUserInput("检查", [{ name: "说明.md", path: "C:\\项目\\说明.md" }], [])[0];

    expect(input).toEqual({
      type: "text",
      text: "检查\n\nAttached files:\n- C:\\项目\\说明.md",
      text_elements: [{
        byteRange: { start: 26, end: 45 },
        placeholder: "说明.md",
      }],
    });
  });

  it("sends selected images as native localImage inputs", () => {
    expect(buildUserInput("inspect", [], [], [{ name: "screen.png", path: "C:\\work\\screen.png" }])).toEqual([
      { type: "text", text: "inspect", text_elements: [] },
      { type: "localImage", path: "C:\\work\\screen.png" },
    ]);
    expect(buildUserInput("inspect", [], [], [{ name: "pasted.png", url: "data:image/png;base64,AA==" }])).toEqual([
      { type: "text", text: "inspect", text_elements: [] },
      { type: "image", url: "data:image/png;base64,AA==" },
    ]);
  });

  it("uses a local path for pasted images once the attachment bridge persists them", () => {
    expect(buildUserInput("inspect", [], [], [{ name: "pasted-1.png", path: "C:\\home\\.codex-shell\\attachments\\pasted-1.png" }])).toEqual([
      { type: "text", text: "inspect", text_elements: [] },
      { type: "localImage", path: "C:\\home\\.codex-shell\\attachments\\pasted-1.png" },
    ]);
  });
});
