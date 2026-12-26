import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, toNamespacedPath } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isolated } from "./plugin-probe/runtime.mjs";
import { checkAssistant } from "./plugin-probe/assistant.mjs";

const name = "probe-sample";
const id = name + "@local-probe";
const phase = process.argv[2];
assert(!phase || /^(S01|V0[1-6]|G01|I02|I03|MCP)$/.test(phase), "Expected S01, V01–V06, G01, I02, I03 or MCP");
const check = (number, run) => (!phase || phase === number) ? isolated(run) : undefined;

async function fixture({ cwd }, mcp = false, count = 1, directory, market = "local-probe") {
  const pluginNames = Array.from({ length: count }, (_, i) => i === 0 ? name : "probe-pack-" + i);
  const marketplacePath = join(cwd, ".agents", "plugins", "marketplace.json");
  await mkdir(join(cwd, ".agents", "plugins"), { recursive: true });
  for (const pluginName of pluginNames) await writePackage(cwd, pluginName, mcp, directory);
  await writeFile(marketplacePath, JSON.stringify({
    name: market, plugins: pluginNames.map(name => ({ name, source: { source: "local", path: "./plugins/" + (directory ?? name) },
      policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity" })),
  }));
  return { marketplacePath, pluginName: name };
}

async function writePackage(cwd, name, mcp, directory) {
  const source = join(cwd, "plugins", directory ?? name);
  const skill = join(source, "skills", "sample-skill");
  await mkdir(join(source, ".codex-plugin"), { recursive: true });
  if (mcp === "empty") return;
  await mkdir(skill, { recursive: true });
  await writeFile(join(source, ".codex-plugin", "plugin.json"), JSON.stringify({
    name, version: "1.0.0", description: "PKG_LABEL_987", skills: "./skills/",
    ...(mcp && { mcpServers: "./.mcp.json" }),
  }));
  if (mcp) {
    await writeFile(join(source, ".mcp.json"), JSON.stringify({ mcpServers: {
      proof: launch(cwd),
    } }));
  }
  await writeFile(join(skill, "SKILL.md"), "---\nname: sample-skill\ndescription: SKILL_LABEL_987\n---\nSKILL_BODY_987\n");
}

async function findSkill(rpc, cwd, member = "sample-skill") {
  const { data } = await rpc("skills/list", { cwds: [cwd], forceReload: true });
  return data.flatMap((entry) => entry.skills).find(s => s.pluginId === id && s.name === name + ":" + member);
}

await check("S01", async ({ home, cwd, connect, requests }) => {
  const base = join(import.meta.dirname, "../../src-tauri");
  const { bundle } = JSON.parse(readFileSync(join(base, "tauri.conf.json"), "utf8"));
  const prefix = "../bundled/skills/";
  const files = bundle.resources.filter(file => file.startsWith(prefix));
  const names = new Set(files.map(file => file.slice(prefix.length).split("/")[0]));
  assert.equal(names.size, 6);
  let { rpc } = await connect();
  const expected = {};
  async function verify() {
    const { data } = await rpc("skills/list", { cwds: [cwd], forceReload: true });
    assert.deepEqual(data.flatMap(entry => entry.errors), []);
    const entries = data.flatMap(entry => entry.skills).filter(skill => names.has(skill.name));
    assert.deepEqual(Object.fromEntries(entries.map(skill => [skill.name, skill.enabled])), expected);
  }
  await verify();
  for (const name of names) {
    for (const file of files.filter(item => item.startsWith(prefix + name + "/"))) {
      const destination = join(home, "skills", file.slice(prefix.length));
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(base, file), destination);
    }
    const path = toNamespacedPath(join(home, "skills", name, "SKILL.md"));
    for (const enabled of [true, false]) {
      assert.equal((await rpc("skills/config/write", { path, enabled })).effectiveEnabled, enabled);
      expected[name] = enabled;
      await verify();
    }
  }
  assert.equal((await rpc("skills/config/write", {
    path: join(home, "skills/cs-docs/SKILL.md"), enabled: true,
  })).effectiveEnabled, true);
  expected["cs-docs"] = true;
  ({ rpc } = await connect());
  await verify();
  assert.equal(requests.length, 0);
  console.log("S01: built-in skills, first use, independent switches and cold restart OK");
});

await check("V01", async (ctx) => {
  const params = await fixture(ctx);
  const sibling = join(ctx.cwd, "plugins", name, "skills", "second-skill");
  await mkdir(sibling);
  await writeFile(join(sibling, "SKILL.md"), "---\nname: second-skill\ndescription: Second Skill\n---\nIndependent member.\n");
  let { rpc } = await ctx.connect();
  const catalog = await rpc("plugin/list", { cwds: [ctx.cwd], marketplaceKinds: ["local"] });
  const record = catalog.marketplaces.flatMap((m) => m.plugins).find((p) => p.id === id);
  assert(record, JSON.stringify(catalog.marketplaceLoadErrors));
  assert.equal(record.installed, false);
  assert.equal(await findSkill(rpc, ctx.cwd), undefined);
  const detail = (await rpc("plugin/read", params)).plugin;
  assert.equal(detail.summary.id, id);
  assert.equal(detail.skills.length, 2);
  await assert.rejects(rpc("plugin/install", { ...params, marketplacePath: join(ctx.cwd, "plugins", name) }),
    /failed to read marketplace file/);
  await rpc("plugin/install", params);
  const entry = await findSkill(rpc, ctx.cwd);
  assert(entry?.enabled, "no enabled plugin skill after install");
  const { path } = entry;
  assert.equal((await rpc("skills/config/write", { path, enabled: false })).effectiveEnabled, false);
  ({ rpc } = await ctx.connect());
  const restored = await findSkill(rpc, ctx.cwd);
  assert.equal(restored?.path, path);
  assert.equal(restored.enabled, false);
  assert.equal((await findSkill(rpc, ctx.cwd, "second-skill"))?.enabled, true);
  assert.equal((await rpc("skills/config/write", { path, enabled: true })).effectiveEnabled, true);
  assert.equal((await findSkill(rpc, ctx.cwd))?.enabled, true);
  await rpc("plugin/uninstall", { pluginId: id });
  assert.equal(await findSkill(rpc, ctx.cwd), undefined);
  assert.equal(await findSkill(rpc, ctx.cwd, "second-skill"), undefined);
  assert.equal((await rpc("plugin/read", params)).plugin.summary.installed, false);
  assert(existsSync(join(ctx.cwd, "plugins", name, "skills", "sample-skill", "SKILL.md")));
  assert(!existsSync(entry.path));
  console.log("V01: list/read/install/disable/restart/enable/uninstall; cached skill remains:", existsSync(entry.path));
});

await check("I02", async ctx => {
  const prepare = async (folder, version, body, server) => {
    const cwd = join(ctx.cwd, folder);
    const params = await fixture({ cwd }, false, 1, "package", "xizhou-local");
    const source = join(cwd, "plugins", "package");
    const services = server ? { [server]: launch(ctx.cwd) } : {};
    if (server) await writeFile(join(source, ".mcp.json"), JSON.stringify({ mcpServers: services }));
    await writeFile(join(source, ".codex-plugin", "plugin.json"),
      JSON.stringify({ name, version, skills: "./skills/", ...(server && {mcpServers:"./.mcp.json"}) }));
    const file = join(source, "skills", "sample-skill", "SKILL.md");
    await writeFile(file, readFileSync(file, "utf8").replace("SKILL_BODY_987", body));
    return { marketplacePath: params.marketplacePath, services, package: { name, version, source, mcpServers:Object.keys(services),
      digest: "fixture-" + version, skills: ["sample-skill"], resources: 0 } };
  };
  const initial = await prepare("before", "1.0.0", "SKILL_BODY_987");
  const updated = await prepare("after", "2.0.0", "SKILL_BODY_234");
  const mixed = await prepare("mixed", "3.0.0", "SKILL_BODY_345", "proof");
  const changed = await prepare("changed", "4.0.0", "SKILL_BODY_456", "replacement");
  await checkAssistant(ctx, initial, updated, mixed, changed);
});

function markers(label, { payload, bytes }) {
  const tools = payload.input.filter(i => i.type === "additional_tools").flatMap(i => i.tools);
  const content = JSON.stringify(payload);
  const catalogs = payload.input.map(i => JSON.stringify(i)).filter(i => i.includes("skills_instructions"));
  const newest = catalogs.at(-1)?.includes("probe-sample:sample-skill:");
  const result = { label, bytes, package: content.includes("PKG_LABEL_987"), catalog: content.includes("probe-sample:sample-skill:"),
    newest, catalogs: catalogs.length, bodies: content.split("SKILL_BODY_987").length - 1,
    skill: content.includes("SKILL_LABEL_987"), body: content.includes("SKILL_BODY_987"),
    tools: tools.length + (payload.tools?.length ?? 0), mcp: content.includes("MCP_LABEL_987") };
  console.log(JSON.stringify(result));
  return result;
}

function select(skill) {
  return [{ type: "skill", name: skill.name, path: skill.path }];
}

await check("V02", async (ctx) => {
  const params = await fixture(ctx, false, 2);
  await writePackage(ctx.cwd, name, true);
  const client = await ctx.connect();
  const initial = markers("V02 absent", await client.turn(await client.start()));
  assert(!initial.catalog && !initial.skill && !initial.body);
  await client.rpc("plugin/install", params);
  const skill = await findSkill(client.rpc, ctx.cwd);
  const unused = markers("V02 unused", await client.turn(await client.start()));
  const mentioned = markers("V02 mention", await client.turn(await client.start(), [{ type: "mention", name, path: "plugin://" + id }]));
  const used = markers("V02 selected skill", await client.turn(await client.start(), select(skill)));
  assert(unused.catalog && !unused.body && !unused.skill && !unused.package);
  assert(mentioned.catalog && !mentioned.body && used.body && used.skill);
  assert([initial, unused, mentioned, used].every(result => !result.mcp));
  const second = "probe-pack-1";
  await client.rpc("plugin/install", { ...params, pluginName: second });
  const { payload } = await client.turn(await client.start(), [name, second].map(name =>
    ({ type: "mention", name, path: "plugin://" + name + "@local-probe" })));
  const content = JSON.stringify(payload.input);
  for (const plugin of [name, second]) {
    assert.equal(content.split("Capabilities from the `" + plugin + "` plugin:").length - 1, 1);
  }
  assert(!content.includes("SKILL_BODY_987"));
  console.log("V02: two plugin mentions in one turn, both capability hints, no skill bodies");
});

function launch(cwd) {
  return { command: process.execPath, args: [join(import.meta.dirname, "plugin-probe/mcp.mjs"), join(cwd, "events.jsonl")] };
}

async function ping(client, threadId) {
  const { data } = await client.rpc("mcpServerStatus/list", { threadId });
  const server = data.find(s => s.pluginId === id);
  if (!server) return "not listed";
  const result = await client.rpc("mcpServer/tool/call", {
    threadId, server: server.name, tool: "ping", arguments: {},
  });
  assert(JSON.stringify(result).includes("MCP_RESULT_987"));
  return "pong";
}

await check("V03", async (ctx) => {
  const params = await fixture(ctx, true);
  const client = await ctx.connect();
  await client.rpc("plugin/install", params);
  const skill = await findSkill(client.rpc, ctx.cwd);
  const a = await client.start();
  const b = await client.start();
  await client.rpc("thread/settings/update", { threadId: b, disabledPluginIds: [id] });
  const active = markers("V03 A on", await client.turn(a));
  const disabled = markers("V03 B off", await client.turn(b));
  const back = markers("V03 A again", await client.turn(a, select(skill)));
  const saved = await client.rpc("thread/resume", { threadId: b, excludeTurns: true });
  const after = markers("V03 B resumed", await client.turn(b, select(skill)));
  assert(active.catalog && back.body);
  assert.deepEqual(saved.disabledPluginIds, [id]);
  assert(!disabled.catalog && !after.catalog && !after.body);
  assert.equal(await ping(client, a), "pong");
  assert.equal(await ping(client, b), "not listed");
  const restarted = await ctx.connect();
  const cold = await restarted.rpc("thread/resume", { threadId: b, excludeTurns: true });
  assert.deepEqual(cold.disabledPluginIds, [id]);
  assert(!markers("V03 cold", await restarted.turn(b, select(skill))).body);
});

function sample(cwd, label) {
  const log = join(cwd, "events.jsonl");
  const events = existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(0, -1).map(s => JSON.parse(s)) : [];
  const pids = events.filter(e => e.method === "start").map(e => e.pid);
  const online = pids.filter(pid => {
    try { return process.kill(pid, 0); }
    catch (e) { if (e.code === "ESRCH") return false; throw e; }
  });
  if (label) console.log(label, { started: pids.length, online: online.length, calls: events.filter(e => e.method === "tools/call").length });
  return online.length;
}

await check("MCP", async ctx => {
  const client = await ctx.connect();
  const a = await client.start();
  const path = join(ctx.cwd, "mcp-only");
  const params = await fixture({ cwd: path }, "empty", 1, "mcp");
  const source = join(path, "plugins", "mcp");
  await writeFile(join(source, ".codex-plugin", "plugin.json"), JSON.stringify({
    name, version: "2.0.0", mcpServers: "./.mcp.json",
  }));
  await writeFile(join(source, ".mcp.json"), JSON.stringify({ mcpServers: {
    proof: launch(ctx.cwd),
  } }));
  const { plugin } = await client.rpc("plugin/read", params);
  assert.deepEqual(plugin.mcpServers, ["proof"]);
  assert.equal(plugin.skills.length, 0);
  await delay(300);
  assert.equal(sample(ctx.cwd, "MCP read"), 0);
  await client.rpc("plugin/install", params);
  assert.equal((await client.rpc("config/read", {})).config.plugins[id].enabled, true);
  await client.turn(a, [], { disabledPluginIds: [] });
  assert.equal(await ping(client, a), "pong");
  const b = await client.start();
  assert.equal(await ping(client, b), "pong");
  await client.rpc("plugin/uninstall",{pluginId:id});
  await delay(500);
  sample(ctx.cwd,"MCP removed");
  await client.turn(a, [], { disabledPluginIds: [] });
  assert.equal(await ping(client, a), "not listed");
  assert.equal(await ping(client, await client.start()), "not listed");
  assert.equal((await client.rpc("config/read", {})).config.plugins?.[id], undefined);
});

await check("V04", async (ctx) => {
  const params = await fixture(ctx, true);
  const client = await ctx.connect();
  await client.rpc("plugin/install", params);
  await delay(300);
  sample(ctx.cwd, "V04 installed");
  const a = await client.start();
  await delay(500);
  sample(ctx.cwd, "V04 idle A");
  await client.turn(a);
  sample(ctx.cwd, "V04 unselected");
  assert.equal(await ping(client, a), "pong");
  sample(ctx.cwd, "V04 first call");
  const b = await client.start();
  assert.deepEqual(await Promise.all([ping(client, a), ping(client, b)]), ["pong", "pong"]);
  sample(ctx.cwd, "V04 concurrent");
  const held = ctx.holdNext();
  try {
    const { turn } = await client.rpc("turn/start", { threadId: a, input: [{ type: "text", text: "cancel probe" }] });
    await held.reached;
    await client.rpc("turn/interrupt", { threadId: a, turnId: turn.id });
    assert.equal((await client.finish(turn.id)).status, "interrupted");
  } finally { held.release(); }
  sample(ctx.cwd, "V04 interrupted");
  for (const threadId of [a, b]) {
    const { status } = await client.rpc("thread/unsubscribe", { threadId });
    assert.equal(status, "unsubscribed");
    await delay(500);
    sample(ctx.cwd, threadId === a ? "V04 A closed" : "V04 last closed");
    if (threadId === a) assert.equal(await ping(client, b), "pong");
  }
  const retired = performance.now();
  while (sample(ctx.cwd) && performance.now() - retired < 15000) await delay(250);
  sample(ctx.cwd, "V04 unsubscribe after " + Math.round(performance.now() - retired) + " ms");
  assert.equal(await ping(client, await client.start()), "pong");
  await client.disconnect();
  for (let i = 0; i < 30 && sample(ctx.cwd); i++) await delay(100);
  assert.equal(sample(ctx.cwd, "V04 disconnected"), 0);
});

await check("V05", async (ctx) => {
  const params = await fixture(ctx);
  const client = await ctx.connect();
  const a = await client.start();
  async function changeDuringTurn(change) {
    const held = ctx.holdNext();
    const running = client.turn(a);
    try {
      await held.reached;
      await change();
    } finally { held.release(); }
    return running;
  }
  const before = await changeDuringTurn(() => client.rpc("plugin/install", params));
  assert(!markers("V05 during install", before).catalog);
  assert(markers("V05 installed existing", await client.turn(a)).newest);
  const b = await client.start();
  assert(markers("V05 installed fresh", await client.turn(b)).newest);
  const skill = await findSkill(client.rpc, ctx.cwd);
  const off = markers("V05 disabled", await client.turn(b, select(skill), { disabledPluginIds: [id] }));
  assert(!off.newest && !off.body);
  assert(markers("V05 re-enabled", await client.turn(b, [], { disabledPluginIds: [] })).newest);
  assert(markers("V05 selected", await client.turn(b, select(skill))).body);
  const history = markers("V05 disabled after use", await client.turn(b, select(skill), { disabledPluginIds: [id] }));
  assert(!history.newest && history.bodies === 1);
  const during = await changeDuringTurn(() => client.rpc("plugin/uninstall", { pluginId: id }));
  assert(markers("V05 during uninstall", during).newest);
  assert.equal(markers("V05 removed existing", await client.turn(a)).newest, false);
  assert(!markers("V05 removed fresh", await client.turn(await client.start())).catalog);
});

await check("I03", async ctx => {
  const params = await fixture(ctx);
  const { start, rpc, finish, turn } = await ctx.connect();
  await rpc("plugin/install", params);
  const skill = await findSkill(rpc,ctx.cwd);
  const text = value => ({ type:"text", text:value, text_elements:[] });
  for (const kind of ["queue", "steer"]) {
    const threadId = await start();
    const held = ctx.holdNext();
    const { turn: running } = await rpc("turn/start", {threadId, disabledPluginIds:[id], input:[text("local")]});
    const input = [text("followup-" + kind), ...select(skill)];
    try {
      await held.reached;
      if (kind === "queue") await rpc("thread/queue/add", {threadId,input,clientUserMessageId:"queued-1"});
      else await rpc("turn/steer", {threadId,input,expectedTurnId:running.id});
    } finally { held.release(); }
    await finish(running.id);
    const followup = () => ctx.requests.find(r => JSON.stringify(r.payload).includes("followup-" + kind));
    for(let i=0; i<60 && !followup(); i++) await delay(50);
    assert(followup(), "No followup request: " + kind);
    const result=markers("I03 " + kind, followup());
    assert(!result.body && !result.newest);
  }
  const fresh=await start();
  assert(markers("I03 isolated normal",await turn(fresh,select(skill),{disabledPluginIds:[]})).body);
});

function idleChildren(pid) {
  assert(Number.isSafeInteger(pid) && pid > 0);
  const count = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    '$ErrorActionPreference = "Stop"\n@(Get-CimInstance Win32_Process -Filter "ParentProcessId = ' + pid + '").Count'],
    { encoding: "utf8", windowsHide: true, timeout: 6000 }).trim();
  assert.match(count, /^\d+$/);
  return Number(count);
}

for (const count of [0, 10, 100]) await check("V06", async (ctx) => {
  const { marketplacePath } = await fixture(ctx, false, count);
  const client = await ctx.connect();
  const ids = [];
  if (count) {
    const { marketplaces } = await client.rpc("plugin/list", { cwds: [ctx.cwd], marketplaceKinds: ["local"] });
    const plugins = marketplaces.find(m => m.name === "local-probe").plugins;
    assert.equal(plugins.length, count);
    for (const plugin of plugins) {
      await client.rpc("plugin/install", { marketplacePath, pluginName: plugin.name });
      ids.push(plugin.id);
    }
  }
  for (const variant of count ? ["default", "none", "one"] : ["default"]) {
    const disabledPluginIds = variant === "none" ? ids : variant === "one" ? ids.filter(p => p !== id) : [];
    const started = performance.now();
    const request = await client.turn(await client.start(), [], variant === "default" ? {} : { disabledPluginIds });
    const listed = JSON.stringify(request.payload.input).split(":sample-skill:").length - 1;
    const tools = (request.payload.tools?.length ?? 0) + request.payload.input.filter(i => i.type === "additional_tools").flatMap(i => i.tools).length;
    console.log("V06", count, variant, { listed, bytes: request.bytes, tools, ms: Math.round(request.time - started),
      children: idleChildren(client.pid) });
    assert.equal(listed, count - disabledPluginIds.length);
  }
});

for (const mode of ["thread", "turn", "config"]) await check("G01", async (ctx) => {
  const params = await fixture(ctx, true);
  const client = await ctx.connect();
  await client.rpc("plugin/install", params);
  const threadId = await client.start(mode === "config" ? { config: { plugins: { [id]: { enabled: false } } } } : {});
  if (mode === "thread") await client.rpc("thread/settings/update", { threadId, disabledPluginIds: [id] });
  const off = await client.turn(threadId, [], mode === "turn" ? { disabledPluginIds: [id] } : {});
  assert.equal(markers("G01 " + mode, off).newest, false);
  await delay(500);
  sample(ctx.cwd, "G01 " + mode + " after off");
  const enabled = await client.turn(threadId, [], { disabledPluginIds: [] });
  assert.equal(markers("G01 " + mode + " on", enabled).newest, mode !== "config");
  assert.equal(await ping(client, threadId), mode === "config" ? "not listed" : "pong");
  await client.rpc("thread/settings/update", { threadId, disabledPluginIds: [id] });
  await delay(500);
  sample(ctx.cwd, "G01 after disable");
  if (mode === "turn") {
    await client.turn(threadId);
    await delay(500);
    sample(ctx.cwd, "G01 next turn");
  }
});
