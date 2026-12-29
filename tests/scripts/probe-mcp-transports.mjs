import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isolated } from "./plugin-probe/runtime.mjs";
import { mcpResponse } from "./plugin-probe/mcp-response.mjs";

const modernVersion = "2026-07-28";
const legacyVersion = "2025-06-18";

for (const mode of ["default", "legacy", "modern", "fallback"]) {
  await isolated(ctx => probe(ctx, mode), process.argv[2]);
}
await isolated(probeStartup, process.argv[2]);

async function probeStartup({ cwd, connect }) {
  const names = ["demo", "second", "disabled"];
  const servers = {};
  for (const name of names) {
    const log = join(cwd, name + ".jsonl");
    await writeFile(log, "");
    servers[name] = { command: process.execPath, args: [join(import.meta.dirname, "plugin-probe/mcp.mjs"), log],
      enabled: name !== "disabled" };
  }
  const counts = method => Promise.all(names.map(async name => {
    const log = await readFile(join(cwd, name + ".jsonl"), "utf8");
    return log.split("\n").filter(line => line && JSON.parse(line).method === method).length;
  }));
  const setup = await connect();
  await setup.rpc("config/batchWrite", { edits: [{ keyPath: "mcp_servers", value: servers, mergeStrategy: "replace" }] });

  // Keep the same Core process across threads so they share a usable tool catalog.
  const { rpc, start, turn } = await connect();
  const readConfig = () => rpc("config/read", { includeLayers: false, cwd });
  const { config } = await readConfig();
  assert.deepEqual(names.map(name => config.mcp_servers[name].enabled), [true, true, false]);
  assert.deepEqual(await counts("start"), [0, 0, 0]);
  await turn(await start());
  for (let i = 0; i < 100 && (await counts("tools/list")).slice(0, 2).includes(0); i++) await delay(50);
  assert.deepEqual(await counts("tools/list"), [1, 1, 0]);
  assert.deepEqual(await counts("tools/call"), [0, 0, 0]);

  const threadId = await start();
  await turn(threadId);
  await readConfig();
  assert.deepEqual(await counts("start"), [1, 1, 0]);
  const result = await rpc("mcpServer/tool/call", { threadId, server: "demo", tool: "ping", arguments: {} });
  assert.match(JSON.stringify(result), /MCP_RESULT_987/);
  assert.deepEqual(await counts("tools/call"), [1, 0, 0]);
  assert.deepEqual(await counts("start"), [2, 1, 0]);

  const details = await rpc("mcpServerStatus/list", { threadId: await start(), detail: "full", serverName: "second" });
  assert.deepEqual(details.data.map(row => row.name), ["second"]);
  const before = await counts("start");
  assert.equal(before[0], 2);
  assert.equal(before[2], 0);
  await rpc("mcpServerStatus/list", { threadId: await start(), detail: "toolsAndAuthOnly" });
  const after = await counts("start");
  assert.equal(after[2], 0);
  console.log("STDIO startup: cold 2, warm turn + config 0, tool 1, named lookup", before[1] - 1,
    "bulk lookup", after[0] + after[1] - before[0] - before[1]);
}

async function probe({ cwd, home, connect }, mode) {
  const experimental = mode === "modern" || mode === "fallback";
  const supportsDiscovery = mode === "default" || mode === "modern";
  if (experimental) await writeFile(join(home, "config.toml"), "[features]\nmcp_2026_07_28 = true\n");
  const http = [];
  const server = createServer(async (req, res) => {
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    if (req.headers["x-check"] !== "sample" || req.headers["x-from-env"] !== "fixture-only"
      || req.headers.authorization !== "Bearer fixture-only") { res.writeHead(400).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const message = JSON.parse(Buffer.concat(chunks));
    http.push({ method: message.method, header: req.headers["mcp-protocol-version"],
      protocolVersion: message.params?.protocolVersion ?? message.params?._meta?.["io.modelcontextprotocol/protocolVersion"] });
    if (message.id == null) { res.writeHead(202).end(); return; }
    const reply = mcpResponse(message, supportsDiscovery);
    res.writeHead(reply.error ? 400 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { rpc } = await connect();
    const configs = {
      remote: { url: "http://127.0.0.1:" + server.address().port + "/mcp",
        bearer_token_env_var: "MCP_FIXTURE_VALUE", http_headers: { "X-Check": "sample" }, env_http_headers: { "X-From-Env": "MCP_FIXTURE_VALUE" } },
      local: { command: process.execPath, args: [join(import.meta.dirname, "plugin-probe/mcp.mjs"), join(cwd, "events.jsonl"), "check fields", dirname(cwd), supportsDiscovery ? "modern" : "legacy"],
        env: { XIZHOU_TEST: "sample", ...(experimental ? { CODEX_MCP_PROTOCOL_VERSION: modernVersion } : {}) }, env_vars: ["MCP_FIXTURE_VALUE"], cwd: dirname(cwd) },
    };
    await rpc("config/batchWrite", { edits: Object.entries(configs).map(([name, value]) =>
      ({ keyPath: "mcp_servers." + name, value, mergeStrategy: "replace" })) });
    const { layers } = await rpc("config/read", { includeLayers: true });
    const stored = layers.find(layer => layer.name.type === "user" && !layer.name.profile);
    for (const [name, value] of Object.entries(configs)) {
      assert.deepEqual(stored.config.mcp_servers[name], value);
    }
    const { data } = await rpc("mcpServerStatus/list", { detail: "full" });
    const stdio = (await readFile(join(cwd, "events.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
    const versions = {};
    for (const [name, events] of Object.entries({ local: stdio, remote: http })) {
      const discovery = events.findIndex(e => e.method === "server/discover");
      const init = events.findIndex(e => e.method === "initialize");
      const tools = events.findIndex(e => e.method === "tools/list");
      assert(data.some(row => row.name === name && row.tools.ping), mode + " " + name + ": " + JSON.stringify(events));
      const canDiscover = experimental || name === "local";
      if (canDiscover) assert.equal(events[discovery]?.protocolVersion, modernVersion);
      else assert.equal(discovery, -1);
      if (canDiscover && supportsDiscovery) {
        assert.equal(init, -1);
        assert(tools > discovery);
        assert.equal(events[tools].protocolVersion, modernVersion);
        versions[name] = events[tools].protocolVersion;
      } else {
        assert(init > discovery && tools > init);
        assert.equal(events[init].protocolVersion, legacyVersion);
        versions[name] = events[init].protocolVersion;
      }
      if (name === "remote") assert.equal(events[tools].header, versions[name]);
    }
    console.log(mode, "STDIO", versions.local, "Streamable HTTP", versions.remote, "config + tools/list passed");
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
