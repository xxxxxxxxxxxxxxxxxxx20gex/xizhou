import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fixture } from "../bridge-fixtures.mjs";

const runtime = resolve(import.meta.dirname, "../../../src-tauri/binaries/codex-x86_64-pc-windows-msvc.exe");

export async function isolated(run, executable = runtime) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, "xizhou-plugins-"));
  const home = join(root, "runtime");
  const cwd = join(root, "project");
  const requests = [];
  const probeKey = randomUUID();
  let respond, responseError;
  let responseSequence = 0;
  const toolCalls = [];
  let hold;
  function holdNext() {
    assert(!hold);
    const reached = Promise.withResolvers();
    const release = Promise.withResolvers();
    const timer = setTimeout(() => {
      reached.reject(new Error("No request arrived during hold"));
      release.resolve();
    }, 12000);
    hold = async () => {
      reached.resolve();
      await release.promise;
    };
    return { reached: reached.promise, release() { clearTimeout(timer); release.resolve(); } };
  }
  const gateway = createServer(async (req, res) => {
    if (req.url !== "/v1/responses") { req.resume(); res.writeHead(404).end(); return; }
    if (respond && req.headers.authorization !== "Bearer " + probeKey) { req.resume(); res.writeHead(403).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const payload = JSON.parse(body);
    requests.push({ payload, bytes: body.length, time: performance.now() });
    if (hold) {
      const wait = hold;
      hold = undefined;
      await wait();
      if (res.destroyed) return;
    }
    const id = "local-" + ++responseSequence;
    if (respond) {
      try {
        const stream = await respond(payload, id);
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(stream);
      } catch (error) {
        res.writeHead(400).end("Probe stopped");
        responseError = error;
      }
      return;
    }
    const call = toolCalls.shift();
    if (call) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(fixture("responses", id, true, call.name, call.args));
      return;
    }
    const item = { id: id + "-msg", type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: "Probe answer." }] };
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const event of [
      { type: "response.created", response: { id, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response: { id, status: "completed", output: [item] } },
    ]) res.write("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
    res.end();
  });
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.stdin.end();
    const timeout = setTimeout(() => child.kill(), 3000);
    try { await exited; } finally { clearTimeout(timeout); }
  }

  async function launch() {
    await stop();
    const args = [
      "features.code_mode_host=true", "features.background_paginated_rollout_migration=true",
      "features.prefer_mxc=true", 'model="gpt-6-sol"', 'model_provider="probe"',
      'model_providers.probe.name="Local probe"', 'model_providers.probe.wire_api="responses"',
      'model_providers.probe.base_url="http://127.0.0.1:' + gateway.address().port + '/v1"',
      'model_providers.probe.env_key="OPENAI_API_KEY"', "model_providers.probe.requires_openai_auth=false",
      "model_providers.probe.request_max_retries=0", "model_providers.probe.stream_max_retries=0",
    ];
    const env = { CODEX_HOME: home, OPENAI_API_KEY: probeKey, USERPROFILE: root, TEMP: root, TMP: root };
    env.MCP_FIXTURE_VALUE = "fixture-only";
    for (const key of ["SystemRoot", "Path", "ComSpec", "PATHEXT", "ProgramFiles"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    const server = spawn(executable, ["app-server", "--stdio", ...args.flatMap((arg) => ["-c", arg])], {
      cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
    });
    child = server;
    return server;
  }

  async function connect(onEvent, handlers = {}) {
    const server = await launch();
    respond = handlers.respond;
    responseError = undefined;
    const pending = new Map();
    const completed = new Map();
    let seq = 0;
    const send = (message) => server.stdin.write(JSON.stringify(message) + "\n");
    createInterface({ input: server.stdout }).on("line", (line) => {
      const msg = JSON.parse(line);
      if (msg.method) {
        onEvent?.(msg);
        if (msg.method === "turn/completed") completed.set(msg.params.turn.id, msg.params.turn);
        if (msg.method === "item/tool/call" && handlers.tool) {
          send({ id: msg.id, result: handlers.tool(msg.params) });
        } else if (msg.id != null) send({ id: msg.id, error: { code: -32601, message: "No interactive approvals" } });
        return;
      }
      const waiter = pending.get(msg.id);
      if (!waiter) return;
      pending.delete(msg.id);
      clearTimeout(waiter.timer);
      if (msg.error) waiter.reject(new Error(waiter.method + ": " + msg.error.message));
      else waiter.resolve(msg.result);
    });
    function fail(error) {
      for (const w of pending.values()) { clearTimeout(w.timer); w.reject(error); }
      pending.clear();
    }
    server.on("error", fail);
    server.stdin.on("error", fail);
    server.on("exit", () => fail(new Error("Core exited early")));
    function rpc(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error("Timeout: " + method)); }, 15000);
        pending.set(id, { method, resolve, reject, timer });
        send({ id, method, params });
      });
    }
    await rpc("initialize", {
      clientInfo: { name: "xizhou", version: "0.5.0" },
      capabilities: { experimentalApi: true, requestAttestation: false },
    });
    send({ method: "initialized" });
    async function start(params = {}) {
      const { thread, disabledPluginIds } = await rpc("thread/start", { cwd, approvalPolicy: "never", sandbox: "read-only", ...params });
      assert(Array.isArray(disabledPluginIds), "thread/start must report exclusions");
      return thread.id;
    }
    async function finish(turnId, timeoutMs = 12000) {
      const deadline = performance.now() + timeoutMs;
      while (performance.now() < deadline) {
        if (responseError) throw responseError;
        const done = completed.get(turnId);
        if (done) {
          completed.delete(turnId);
          return done;
        }
        await delay(40);
      }
      throw new Error("Timeout waiting for local turn");
    }
    async function turn(threadId, extra = [], options = {}) {
      const before = requests.length;
      const input = [{ type: "text", text: "Local probe.", text_elements: [] }, ...extra];
      const { turn: started } = await rpc("turn/start", { threadId, input, ...options });
      const done = await finish(started.id);
      assert.equal(done.status, "completed", done.error?.message);
      assert.equal(requests.length, before + 1);
      return requests[before];
    }
    async function disconnect() {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    return { rpc, start, turn, finish, disconnect, pid: server.pid };
  }

  try {
    await mkdir(home);
    await mkdir(cwd);
    gateway.listen(0, "127.0.0.1");
    await once(gateway, "listening");
    await run({ cwd, home, connect, launch, stop, holdNext, requests, toolCalls });
  } finally {
    await stop();
    gateway.closeAllConnections();
    gateway.close();
    assert.equal(dirname(root), parent);
    assert(basename(root).startsWith("xizhou-plugins-") && await realpath(root) === root);
    await rm(root, { recursive: true, maxRetries: 5, retryDelay: 250 });
  }
}
