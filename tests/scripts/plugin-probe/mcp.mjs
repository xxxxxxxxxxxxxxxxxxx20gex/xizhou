import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

function record(method) {
  appendFileSync(process.argv[2], JSON.stringify({ pid: process.pid, method }) + "\n");
}
record("start");
const lines = createInterface({ input: process.stdin });
lines.on("close", () => record("close"));
lines.on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  record(method);
  if (id == null) return;
  let result;
  switch (method) {
    case "initialize":
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: "probe-proof", version: "1.0.0" } };
      break;
    case "tools/list":
      result = { tools: [{ name: "ping", description: "MCP_LABEL_987", inputSchema: { type: "object", properties: {} } }] };
      break;
    case "tools/call":
      result = { content: [{ type: "text", text: "MCP_RESULT_987" }] };
      break;
    case "ping":
      result = {};
  }
  console.log(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : {
    error: { code: -32601, message: "Unsupported fixture method" },
  }) }));
});
