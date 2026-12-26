import { describe, expect, it } from "vitest";
import docs from "../../../bundled/skills/cs-docs/SKILL.md?raw";
import { buildHostInstructions } from "./hostInstructions";

describe("xizhou host context", () => {
  it("provides product boundaries without requiring personalization", () => {
    const instructions = buildHostInstructions();
    expect(instructions).toContain("你当前运行于栖舟（xizhou）");
    expect(instructions).toContain("独立的 CODEX_HOME");
    expect(instructions).toContain("勿套用官方客户端");
    expect(instructions).toContain("仅依据可信信息说明模型身份");
    expect(instructions).toContain("绝对路径的 Markdown 链接");
    expect(instructions.match(/<xizhou_host_context>/g)).toHaveLength(1);
    expect(buildHostInstructions("  ")).toBe(instructions);
  });

  it("uses the current host name in both the default instructions and the bundled documentation skill metadata", () => {
    const metadata = docs.split(/^---\r?$/m)[1];
    for (const context of [buildHostInstructions(), metadata]) {
      expect(context).toContain("栖舟（xizhou）");
      expect(context).not.toMatch(/codex[ _-]?shell/i);
    }
  });

  it("retains user instructions and real paths after the separate host context", () => {
    const custom = "先给结论。\n检查 ~/.codex-shell/skills 下的文件。";
    expect(buildHostInstructions(`  ${custom}  `)).toBe(`${buildHostInstructions()}\n\n${custom}`);
  });
});
