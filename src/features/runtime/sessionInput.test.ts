import { describe, expect, it } from "vitest";
import { buildUserInput, extensionMentions } from "./sessionInput";

describe("buildUserInput", () => {
  it("sends the office ID once and restores its label from native history", () => {
    const item = { type: "mention" as const, name: "xizhou-office", path: "plugin://xizhou-office@xizhou-builtin" };
    const input = buildUserInput("请用", [], [{ ...item, label: "栖舟办公", offset: 2 }]);
    expect(input.slice(1)).toEqual([item]);
    expect(extensionMentions(input)).toEqual([{ ...item, label: "栖舟办公" }]);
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
