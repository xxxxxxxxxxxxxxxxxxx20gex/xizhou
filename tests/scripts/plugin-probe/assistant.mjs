import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

// Run the shipped TS client over the isolated Core's stdio instead of Tauri events.
function transport(ctx) {
  let server, receive, stopped;
  const info = { generation: 1, personalPlugins: { Ok: [] } };
  return {
    async start() {
      server = await ctx.launch();
      info.processId = server.pid;
      const exit = () => stopped?.(info);
      server.on("exit", exit);
      server.on("error", exit);
      server.stdin.on("error", exit);
      createInterface({ input: server.stdout }).on("line", line => receive?.({ ...info, line }));
      return info;
    },
    stop: ctx.stop,
    async send(line) { server.stdin.write(line + "\n"); },
    async onMessage(handler) { receive = handler; return () => { receive = null; }; },
    async onStopped(handler) { stopped = handler; return () => { stopped = null; }; },
    async onLog() { return () => {}; },
  };
}

async function sideRequest(client, ctx, threadId, start) {
  const before = ctx.requests.length;
  const done = Promise.withResolvers();
  const off = client.onNotification("turn/completed", event => {
    if (event.threadId === threadId) done.resolve(event.turn);
  });
  try {
    await start();
    const timer = setTimeout(() => done.reject(Error("Missing side completion")), 12000);
    const result = await done.promise.finally(() => clearTimeout(timer));
    assert.equal(result.status, "completed", result.error?.message);
    assert(ctx.requests.length > before);
    return JSON.stringify(ctx.requests.at(-1).payload.input);
  } finally { off(); }
}

async function checkSideCommands(client, ctx, office, guide, buildUserInput, load) {
  const { permissionParams } = await load("approvals/permissionModes");
  const { sideConversationContext: additionalContext } = await load("runtime/sideChatContext");
  const { buildHostInstructions } = await load("runtime/hostInstructions");
  const access = permissionParams("workspace", "user");
  const { thread: parent } = await client.startThread({
    cwd: ctx.cwd, ...access, developerInstructions: buildHostInstructions("PARENT_PREFERENCE"),
  });
  const parentPrompt = "Prepare the main report";
  let fork;
  try {
    await sideRequest(client, ctx, parent.id, () => client.startTurn({
      threadId: parent.id, input: buildUserInput(parentPrompt, [], []),
    }));
    const { thread: history } = await client.readThread({ threadId: parent.id, includeTurns: true });
    fork = await client.forkThread({
      cwd: ctx.cwd, ...access, ephemeral: true, threadSource: "xizhou-side-chat",
      threadId: parent.id, lastTurnId: history.turns.at(-1).id, excludeTurns: true,
      developerInstructions: buildHostInstructions("NEW_PREFERENCE"),
    });
  } finally { await client.unsubscribeThread({ threadId: parent.id }); }
  const { thread, sandbox, approvalPolicy } = fork;
  const threadId = thread.id;
  assert(thread.ephemeral && sandbox.type === "workspaceWrite" && approvalPolicy === access.approvalPolicy);
  const mode = mode => ({ mode, settings: { model: "gpt-6-sol", reasoning_effort: null, developer_instructions: null } });
  const run = start => sideRequest(client, ctx, threadId, start);
  try {
    const file = { name: "report.md", path: resolve(ctx.cwd, "report.md") };
    const input = buildUserInput("Plan the report", [file], [office]);
    const plan = await run(() => client.startTurn({ threadId, input, ...access, additionalContext }, mode("plan")));
    assert(plan.includes("Plan Mode") && plan.includes("report.md") && plan.includes("Capabilities from the `栖舟办公` plugin"));
    assert(plan.includes("PARENT_PREFERENCE") && !plan.includes("NEW_PREFERENCE"));
    assert.equal(plan.split("<xizhou_host_context>").length, 2);
    const boundary = plan.indexOf(additionalContext.xizhou_side_chat.value);
    assert(plan.includes(parentPrompt) && plan.indexOf(parentPrompt) < boundary && boundary < plan.indexOf("Plan the report"));
    const single = await run(() => client.startTurn({ threadId, ...access, additionalContext,
      input: buildUserInput("Check", [], [{ name: guide.name, path: guide.path }]) }, mode("default")));
    assert(single.includes("跨格式任务先核对源材料"));
    assert.equal(single.split(additionalContext.xizhou_side_chat.value).length, 2);
    await client.prepareSideChatCommand({ threadId, ...access, model: "gpt-6-sol", collaborationMode: mode("default") });
    await run(() => client.compactThread({ threadId }));
    await run(() => client.startReview({ threadId, target: { type: "custom", instructions: "Review just the text" } }));
    console.log("I02 side chat: workspace, context boundary, file, native mention, skill, plan, compact and review passed");
  } finally {
    await client.unsubscribeThread({ threadId });
  }
}

async function ordinaryTurn(client, ctx, prompt, skill, service) {
  const { thread } = await client.startThread({ cwd: ctx.cwd, approvalPolicy: "never", sandbox: "read-only" });
  const input = [{ type: "text", text: prompt, text_elements: [] }];
  if (skill) input.push({ type: skill.type ?? "skill", name: skill.name, path: skill.path });
  const done = Promise.withResolvers();
  const off = client.onNotification("turn/completed", event => {
    if (event.threadId === thread.id) done.resolve(event.turn);
  });
  const before = ctx.requests.length;
  try {
    const { turn } = await client.startTurn({ threadId: thread.id, input });
    const timer = setTimeout(() => done.reject(Error("No turn/completed")), 12000);
    const result = await done.promise.finally(() => clearTimeout(timer));
    assert.equal(result.id, turn.id);
    assert.equal(result.status, "completed");
    assert.equal(ctx.requests.length, before + 1, "unexpected routing request");
    const payload = ctx.requests[before].payload;
    assert(!JSON.stringify(payload).includes("propose_change"), "assistant tools leaked into a user turn");
    if (service !== undefined) {
      const { data } = await client.listMcpServers({ threadId: thread.id });
      const registered = data.filter(item => item.pluginId === "probe-sample@xizhou-local");
      assert.equal(registered.length, service ? 1 : 0);
      if (service) {
        assert(registered[0].name.includes(service), registered[0].name);
        assert(registered[0].tools.ping);
      }
    }
    return JSON.stringify(payload.input);
  } finally {
    off();
    await client.unsubscribeThread({ threadId: thread.id });
  }
}

export async function checkAssistant(ctx, candidate, updated, mixed, changed) {
  const { createServer } = await import("vite");
  const vite = await createServer({ configFile: false, envFile: false,
    server: { middlewareMode: true, watch: null, ws: false, hmr: false }, optimizeDeps: { noDiscovery: true } });
  let client;
  const storage = new Map();
  const globals = ["localStorage", "window"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  try {
    const load = module => vite.ssrLoadModule("/src/features/" + module + ".ts");
    const { AppServerClient } = await load("runtime/appServerClient");
    const { runPluginAgent, hasPluginTask } = await load("runtime/pluginAgent");
    const { planPluginChange } = await load("extensions/planPluginChange");
    const { applyPackage } = await load("extensions/pluginPackages");
    const { enabledMcpServers, matchMcpRegistration, userMcpConfig } = await load("extensions/mcpConfig");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
    } });
    client = new AppServerClient(transport(ctx), 10000);
    await client.start();
    const home = client.serverInfo.codexHome;
    assert.equal(home, ctx.home);
    const { source, name: pluginName } = candidate.package;
    const settings = { modelId: "gpt-6-sol", reasoningEffort: "medium", reasoningSummary: null, serviceTier: "default" };
    const ask = request => runPluginAgent(client, settings, request);
    const list = async () => {
      const { data } = await client.listSkills({ cwds: [ctx.cwd], forceReload: true });
      assert(data.length && data.every(row => !row.errors.length));
      return data.flatMap(row => row.skills).filter(s => s.pluginId === pluginName + "@xizhou-local");
    };
    const propose = async (prompt, args) => {
      const before = ctx.requests.length;
      ctx.toolCalls.push({ name: "list_extensions", args: { kind: "packages" } }, { name: "propose_change", args });
      const { proposal } = await planPluginChange(ask, AbortSignal.timeout(15000), prompt, {
        packages: client.extensions.packages(), skills: await list(), servers: [], groups: [],
      });
      assert.equal(hasPluginTask(client), false);
      assert.equal(ctx.requests.length, before + 3);
      assert.equal(proposal?.action, args.action);
      assert(!JSON.stringify(ctx.requests[before].payload.input).includes(pluginName + ":sample-skill:"));
      assert.match(JSON.stringify(ctx.requests.at(-1).payload.input), /等待用户确认/);
      return proposal;
    };
    const install = await propose("安装 " + source, { action: "install", source });
    assert.equal(install.source, source);
    assert.equal((await list()).length, 0);
    let installed, rejectCommit = false;
    const checks = [];
    globalThis.window = { __TAURI_INTERNALS__: { async invoke(command, args) {
      if (command === "plugin:path|resolve_directory") {
        assert.equal(args.path, "_up_/bundled/builtin-plugins/.agents/plugins/marketplace.json");
        return resolve(import.meta.dirname, "../../../bundled/builtin-plugins/.agents/plugins/marketplace.json");
      }
      assert.equal(command, "check_plugin_change");
      assert.equal(args.home, home);
      checks.push(args.commit);
      assert.equal(args.request.previous, installed?.digest);
      if (!args.commit) return installed?.path ?? null;
      if (rejectCommit) throw Error("模拟回执写入失败");
      installed = args.request.candidate ? { path: args.request.marketplacePath, digest: args.request.candidate } : null;
    } } };
    await applyPackage(client, home, { candidate });
    assert.deepEqual(checks, [false, true]);
    assert.equal((await list()).length, 1);
    const nextSource = updated.package.source;
    const update = await propose("更新 " + pluginName + " " + nextSource, { action: "update", name: pluginName, source: nextSource });
    assert.equal(update.source, nextSource);
    const change = { previous: update.previous, candidate: updated };
    const { plugin } = await client.extensions.readPlugin({ pluginName, marketplacePath: updated.marketplacePath });
    assert.equal(plugin.summary.installed, true);
    assert.equal(plugin.summary.localVersion, updated.package.version, "read reports the candidate, not the installed cache");
    const cached = async () => readFile((await list())[0].path, "utf8");
    assert.match(await cached(), /SKILL_BODY_987/);
    rejectCommit = true;
    await assert.rejects(applyPackage(client, home, change), /模拟回执写入失败.*已核对/);
    assert.match(await cached(), /SKILL_BODY_987/);
    assert.deepEqual(client.extensions.packages(), [candidate.package]);
    rejectCommit = false;
    await applyPackage(client, home, change);
    assert.match(await cached(), /SKILL_BODY_234/);
    const [skill] = await list();
    assert(!(await ordinaryTurn(client, ctx, "hello")).includes(skill.name));
    const discovered = await ordinaryTurn(client, ctx, pluginName);
    assert(discovered.includes(skill.name) && !discovered.includes("SKILL_BODY_234"));
    const explicit = await ordinaryTurn(client, ctx, "use selected", skill);
    assert(explicit.includes("SKILL_BODY_234") && !explicit.includes("SKILL_BODY_987"));
    assert.deepEqual(checks, [false, true, false, true, false, true]);
    const addService = {previous:updated.package, candidate:mixed};
    await assert.rejects(applyPackage(client, home, addService), /允许/);
    await applyPackage(client, home, {...addService, approvedMcpDigest:mixed.package.digest});
    const config = userMcpConfig(await client.extensions.readConfig(), client.extensions.packages());
    const declaration = config.declarations.find(item => item.pluginId === pluginName + "@xizhou-local");
    assert.equal(declaration?.name, "proof");
    const merged = await client.extensions.readConfig(ctx.cwd, false);
    const enabled = enabledMcpServers(merged.config, client.extensions.packages(), home, { cwd: ctx.cwd });
    assert.deepEqual(enabled.servers.filter(server => server.name === "proof"), [
      { name: "proof", source: "插件 · " + pluginName, mode: "auto" },
    ]);
    const details = await client.listMcpServers({ detail: "full", serverName: declaration.name });
    const registration = matchMcpRegistration(declaration, details.data);
    assert(registration?.tools.ping, "the declared MCP must resolve without creating a conversation");
    assert.equal(registration.runtimeStatus, null);
    const inventory = await client.listMcpServers({ detail: "toolsAndAuthOnly" });
    assert(matchMcpRegistration(registration, inventory.data)?.tools.ping);
    await ordinaryTurn(client, ctx, "hello", null, false);
    await ordinaryTurn(client, ctx, "proof", null, "proof");
    const local = await client.extensions.listLocalPlugins(ctx.cwd + "/mixed");
    const entry = local.find(row => row.id === pluginName + "@xizhou-local");
    assert(entry?.enabled, "installed package unavailable in local catalog");
    const { buildUserInput } = await load("runtime/sessionInput");
    const reference = { type: "mention", name: pluginName, path: "plugin://" + entry.id, offset: 0, label: entry.title };
    const [, native] = buildUserInput("use the selected package", [], [reference]);
    assert.deepEqual(native, { type: "mention", name: pluginName, path: reference.path });
    const mentioned = await ordinaryTurn(client, ctx, "use the selected package", native, "proof");
    assert(mentioned.includes("Capabilities from the") && mentioned.includes(skill.name) && !mentioned.includes("SKILL_BODY_234"));
    // No ordinary turn has filtered the new side thread's catalog yet.
    const { thread: side } = await client.startThread({
      cwd: ctx.cwd, ephemeral: true, threadSource: "xizhou-side-chat", permissions: ":workspace", approvalPolicy: "on-request",
    });
    try {
      await client.prepareSideChatCommand({ threadId: side.id, model: "gpt-6-sol" });
      const review = await sideRequest(client, ctx, side.id, () => client.startReview({
        threadId: side.id, target: { type: "custom", instructions: "Review the fixture." },
      }));
      assert(!review.includes(skill.name), "A first side review must not advertise a managed personal skill");
      const { data } = await client.listMcpServers({ threadId: side.id });
      assert(!data.some(row => row.pluginId === entry.id), "A first side review must exclude managed MCP servers");
    } finally {
      await client.unsubscribeThread({ threadId: side.id });
    }
    const changeService = {previous:mixed.package, candidate:changed};
    await assert.rejects(applyPackage(client, home, {...changeService, approvedMcpDigest:mixed.package.digest}), /允许/);
    const approved = {...changeService, approvedMcpDigest:changed.package.digest};
    rejectCommit = true;
    await assert.rejects(applyPackage(client, home, approved), /模拟回执写入失败.*已核对/);
    await ordinaryTurn(client, ctx, pluginName, null, "proof");
    rejectCommit = false;
    await applyPackage(client, home, approved);
    await ordinaryTurn(client, ctx, "proof", null, false);
    await ordinaryTurn(client, ctx, pluginName, null, "replacement");
    const remove = await propose("卸载 " + pluginName, { action: "remove", name: pluginName });
    assert.equal((await list()).length, 1);
    await applyPackage(client, home, { previous: remove.previous });
    assert.deepEqual(checks, Array(7).fill([false,true]).flat());
    assert.equal((await list()).length, 0);
    assert(!(await ordinaryTurn(client, ctx, pluginName, null, false)).includes(skill.name));
    const { installBuiltinPlugin } = await load("extensions/installBuiltinPlugin");
    const { builtinPlugins } = await load("extensions/builtinPlugins");
    const officeId = "xizhou-office@xizhou-builtin";
    const { reference: officeReference, matchesGuide } = builtinPlugins.byId(officeId);
    await installBuiltinPlugin(client, home, officeId);
    await assert.rejects(installBuiltinPlugin(client, home, officeId), /已安装/);
    const guides = (await client.listSkills({ cwds: [ctx.cwd], forceReload: true })).data
      .flatMap(row => row.skills).filter(matchesGuide);
    assert.equal(guides.length, 1);
    const [, office] = buildUserInput("office", [], [officeReference]);
    assert.deepEqual(office, { type: "mention", name: "xizhou-office", path: "plugin://xizhou-office@xizhou-builtin" });
    const whole = await ordinaryTurn(client, ctx, "use selected", office);
    assert(whole.includes("Capabilities from the `栖舟办公` plugin") && whole.includes(guides[0].name));
    assert(!whole.includes("跨格式任务先核对源材料"));
    const single = await ordinaryTurn(client, ctx, "use selected", guides[0]);
    assert(single.includes("跨格式任务先核对源材料"));
    await checkSideCommands(client, ctx, office, guides[0], buildUserInput, load);
    await client.extensions.uninstallPlugin({ pluginId: officeId });
    console.log("I02 office: native install, identity, mention, explicit skill and removal passed");
    console.log("I02 client: tools, proposal, explicit install, rollback, retry, turn filtering and removal passed");
  } finally {
    await client?.stop();
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    await vite.close();
  }
}
