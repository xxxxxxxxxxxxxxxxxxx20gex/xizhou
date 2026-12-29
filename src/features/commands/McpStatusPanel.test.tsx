// @vitest-environment happy-dom

import { openUrl } from "@tauri-apps/plugin-opener";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { McpStatusPanel } from "./McpStatusPanel";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));

afterEach(cleanup);

const management = {
  workspace: { active: true, query: "", source: "个人" as const, onAdded: vi.fn(), onSource: vi.fn(), onFormChange: vi.fn() },
  revision: 0, onChanged: vi.fn(), readConfig: async () => ({ version: "1", servers: {} }), writeConfig: vi.fn(),
};

function refresh() {
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
}

describe("McpStatusPanel", () => {
  it("resolves the unique environment of a declared plugin and keeps its identity for resource reads", async () => {
    const declaration = { name: "proof", pluginId: "sample@xizhou-local" };
    const resource = { name: "guide", uri: "docs://guide" };
    const local = { ...declaration, environmentId: "local", authStatus: "unsupported", runtimeStatus: null,
      tools: {}, resources: [resource] };
    const loadServers = vi.fn().mockResolvedValueOnce([{ ...local, pluginId: null }, local])
      .mockResolvedValueOnce([local, { ...local, environmentId: "other" }]);
    const readResource = vi.fn(async () => []);
    render(<McpStatusPanel {...management} loadServers={loadServers} loginServer={vi.fn()} reloadServers={vi.fn()}
      readResource={readResource} writeConfig={vi.fn()}
      readConfig={async () => ({ version: "1", servers: {}, declarations: [declaration] })} />);
    const summary = await screen.findByText("工具与资源");
    fireEvent.click(summary);
    fireEvent.click(await screen.findByText("guide"));
    expect(readResource).toHaveBeenCalledWith("proof", resource.uri, "local");
    expect(screen.getByText("状态未知")).toBeTruthy();
    fireEvent.click(summary);
    await waitFor(() => expect(screen.queryByText("guide")).toBeNull());
    fireEvent.click(summary);
    await screen.findByRole("alert");
    expect(screen.queryByText("guide")).toBeNull();
  });

  it("keeps a configured row's expanded details across unrelated renders but refreshes on a new list", async () => {
    const server = { name: "docs", pluginId: null, runtimeStatus: null, authStatus: "unsupported",
      tools: {}, resources: [{ name: "guide", uri: "docs://guide" }] };
    const loadServers = vi.fn().mockImplementation(async query => query !== "discover" ? [server] : [{ ...server, pluginId: "other@provider" }]);
    const props = { loadServers, loginServer: vi.fn(), reloadServers: vi.fn(), readResource: vi.fn(),
      writeConfig: vi.fn(), readConfig: async () => ({ version: "1", servers: { docs: { command: "node" } } }) };
    const view = render(<McpStatusPanel {...management} {...props} />);
    await screen.findByRole("button", { name: "编辑 docs" });
    expect(loadServers).not.toHaveBeenCalled();
    refresh();
    await screen.findByText("插件 · other · 无需登录");
    fireEvent.click(screen.getAllByText("工具与资源")[0]);
    await screen.findByText("guide");
    view.rerender(<McpStatusPanel {...management} {...props} />);
    expect(loadServers).toHaveBeenCalledTimes(2);
    refresh();
    await waitFor(() => expect(loadServers).toHaveBeenCalledTimes(4));
    expect(screen.getByText("guide")).toBeTruthy();
    view.rerender(<McpStatusPanel {...management} {...props} revision={1} />);
    await screen.findByText("已配置");
    expect(screen.queryByText("guide")).toBeNull();
    expect(loadServers).toHaveBeenCalledTimes(4);
  });

  it("keeps inactive configuration separate from a successful temporary probe and a live session", async () => {
    const server = {
      name: "docs", authStatus: "unsupported" as const, runtimeStatus: null, pluginId: null,
      serverInfo: { name: "docs", title: null, version: "1", description: null, icons: null, websiteUrl: null },
      serverCapabilities: null, httpOrigin: null, tools: {}, toolListMeta: null, toolsError: null,
      resourceTemplates: [], resources: [{ name: "guide", uri: "docs://guide" }],
    };
    const loadServers = vi.fn().mockResolvedValueOnce([server])
      .mockResolvedValue([{ ...server, runtimeStatus: "connected" }]);
    const read = async () => ({ version: "1", servers: { docs: { command: "node" }, off: { enabled: false } },
      declarations: [{ name: "docs", pluginId: null }, { name: "off", pluginId: null }, { name: "tools", pluginId: "code@xizhou-local" }] });
    render(<McpStatusPanel {...management} loadServers={loadServers} loginServer={vi.fn()} reloadServers={vi.fn()}
      readResource={vi.fn()} writeConfig={vi.fn()} readConfig={read} />);
    await screen.findByText("插件 · code");
    expect(screen.getByText("已禁用")).toBeTruthy();
    expect(screen.getAllByText("已配置")).toHaveLength(2);
    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(loadServers).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("工具与资源")[0]);
    await screen.findByText("guide");
    expect(loadServers).toHaveBeenLastCalledWith({ name: "docs", environmentId: undefined });
    expect(screen.queryByText("已连接")).toBeNull();
    expect(screen.getByText("状态未知")).toBeTruthy();
    fireEvent.click(screen.getAllByText("工具与资源")[0]);
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await screen.findByText("已连接");
    expect(loadServers).toHaveBeenCalledWith("discover");
  });

  it("ignores mismatched details and allows reopening after an error", async () => {
    const server = { name: "docs", environmentId: "a", pluginId: "code@xizhou-local", runtimeStatus: "connected",
      authStatus: "unsupported", tools: {}, resources: [] };
    const resource = { name: "guide", uri: "docs://guide" };
    const loadServers = vi.fn().mockResolvedValueOnce([server])
      .mockResolvedValueOnce([{ ...server, pluginId: null, resources: [resource] }])
      .mockResolvedValueOnce([{ ...server, resources: [resource] }]);
    render(<McpStatusPanel {...management} loadServers={loadServers} loginServer={vi.fn()} reloadServers={vi.fn()}
      readResource={vi.fn()} />);
    refresh();
    const toggle = await screen.findByText("工具与资源");
    fireEvent.click(toggle);
    await screen.findByRole("alert");
    expect(loadServers).toHaveBeenLastCalledWith({ name: "docs", environmentId: "a" });
    expect(screen.queryByText("guide")).toBeNull();
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    fireEvent.click(toggle);
    await screen.findByText("guide");
  });

  it("routes same-name registrations to their own environment", async () => {
    const login = vi.fn(async () => "https://example.com/authorize");
    const read = vi.fn(async () => []);
    const servers = ["one", "two"].map(environmentId => ({
      name: "docs", environmentId, authStatus: "notLoggedIn" as const, runtimeStatus: null,
      pluginId: null, serverInfo: null, httpOrigin: null, serverCapabilities: null,
      tools: {}, toolListMeta: null, toolsError: null, resourceTemplates: [],
      resources: [{ name: environmentId, uri: "docs://same" }],
    }));
    render(<McpStatusPanel {...management} loadServers={async () => servers} loginServer={login} reloadServers={vi.fn()} readResource={read} />);
    refresh();
    fireEvent.click((await screen.findAllByText("工具与资源"))[1]);
    fireEvent.click(await screen.findByText("two"));
    await waitFor(() => expect(read).toHaveBeenCalledWith("docs", "docs://same", "two"));
    fireEvent.click(screen.getAllByRole("button", { name: "OAuth 登录" })[0]);
    await waitFor(() => expect(login).toHaveBeenCalledWith("docs", "one"));
  });

  it("keeps the shared row editable once alongside registrations from different environments", async () => {
    const shared = {
      name: "docs", environmentId: null, runtimeStatus: "connected" as const, authStatus: "unsupported" as const,
      pluginId: null, serverInfo: null, httpOrigin: null, serverCapabilities: null,
      tools: {}, toolListMeta: null, toolsError: null, resourceTemplates: [], resources: [],
    };
    const servers = [{ ...shared, environmentId: "first" }, { ...shared, name: "viewer" }, shared,
      { ...shared, environmentId: "second" }];
    render(<McpStatusPanel {...management} loadServers={async () => servers} loginServer={vi.fn()} reloadServers={vi.fn()}
      readResource={vi.fn()} writeConfig={vi.fn()}
      readConfig={async () => ({ version: "1", servers: { docs: { command: "node" } } })} />);
    await screen.findByRole("button", { name: "编辑 docs" });
    refresh();
    await screen.findByText(/环境：second/);
    expect(screen.getAllByText("docs")).toHaveLength(3);
    expect(screen.getByText(/环境：first/)).toBeTruthy();
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "编辑 viewer" })).toBeNull();
  });

  it("starts with one server row, edits on demand, and preserves config on toggle", async () => {
    const write = vi.fn(async () => undefined);
    const read = vi.fn(async () => ({ version: "v1", servers: { browser: { command: "npx", args: ["browser"], enabled: false } } }));
    render(<McpStatusPanel {...management} loadServers={vi.fn(async () => [])} loginServer={vi.fn()} reloadServers={vi.fn()} readResource={vi.fn()}  readConfig={read} writeConfig={write} />);
    expect(await screen.findByText("browser")).toBeTruthy();
    expect(screen.queryByLabelText("服务器名称")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "启用 browser" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith("browser", { command: "npx", args: ["browser"], enabled: true }, "v1"));
    await waitFor(() => expect(screen.getByRole("button", { name: "编辑 browser" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "编辑 browser" }));
    expect(screen.getByLabelText("服务器名称")).toHaveProperty("value", "browser");
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.change(screen.getByLabelText("可执行命令"), { target: { value: "uvx" } });
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => expect(write).toHaveBeenLastCalledWith("browser", expect.objectContaining({ command: "uvx", args: ["browser"] }), "v1"));
    await waitFor(() => expect(screen.queryByLabelText("服务器名称")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "删除 browser" }));
    expect(write).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
    await waitFor(() => expect(write).toHaveBeenLastCalledWith("browser", null, "v1"));
  });

  it("keeps failed edits visible and lets users return to the list", async () => {
    render(<McpStatusPanel {...management} loadServers={vi.fn(async () => [])} loginServer={vi.fn()} reloadServers={vi.fn()} readResource={vi.fn()}  readConfig={vi.fn(async () => ({ version: "v1", servers: {} }))} writeConfig={vi.fn(async () => { throw new Error("保存失败"); })} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "添加服务器" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    fireEvent.change(screen.getByLabelText("服务器名称"), { target: { value: "new-server" } });
    fireEvent.change(screen.getByLabelText("可执行命令"), { target: { value: "npx" } });
    fireEvent.click(screen.getByRole("button", { name: "添加服务器" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "保存失败");
    expect(screen.getByLabelText("可执行命令")).toHaveProperty("value", "npx");
    fireEvent.click(screen.getByRole("button", { name: "返回列表" }));
    expect(screen.queryByLabelText("服务器名称")).toBeNull();
  });
  it("reads resources through app-server and bounds the preview", async () => {
    const readResource = vi.fn(async () => [{
      uri: "docs://large",
      mimeType: "text/plain",
      text: "x".repeat(120_000),
    }]);
    render(
        <McpStatusPanel {...management}
        loadServers={vi.fn(async () => [{
          name: "docs",
          environmentId: null, runtimeStatus: null,
          pluginId: null,
          serverInfo: null,
          httpOrigin: null,
          serverCapabilities: null,
          tools: {},
          toolListMeta: null,
          toolsError: null,
          resources: [{ name: "large", title: "Large docs", uri: "docs://large" }],
          resourceTemplates: [],
          authStatus: "unsupported" as const,
        }])}
        loginServer={vi.fn()}
        reloadServers={vi.fn()}
        readResource={readResource}
     />,
    );

    refresh();
    fireEvent.click(await screen.findByText("工具与资源"));
    fireEvent.click(await screen.findByText("Large docs"));
    await waitFor(() => expect(readResource).toHaveBeenCalledWith("docs", "docs://large", null));
    const preview = screen.getByText((_, element) => (
      element?.tagName === "PRE" && Boolean(element.textContent?.includes("[预览已截断]"))
    ));
    expect(preview.textContent?.length).toBeLessThan(101_000);
  });

  it("rejects an unsafe OAuth URL returned by an MCP server", async () => {
    render(
      <McpStatusPanel {...management}
        loadServers={vi.fn(async () => [{
          name: "unsafe",
          environmentId: null, runtimeStatus: null,
          pluginId: null,
          serverInfo: null,
          httpOrigin: null,
          serverCapabilities: null,
          tools: {},
          toolListMeta: null,
          toolsError: null,
          resources: [],
          resourceTemplates: [],
          authStatus: "notLoggedIn" as const,
        }])}
        loginServer={vi.fn(async () => "javascript:alert(1)")}
        reloadServers={vi.fn()}
        readResource={vi.fn()}
     />,
    );

    refresh();
    fireEvent.click(await screen.findByRole("button", { name: "OAuth 登录" }));
    expect(await screen.findByText("MCP 服务器返回了不安全的 OAuth 地址")).toBeTruthy();
  });

  it("opens a safe OAuth URL with the system opener", async () => {
    render(
      <McpStatusPanel {...management}
        loadServers={vi.fn(async () => [{
          name: "safe",
          environmentId: null, runtimeStatus: null,
          pluginId: null,
          serverInfo: null,
          httpOrigin: null,
          serverCapabilities: null,
          tools: {},
          toolListMeta: null,
          toolsError: null,
          resources: [],
          resourceTemplates: [],
          authStatus: "notLoggedIn" as const,
        }])}
        loginServer={vi.fn(async () => "https://example.com/oauth")}
        reloadServers={vi.fn()}
        readResource={vi.fn()}
     />,
    );

    refresh();
    fireEvent.click(await screen.findByRole("button", { name: "OAuth 登录" }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://example.com/oauth"));
  });
});
