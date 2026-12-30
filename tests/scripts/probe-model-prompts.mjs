import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { buildHostInstructions } from "../../src/features/runtime/hostInstructions.ts";
import { fixture } from "./bridge-fixtures.mjs";
import { isolated } from "./plugin-probe/runtime.mjs";
import { checkBoard } from "./agent-behavior/run.mjs";

// Run via catalog::tests::verify_outgoing_prompts so the fixture uses the actual Rust catalog.
const catalog = process.argv[2];
const { models: catalogModels } = JSON.parse(await readFile(catalog, "utf8"));
const developerInstructions = buildHostInstructions("FIXTURE_CUSTOM_INSTRUCTION");
const unknown = "xz-site/other/unknown";
const start = (client, model) => client.start({ model, developerInstructions, ephemeral: true });
const base = payload => payload.input.flatMap(item => item.content ?? []).find(item => item.text)?.text;

// Replay the exact Core requests through the packaged translator. Inspect only synthetic data.
async function checkTranslation(request, desktop) {
  const models = [
    { id: "demo-chat", protocol: "chat" },
    { id: "claude-opus-5-6", protocol: "claude" },
    { id: "models/gemini-3.1-pro-preview", protocol: "gemini" },
  ];
  const received = [];
  const upstream = createServer(async (req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) raw += chunk;
    received.push({ url: req.url, body: JSON.parse(raw) });
    res.writeHead(200, { "content-type": "text/event-stream" });
    const protocol = req.url === "/v1/messages" ? "claude" : req.url === "/v1/chat/completions" ? "chat" : "gemini";
    res.end(fixture(protocol, "prompt", false));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const token = randomBytes(32).toString("hex");
  const bridge = spawn(join(import.meta.dirname, "../../src-tauri/binaries/xizhou-bridge-x86_64-pc-windows-msvc.exe"), [], {
    windowsHide: true, env: { SystemRoot: process.env.SystemRoot }, stdio: ["pipe", "pipe", "ignore"],
  });
  const exit = once(bridge, "exit");
  try {
    const baseUrl = "http://127.0.0.1:" + upstream.address().port + "/v1";
    const channels = [{ prefix: "xz-site/", baseUrl, key: "local-only",
      models: models.map(m => ({ ...m, protocols: [m.protocol] })) }];
    bridge.stdin.write(JSON.stringify({ token, channels }) + "\n");
    const [ready] = await once(createInterface({ input: bridge.stdout }), "line", { signal: AbortSignal.timeout(5000) });
    const endpoint = "http://127.0.0.1:" + JSON.parse(ready).port + "/v1/responses";
    for (const { id, protocol } of models) {
      const { payload } = await request(`xz-site.${protocol}/${id}`);
      assert.equal(base(payload), desktop);
      const result = await fetch(endpoint, { method: "POST", signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(payload) });
      assert.equal(result.status, 200);
      const stream = await result.text();
      assert.match(stream, /ok-prompt/);
      assert.match(stream, /response\.completed/);
      assert.equal(received.length, 1);
      const { url, body } = received.pop();
      const routes = { chat: "/v1/chat/completions", claude: "/v1/messages", gemini: "/v1beta/" + id + ":streamGenerateContent?alt=sse" };
      assert.equal(url, routes[protocol]);
      if (protocol !== "gemini") assert.equal(body.model, id);
      const messages = protocol === "chat" ? body.messages.filter(m => m.role !== "developer") : body.messages ?? body.contents;
      const systemParts = protocol === "chat"
        ? body.messages.filter(m => m.role === "developer").flatMap(m => m.content)
        : body.system ?? body.systemInstruction.parts;
      const system = systemParts.map(p => typeof p === "string" ? p : p.text).join("\n");
      const conversation = JSON.stringify(messages);
      assert(system.includes(developerInstructions));
      for (const marker of [desktop, "<xizhou_host_context>", "FIXTURE_CUSTOM_INSTRUCTION", "<permissions instructions>"]) {
        assert.equal(system.split(marker).length - 1, 1);
        assert(!conversation.includes(JSON.stringify(marker).slice(1, -1)));
      }
      assert.doesNotMatch(system, /running in the Codex CLI|based on GPT-|Local probe\./);
      assert(messages.some(m => m.role === "user" && JSON.stringify(m).includes("Local probe.")));
      assert.match(JSON.stringify(body.tools), /"name":"exec_command"/);
      console.log(protocol, "system, user message, tools and stream verified");
    }
  } finally {
    bridge.stdin.end();
    const timeout = setTimeout(() => bridge.kill(), 2000);
    upstream.closeAllConnections();
    upstream.close();
    try { await exit; } finally { clearTimeout(timeout); }
  }
}

await isolated(async ({ home, connect }) => {
  let client = await connect();
  const before = await client.turn(await start(client, unknown), [], { model: unknown });
  const bundled = await client.turn(await start(client, "gpt-6-sol"), [], { model: "gpt-6-sol" });
  const current = catalogModels.find(m => m.slug.startsWith("gpt-") && m.visibility === "list")?.slug;
  assert(current, "Expected a visible native GPT model in the bundled catalog");
  const original = await client.turn(await start(client, current), [], { model: current });
  await client.disconnect();
  await writeFile(join(home, "config.toml"), "model_catalog_json=" + JSON.stringify(catalog) + "\n[features]\napi_key_model_discovery=false\n");
  client = await connect();
  const visible = await client.rpc("model/list", { limit: 100 });
  assert(!visible.data.some(m => m.model.startsWith("xz-site")));

  async function request(model, threadId) {
    const result = await client.turn(threadId ?? await start(client, model), [], { model });
    const body = JSON.stringify(result.payload.input);
    assert.equal(result.payload.model, model);
    assert.equal(body.split("<xizhou_host_context>").length - 1, 1);
    assert.equal(body.split("FIXTURE_CUSTOM_INSTRUCTION").length - 1, 1);
    assert(body.includes("<permissions instructions>"));
    assert(!body.includes("running in the Codex CLI"));
    return result;
  }

  const thread = await client.start({ model: unknown, developerInstructions });
  const first = await request(unknown, thread);
  assert.match(base(first.payload), /shared desktop workspace/);
  assert.deepEqual(first.payload.tools, before.payload.tools);
  assert(first.bytes < before.bytes);
  await checkTranslation(request, base(first.payload));
  const direct = await request("other/unknown");
  assert.deepEqual(direct.payload.tools, first.payload.tools);
  await request(unknown, thread);
  const { thread: parent } = await client.rpc("thread/read", { threadId: thread, includeTurns: true });
  const { thread: side } = await client.rpc("thread/fork", {
    threadId: thread, lastTurnId: parent.turns.at(-1).id, model: unknown, developerInstructions,
    permissions: ":read-only", approvalPolicy: "never", ephemeral: true, excludeTurns: true,
  });
  await request(unknown, side.id);
  for (const model of ["deepseek-flash", "deepseek-v4-pro"]) {
    const { payload } = await request(model);
    assert(!JSON.stringify(payload.input).includes("based on GPT-5"));
  }
  const native = base((await request("gpt-6-sol")).payload);
  assert(native && native !== base(first.payload));
  assert.equal(native, base(bundled.payload));
  const { payload: merged } = await request(current);
  assert.equal(base(merged), base(original.payload), "Native instructions changed");
  const tools = payload => payload.tools ?? payload.input.find(item => item.type === "additional_tools")?.tools;
  assert(tools(merged)?.length);
  assert.deepEqual(tools(merged), tools(original.payload));
  console.log(current, "native template and tool definitions unchanged");
  for (const protocol of ["responses", "chat"]) {
    const model = "xz-site." + protocol + "/gpt-6-sol";
    assert.equal(base((await request(model)).payload), native);
  }
  const switched = await request("xz-site.responses/gpt-6-sol", thread);
  assert(switched.payload.input.some(item => item.role === "developer" && item.content?.some?.(part => part.text?.includes(native))));
  await client.disconnect();
  client = await connect();
  await client.rpc("thread/resume", { threadId: thread, excludeTurns: true });
  const resumed = await request("xz-site.responses/gpt-6-sol", thread);
  assert(resumed.payload.input.some(item => item.role === "assistant" && item.content.some(p => p.text === "Probe answer.")));
  assert(resumed.payload.input.some(item => item.content?.some?.(part => part.text?.includes(native))));
  console.log("Unknown model first request, bytes", before.bytes, "->", first.bytes);
});

await checkBoard(catalog, unknown);
