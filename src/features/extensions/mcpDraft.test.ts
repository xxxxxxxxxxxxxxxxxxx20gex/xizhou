import { describe, expect, it } from "vitest";
import { bearerEnv } from "./mcpConfig";
import { buildMcpConfig, mcpDraft } from "./mcpDraft";

const url = "https://example.com/mcp";

describe("MCP connection settings", () => {
  it("retains the credential reference when left blank and protects it across origins", () => {
    const config = { url, bearer_token_env_var: bearerEnv("docs"), enabled: false, disabled_tools: ["other"] };
    const draft = mcpDraft("docs", config);
    expect(draft.auth).toBe("vault");
    expect(buildMcpConfig(draft, config, false)).toEqual(config);
    draft.url = "https://other.example/mcp";
    expect(() => buildMcpConfig(draft, config, false)).toThrow("移除");
    // The current Core still has the previous token in its environment until restart.
    expect(() => buildMcpConfig(draft, config, true)).toThrow("移除");
    draft.auth = "none";
    expect(buildMcpConfig(draft, config, false)).toEqual({ url: draft.url, enabled: false, disabled_tools: ["other"] });
  });

  it("preserves an existing sensitive field without rendering its literal value", () => {
    const original = { url, http_headers: { Authorization: "fixture", "X-Org": "a" } };
    const draft = mcpDraft("docs", original);
    expect(JSON.stringify(draft)).not.toContain("fixture");
    expect(buildMcpConfig(draft, original, false)).toEqual(original);
    draft.rows.http_headers = [];
    expect(buildMcpConfig(draft, original, false)).toEqual({ url });
  });

  it("drops transport-specific fields on conversion and preserves unknown options", () => {
    const original = { url, http_headers: { "X-Org": "qa" }, env_http_headers: { "X-Other": "NAME" },
      bearer_token_env_var: "TOOLS_TOKEN", scopes: ["read"], auth: "oauth", tool_timeout_sec: 10 };
    const draft = mcpDraft("demo", original);
    draft.transport = "stdio";
    draft.command = "node";
    const local = buildMcpConfig(draft, original, false);
    expect(local).toEqual({ command: "node", args: [], env_vars: [], tool_timeout_sec: 10 });
    const next = mcpDraft("demo", { ...local, cwd: "D:/work", env: { MODE: "qa" } });
    next.transport = "http";
    next.url = url;
    expect(buildMcpConfig(next, local, false)).toEqual({ url, tool_timeout_sec: 10 });
  });

  it.each(["OPENAI_API_KEY", "xizhou_key_channel_a", "XIZHOU_KEY_COMPAT", "cs_mcp_6162", "bad name", "123"])("rejects invalid or reserved variable %s", value => {
    const draft = mcpDraft("docs", { url, bearer_token_env_var: value });
    expect(() => buildMcpConfig(draft, {}, false)).toThrow("变量");
    draft.auth = "none";
    draft.rows.env_http_headers = [{ key: "X-Org", value }];
    expect(() => buildMcpConfig(draft, {}, false)).toThrow("变量");
    draft.transport = "stdio";
    draft.command = "node";
    draft.rows.env_vars = [{ key: "", value }];
    expect(() => buildMcpConfig(draft, {}, false)).toThrow("变量");
  });

  it("validates overlapping headers, malformed rows and auth collisions", () => {
    const draft = mcpDraft("docs", { url });
    draft.rows.env_http_headers = [{ key: "X-PROJECT", value: "PROJECT" }];
    for (const key of ["x-project", "Bad Key", "Cookie", "X-Api-Key", ""]) {
      draft.rows.http_headers = [{ key, value: "sample" }];
      expect(() => buildMcpConfig(draft, {}, false)).toThrow();
    }
    draft.rows.http_headers = [{ key: "X-Test", value: "x\ny" }];
    expect(() => buildMcpConfig(draft, {}, false)).toThrow("换行");
    draft.rows.http_headers = [];
    draft.rows.env_http_headers = [{ key: "Authorization", value: "EXTRA" }];
    draft.auth = "variable";
    draft.bearer = "TOOLS_TOKEN";
    expect(() => buildMcpConfig(draft, {}, false)).toThrow("重复");
  });

  it("preserves structured variables and refuses to flatten unsupported records", () => {
    const original = { command: "example", args: ["", "--a", "a b"], env_vars: [{ name: "ITEM", source: "remote" }] };
    expect(buildMcpConfig(mcpDraft("demo", original), original, false)).toEqual(original);
    expect(() => mcpDraft("demo", { ...original, env_vars: [{ name: "X", source: "other" }] })).toThrow("无法编辑");
  });
});
