export function mcpResponse({ id, method, params }, modern) {
  let result;
  switch (method) {
    case "server/discover":
      if (modern) result = {
        resultType: "complete", ttlMs: 0, cacheScope: "private", supportedVersions: ["2026-07-28"], capabilities: { tools: {} },
        _meta: { "io.modelcontextprotocol/serverInfo": { name: "probe-proof", version: "1.0.0" } },
      };
      break;
    case "initialize":
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: "probe-proof", version: "1.0.0" } };
      break;
    case "tools/list":
      result = { ...(modern ? { resultType: "complete", ttlMs: 0, cacheScope: "private" } : {}), tools: [{ name: "ping", description: "MCP_LABEL_987", inputSchema: { type: "object", properties: {} } }] };
      break;
    case "tools/call":
      result = { content: [{ type: "text", text: "MCP_RESULT_987" }] };
      break;
    case "ping":
      result = {};
  }
  return { jsonrpc: "2.0", id, ...(result ? { result } : {
    error: { code: -32601, message: "Unsupported fixture method" },
  }) };
}
