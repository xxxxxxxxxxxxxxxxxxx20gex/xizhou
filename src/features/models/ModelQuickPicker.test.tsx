// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelQuickPicker } from "./ModelQuickPicker";
import { createModelDirectory } from "./modelDirectory";
import { createChannel, defaultConversation } from "./channels";
import type { ModelRoute } from "./types";

afterEach(cleanup);

const models: ModelRoute[] = [
  { id: "Claude", protocol: "claude" }, { id: "GPT", protocol: "responses" },
  ...Array.from({ length: 60 }, (_, i) => ({ id: "alias-" + i, protocol: "chat" as const })),
];
const preset = { ...createChannel("gateway", []), catalog: { kind: "gateway" as const, models },
  conversation: { ...defaultConversation(), modelId: "GPT", reasoningEffort: "high", serviceTier: "priority" as const } };
const directory = createModelDirectory({ schemaVersion: 2, activeChannelId: "a", channels: [
  { ...preset, id: "a", name: "A" }, { ...preset, id: "b", name: "B" },
] });

describe("ModelQuickPicker", () => {
  it("lists saved routes immediately, without filters or effort, and closes on choice", () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<ModelQuickPicker settings={directory.defaultModel} loadModels={directory.choices}
      onChange={onChange} onClose={onClose} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/推理强度|high/)).toBeNull();
    expect(screen.getByText("GPT")).toBeTruthy();
    fireEvent.click(screen.getByText("Claude"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      modelId: "xz-a/Claude", reasoningEffort: null, serviceTier: "default",
    }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("restricts an existing thread to its protocol on the active station and retains saved preferences", () => {
    const onChange = vi.fn();
    render(<ModelQuickPicker settings={directory.defaultModel} loadModels={directory.choices}
      protocol="responses" onChange={onChange} onClose={vi.fn()} />);
    expect(screen.queryByText("Claude")).toBeNull();
    expect(screen.getAllByText("GPT")).toHaveLength(1);
    expect(screen.queryByText("B")).toBeNull();
    expect(screen.queryByText(/#\d|xz-/)).toBeNull();
    fireEvent.click(screen.getByText("GPT"));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      modelId: "xz-a/GPT", reasoningEffort: "high", serviceTier: "priority",
    }));
  });

  it("allows keyboard access to long lists and keeps follow available with no routes", () => {
    const select = vi.fn();
    const props = { settings: directory.defaultModel, onChange: vi.fn(), onClose: vi.fn() };
    const view = render(<ModelQuickPicker {...props} loadModels={directory.choices} protocol="chat" />);
    fireEvent.click(screen.getByText("显示更多模型"));
    fireEvent.click(screen.getByText("alias-59"));
    expect(props.onChange).toHaveBeenCalledWith(expect.objectContaining({ modelId: "xz-a/alias-59" }));
    view.rerender(<ModelQuickPicker {...props} loadModels={() => []} followMain={{ scope: "侧聊", active: false, select }} />);
    fireEvent.click(screen.getByText("跟随主对话"));
    expect(select).toHaveBeenCalledOnce();
  });
});
