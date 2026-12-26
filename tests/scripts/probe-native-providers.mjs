// Real app-server, isolated home and independent loopback upstreams.
// No installed profile, shell history, model account or external service is used.
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, basename, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { fixture } from "./bridge-fixtures.mjs";

const temp = await realpath(tmpdir());
const cwd = await mkdtemp(join(temp, "xz-provider-check-"));
const binaries = resolve(import.meta.dirname, "../../src-tauri/binaries");
const env = { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, USERPROFILE: cwd, TEMP: cwd, TMP: cwd, CODEX_HOME: cwd };
function run(name, args, extra = {}) {
  return spawn(join(binaries, name + "-x86_64-pc-windows-msvc.exe"), args, {
    windowsHide: true, cwd, env: { ...env, ...extra }, stdio: ["pipe", "pipe", "ignore"],
  });
}

const model = "gpt-mock", compat = "xizhou_compat", legacy = "codex_shell_gateway";
const keys = { XIZHOU_KEY_NATIVE_A: "fixture-a", XIZHOU_KEY_NATIVE_B: "fixture-b",
  XIZHOU_KEY_COMPAT: randomBytes(32).toString("hex"), XIZHOU_KEY_LEGACY: randomBytes(32).toString("hex") };
const requests = new Map(), pending = new Map(), complete = new Map();
const failure = Promise.withResolvers();
const wait = p => Promise.race([p, failure.promise, new Promise((_, reject) => {
  setTimeout(() => reject(new Error("provider probe timeout")), 12000).unref();
})]);
let core, root, dropped, next = 0, calls = 0;
const children = new Set();
const command = "if ($env:XIZHOU_KEY_NATIVE_A -or $env:XIZHOU_KEY_NATIVE_B -or $env:XIZHOU_KEY_COMPAT -or $env:XIZHOU_KEY_LEGACY) { Write-Output visible } else { Write-Output isolated }";
const server = createServer((req, res) => upstream(req, res).catch(error => { res.destroy(); failure.reject(error); }));
async function upstream(req, res) {
  let raw = "";
  req.setEncoding("utf8");
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const input = body.input ?? body.messages;
  const tag = /probe-(\d+)/.exec(JSON.stringify(input.findLast(m => m.role === "user")))?.[1];
  const wanted = requests.get(tag);
  assert.ok(wanted, "unexpected request or automatic retry");
  const chat = wanted === "c";
  assert.equal(req.url, chat ? "/c/v1/chat/completions" : "/" + wanted + "/v1/responses");
  assert.ok(req.headers.authorization === "Bearer fixture-" + wanted, "wrong credential");
  assert.equal(body.model, model);
  if (wanted === "b") assert.ok(!body.tools?.some(t => t.type.startsWith("web_search")));
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  if (++calls === 1) {
    return res.end(fixture("responses", "shell", true, "exec_command", {
      cmd: command, login: false, sandbox_permissions: "require_escalated", justification: "Check synthetic marker isolation",
    }));
  }
  if (calls === 2) assert.match(JSON.stringify(input.at(-1)), /isolated/);
  requests.delete(tag);
  res.end(fixture(chat ? "chat" : "responses", "test_" + tag, false));
}

const send = msg => core.stdin.write(JSON.stringify(msg) + "\n");
const rpc = (method, params) => {
  const id = ++next, p = Promise.withResolvers();
  pending.set(id, p);
  send({ id, method, params });
  return wait(p.promise);
};
async function connect(onlyCompat = false) {
  const providers = onlyCompat ? [[compat, "http://127.0.0.1:0/v1", "XIZHOU_KEY_COMPAT"]]
    : ["a", "b"].map(site => ["xz-" + site, root + "/" + site + "/v1", "XIZHOU_KEY_NATIVE_" + site.toUpperCase()]);
  const args = ['model_provider="' + providers[0][0] + '"', 'shell_environment_policy.exclude=["XIZHOU_KEY_*"]',
    "features.api_key_model_discovery=false", "check_for_update_on_startup=false", ...providers.map(([id, base, key]) =>
      'model_providers.' + id + '={name="xizhou",base_url="' + base + '",wire_api="responses",env_key="' + key +
      '",requires_openai_auth=false,request_max_retries=0,stream_max_retries=0}')];
  core = run("codex", ["app-server", "--stdio", ...args.flatMap(a => ["-c", a])], keys);
  children.add(core);
  createInterface({ input: core.stdout }).on("line", line => {
    const { id, method, params, result, error } = JSON.parse(line);
    if (method === "item/commandExecution/requestApproval") {
      const ok = calls === 1 && resolve(params.cwd) === cwd && [command, command + "'", command + '"'].some(s => params.command.endsWith(s));
      send({ id, result: { decision: ok ? "accept" : "decline" } });
    } else if (method === "error" && params.willRetry && params.threadId === dropped) {
      // Core can wait for network recovery even with request retries disabled.
      dropped = null;
      rpc("turn/interrupt", { threadId: params.threadId, turnId: params.turnId }).catch(failure.reject);
    } else if (method === "turn/completed") complete.get(params.threadId)?.resolve(params.turn);
    else if (pending.has(id)) {
      const call = pending.get(id);
      pending.delete(id);
      if (error) call.reject(new Error(error.message)); else call.resolve(result);
    }
  });
  await rpc("initialize", { clientInfo: { name: "xizhou_provider_probe", version: "1" }, capabilities: { experimentalApi: true } });
  send({ method: "initialized" });
}
async function worker(old) {
  const child = run("xizhou-bridge", []);
  children.add(child);
  const key = old ? "XIZHOU_KEY_LEGACY" : "XIZHOU_KEY_COMPAT";
  const channels = old ? [{ prefix: "xz-b/", baseUrl: root + "/b/v1", key: "fixture-b", disableSearch: true,
    models: [{ id: model, protocol: "responses" }] }] :
    [{ prefix: "xz-c/", baseUrl: root + "/c/v1", key: "fixture-c", models: [{ id: model, protocol: "chat", protocols: ["chat"] }] }];
  child.stdin.write(JSON.stringify({ token: keys[key], channels }) + "\n");
  const [line] = await wait(once(createInterface({ input: child.stdout }), "line"));
  const { port } = JSON.parse(line);
  const provider = old ? legacy : compat;
  return { child, params: { modelProvider: provider, model: old ? "xz-b/" + model : "xz-c.chat/" + model,
    config: { model_providers: { [provider]: { name: "xizhou", base_url: "http://127.0.0.1:" + port + "/v1", env_key: key,
      wire_api: "responses", requires_openai_auth: false, request_max_retries: 0, stream_max_retries: 0 } } } } };
}

async function stop(child) {
  child.stdin.end();
  await wait(once(child, "exit"));
  children.delete(child);
}
async function open(params, threadId, fork = false) {
  const r = await rpc(fork ? "thread/fork" : threadId ? "thread/resume" : "thread/start", {
    ...params, threadId, cwd, sandbox: "read-only", approvalPolicy: "on-request", ...(threadId && { excludeTurns: true }),
  });
  assert.equal(r.modelProvider, params.modelProvider);
  assert.equal(r.thread.modelProvider, params.modelProvider);
  assert.equal(r.model, params.model);
  return r.thread.id;
}
async function turn(threadId, site, name = model, expected = "completed") {
  const tag = String(++next);
  requests.set(tag, site);
  const done = Promise.withResolvers();
  complete.set(threadId, done);
  await rpc("turn/start", { threadId, model: name, input: [{ type: "text", text: "probe-" + tag, text_elements: [] }] });
  const result = await wait(done.promise);
  complete.delete(threadId);
  if (expected === "offline") {
    assert.ok(["failed", "interrupted"].includes(result.status));
    assert.equal(requests.delete(tag), true);
  } else assert.equal(result.status, expected);
}

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  root = "http://127.0.0.1:" + server.address().port;
  await connect();
  const directory = await rpc("modelProvider/list", {});
  assert.equal(directory.defaultProviderId, "xz-a");
  assert.ok(directory.data.some(entry => entry.id === "xz-b"));
  assert.ok((await rpc("model/list", { modelProvider: "xz-b", limit: 1 })).data.length);
  const a = { modelProvider: "xz-a", model }, b = { modelProvider: "xz-b", model, config: { web_search: "disabled" } };
  const one = await open(a), two = await open(b);
  await turn(one, "a");
  await Promise.all([turn(one, "a"), turn(two, "b")]);
  const converter = await worker(false), old = await worker(true);
  const three = await open(converter.params), four = await open(old.params);
  await Promise.all([turn(one, "a"), turn(three, "c", converter.params.model), turn(four, "b", old.params.model)]);
  await stop(core);
  await stop(converter.child);
  await connect();
  const rows = (await rpc("thread/list", { modelProviders: [] })).data;
  for (const [id, params] of [[one, a], [two, b], [three, converter.params], [four, old.params]]) {
    const row = rows.find(t => t.id === id);
    assert.equal(row?.modelProvider, params.modelProvider);
    assert.equal(row.model, params.model);
    const saved = (await rpc("thread/read", { threadId: id, includeTurns: false })).thread;
    assert.equal(saved.modelProvider, params.modelProvider);
    assert.equal(saved.model, params.model);
  }
  await assert.rejects(rpc("thread/resume", { threadId: two, modelProvider: "xz-a", excludeTurns: true }), /model provider/i);
  await open(b, two);
  await turn(await open(b, two, true), "b");
  await open(old.params, four);
  await turn(four, "b", old.params.model);
  const resumed = await worker(false);
  await open(resumed.params, three);
  await turn(three, "c", resumed.params.model);
  await stop(resumed.child);
  dropped = three;
  await Promise.all([turn(three, "c", resumed.params.model, "offline"), turn(two, "b")]);
  await stop(core);
  await connect(true);
  const isolated = await worker(false);
  await turn(await open(isolated.params), "c", isolated.params.model);
  assert.equal(requests.size, 0);
  console.log("Native providers OK: child isolation, concurrent routes, fork, list, cold resume, legacy, translator failure and compat-only");
} finally {
  for (const child of children) {
    if (child.exitCode === null && !child.signalCode) {
      const exited = once(child, "exit");
      child.kill();
      await Promise.race([exited, new Promise(r => setTimeout(r, 2500).unref())]);
    }
  }
  server.closeAllConnections();
  server.close();
  if (dirname(cwd) === temp && /^xz-provider-check-[a-zA-Z0-9]{6}$/.test(basename(cwd)) && await realpath(cwd) === cwd)
    await rm(cwd, { recursive: true, maxRetries: 3 });
}
