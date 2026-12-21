// @vitest-environment happy-dom
import { createRef, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { scopeKey, writeRule } from "../extensions/pluginPolicy";
import { ComposerMentionMenu, type MentionKeyHandler } from "./ComposerMentionMenu";

afterEach(() => { cleanup(); localStorage.clear(); });

function fixture() {
  const scope = { cwd: "C:/work", threadId: "t" };
  const home = "C:/demo";
  const pkg = { name: "tools", mcpServers: ["docs"], skills: [], source: "local", digest: "d", resources: 0, version: "1" };
  const skill = { name: "documents:documents", pluginId: "documents@openai-primary-runtime", enabled: true,
    path: "C:/sample/word", scope: "user" as const, description: "word" };
  const props = {
    ref: createRef<MentionKeyHandler>(), scope, home, query: "", onFile: vi.fn(), onExtension: vi.fn(),
    listPackages: vi.fn(async () => [pkg, { ...pkg, name: "disabled" }]),
    listSkills: vi.fn(async () => [skill, { ...skill, name: "other", pluginId: "tools@other" },
      { ...skill, name: "pdf:pdf", pluginId: "pdf@openai-primary-runtime", enabled: false }]),
    searchFiles: vi.fn(async (query: string) => [{ root: scope.cwd, path: query, match_type: "file" as const,
      file_name: query || "test.txt", score: 0, indices: null }]),
  } satisfies ComponentProps<typeof ComposerMentionMenu>;
  writeRule(home, "disabled", scopeKey(scope), "off");
  return props;
}

it("uses full plugin identities, filters disabled packages and loads the catalog once while typing", async () => {
  const props = fixture();
  const view = render(<ComposerMentionMenu {...props} />);
  fireEvent.click(await screen.findByRole("option", { name: /tools 个人插件/ }));
  expect(props.onExtension).toHaveBeenCalledWith({ type: "mention", name: "tools", path: "plugin://tools@xizhou-local" });
  expect(screen.queryByText("disabled")).toBeNull();
  view.rerender(<ComposerMentionMenu {...props} query="tool" />);
  fireEvent.click(screen.getByRole("option", { name: /tools 插件 · other/ }));
  expect(props.onExtension).toHaveBeenLastCalledWith({ type: "mention", name: "tools", path: "plugin://tools@other" });
  expect(props.listPackages).toHaveBeenCalledOnce();
  expect(props.listSkills).toHaveBeenCalledOnce();
});

it("offers one office entry and selects only the requested enabled skill", async () => {
  const props = fixture();
  render(<ComposerMentionMenu {...props} />);
  fireEvent.click(await screen.findByText("栖舟办公"));
  expect(screen.queryByText("PDF")).toBeNull();
  fireEvent.click(screen.getByText("Word 文档"));
  expect(props.onExtension).toHaveBeenCalledExactlyOnceWith({ name: "documents:documents", path: "C:/sample/word" });
});

it("keeps file search available when the plugin catalog fails and discards stale results", async () => {
  const props = fixture();
  props.listPackages.mockRejectedValue(new Error("插件目录不可用"));
  const view = render(<ComposerMentionMenu {...props} query="first" />);
  await screen.findByText("插件目录不可用");
  await screen.findByText("first");
  view.rerender(<ComposerMentionMenu {...props} query="next" />);
  expect(screen.queryByText("first")).toBeNull();
  fireEvent.click(await screen.findByText("next"));
  expect(props.onFile).toHaveBeenCalledWith(expect.objectContaining({ path: "next" }));
});
