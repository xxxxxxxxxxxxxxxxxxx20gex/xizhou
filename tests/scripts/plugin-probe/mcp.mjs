import { mcpResponse } from "./mcp-response.mjs";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

function record(method, protocolVersion) {
  appendFileSync(process.argv[2], JSON.stringify({ pid: process.pid, method, protocolVersion }) + "\n");
}
if (process.argv[3] === "check fields" && (process.env.XIZHOU_TEST !== "sample"
  || process.env.MCP_FIXTURE_VALUE !== "fixture-only"
  || process.cwd() !== process.argv[4])) process.exit(1);
record("start");
const lines = createInterface({ input: process.stdin });
lines.on("close", () => record("close"));
lines.on("line", (line) => {
  const message = JSON.parse(line);
  record(message.method, message.params?.protocolVersion ?? message.params?._meta?.["io.modelcontextprotocol/protocolVersion"]);
  if (message.id != null) console.log(JSON.stringify(mcpResponse(message, process.argv[5] === "modern")));
});
