// @vitest-environment happy-dom

import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { enabledMcpServers, type EnabledMcpList } from "../extensions/mcpConfig";
import { packageId, scopeKey, writeRule } from "../extensions/pluginPolicy";
import { useExtensions } from "../extensions/useExtensions";
import type { AppServerClient } from "../runtime/appServerClient";
import { ExtensionClient } from "../runtime/extensionClient";
import { McpCommandList } from "./McpCommandList";

const home = "C:/demo";
const cwd = "C:/project";
const pkg = (name: string) => ({
  name, version: "1", source: "local", digest: "", skills: [], resources: 0, mcpServers: [name + "-tools"],
});

afterEach(() => { cleanup(); localStorage.clear(); });

it("reads just the effective project config and filters services by registration and thread policy", async () => {
  const request = vi.fn().mockResolvedValue({ config: {
    mcp_servers: {
      docs: { url: "https://example.com/mcp" }, local: { command: "node" },
      off: { command: "disabled", enabled: false }, none: { command: "node", enabled_tools: [] },
      denied: { command: "node", enabled_tools: ["read"], disabled_tools: ["read"] },
    },
    plugins: { [packageId("design")]: { enabled: true }, [packageId("dev")]: { enabled: true } },
  } });
  const extensions = new ExtensionClient(request);
  extensions.setPackages({ Ok: [pkg("design"), pkg("dev"), pkg("unregistered")] });
  writeRule(home, "design", scopeKey({ cwd }), "off");
  writeRule(home, "design", scopeKey({ threadId: "t" }), "auto");
  writeRule(home, "dev", scopeKey({ threadId: "t" }), "off");
  const client = { extensions } as AppServerClient;
  const { result } = renderHook(() => useExtensions(async () => client, cwd));
  render(<McpCommandList home={home} revision={0} threadId="t" load={result.current.listEnabledMcp} />);
  const rows = await screen.findAllByRole("listitem");
  expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(["design-tools", "docs", "local"]);
  expect(rows[0].textContent).toContain("插件 · design");
  expect(rows[0].textContent).toContain("按需");
  expect(rows[1].textContent).toContain("流式 HTTP");
  expect(rows[2].textContent).toContain("本地命令");
  expect(screen.queryByRole("button")).toBeNull();
  expect(request.mock.calls).toEqual([["config/read", { includeLayers: false, cwd }]]);
});

it("keeps independent services visible when package rules cannot be read", async () => {
  writeRule(home, "design", "global", "off");
  localStorage.setItem(localStorage.key(0)!, "{");
  const config = { mcp_servers: { docs: { command: "node" } }, plugins: { [packageId("design")]: { enabled: true } } };
  const load = async () => enabledMcpServers(config, [pkg("design")], home, { cwd });
  render(<McpCommandList home={home} revision={0} load={load} />);
  expect((await screen.findByRole("alert")).textContent).toContain("插件选择设置损坏");
  expect(screen.getByText("docs")).toBeTruthy();
  expect(screen.queryByText("design-tools")).toBeNull();
});

it("ignores stale results and distinguishes an empty list from a read failure", async () => {
  let finish!: (list: EnabledMcpList) => void;
  const first = new Promise<EnabledMcpList>(resolve => { finish = resolve; });
  const load = vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce({ servers: [] })
    .mockRejectedValueOnce(Error("读取配置失败"));
  const view = render(<McpCommandList home={home} threadId="a" revision={0} load={load} />);
  view.rerender(<McpCommandList home={home} threadId="b" revision={0} load={load} />);
  await screen.findByText("暂无可用的 MCP 服务");
  await act(async () => finish({ servers: [{ name: "old", mode: "enabled", source: "本地命令" }] }));
  expect(screen.queryByText("old")).toBeNull();
  view.rerender(<McpCommandList home={home} threadId="b" revision={1} load={load} />);
  expect((await screen.findByRole("alert")).textContent).toBe("读取配置失败");
  expect(screen.queryByRole("status")).toBeNull();
});
