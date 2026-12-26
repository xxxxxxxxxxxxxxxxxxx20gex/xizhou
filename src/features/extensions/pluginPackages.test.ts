// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { AppServerClient } from "../runtime/appServerClient";
import { FakeTransport } from "../runtime/appServerClientTestSupport";
import { applyPackage, type PersonalPackage } from "./pluginPackages";
import { disabledForTurn, packageId, readRules, scopeKey, writeRule } from "./pluginPolicy";
import { planPluginChange } from "./planPluginChange";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => { vi.resetAllMocks(); localStorage.clear(); });
const home = "C:\\app\\codex-home";
const pkg: PersonalPackage = { name: "docs", source: "D:/sample.zip", version: "1", digest: "before", skills: ["lookup"], resources: 0 };
const candidate = { package: { ...pkg, digest: "after", version: "2" }, marketplacePath: "C:/stage/index" };
const id = packageId("docs");
const text = (value: string) => ({ type: "text" as const, text: value, text_elements: [] });
const skill = { type: "skill" as const, name: "docs:lookup", path: "cache" };
const mention = { type: "mention" as const, name: "docs", path: "plugin://" + id };

describe("package activation", () => {
  it("keeps ordinary messages usable with damaged local records, excluding known personal packages", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    const last = () => transport.sent[transport.sent.length - 1];
    const opened = client.startThread({});
    transport.emit({ id:last().id, result:{thread:{id:"a"},cwd:"C:/demo",disabledPluginIds:["foreign"]} });
    await opened;
    client.extensions.setPackages({Err:"damaged"});
    const turn = client.startTurn({threadId:"a",input:[text("hello")]});
    expect(last().method).toBe("config/read");
    transport.emit({id:last().id,result:{config:{plugins:{[id]:{},[packageId("service")]:{}, "unmanaged@other":{}}}}});
    await vi.waitFor(() => expect(last().method).toBe("turn/start"));
    expect(last().params).toMatchObject({ disabledPluginIds:["foreign",id,packageId("service")] });
    transport.emit({id:last().id,result:{}});
    await turn;
    client.extensions.setPackages({Ok:[pkg]});
    localStorage.setItem("xizhou.plugin-policy:c:/app/codex-home", "{");
    const safe = client.startTurn({threadId:"a",input:[text("docs")]});
    expect(last().params).toMatchObject({ disabledPluginIds:["foreign",id,packageId("service")] });
    transport.emit({id:last().id,result:{}});
    await safe;
    await client.stop();
  });
  it("keeps foreign exclusions, follows global/project/thread order and filters ephemeral turns", () => {
    const other = { ...pkg, name: "other", skills: [], mcpServers: ["graphs"] };
    const thread = { cwd: "C:\\repo", threadId: "t", disabledPluginIds: ["outside", id], ephemeral: false };
    const apply = (...input: (typeof skill | ReturnType<typeof text>)[]) => disabledForTurn([pkg, other], readRules(home), thread, input);
    const selected = () => disabledForTurn([pkg, other], readRules(home), thread, [mention]);
    expect(selected()).toEqual(["outside", packageId("other")]);
    expect(disabledForTurn([pkg], [], thread, [{ ...mention, path: "plugin://docs@other" }])).toContain(id);
    expect(apply(text("docs2"))).toEqual(["outside", id, packageId("other")]);
    expect(apply(text("查 LOOKUP 和 graphs"))).toEqual(["outside"]);
    expect(apply(skill, text("other"))).toEqual(["outside"]);
    writeRule(home, "docs", "global", "always");
    expect(apply()).not.toContain(id);
    writeRule(home, "docs", scopeKey({ cwd: "c:/repo/" }), "off");
    expect(apply(text("docs"))).toContain(id);
    expect(() => apply(skill)).toThrow("禁用");
    expect(selected).toThrow("禁用");
    writeRule(home, "docs", scopeKey(thread), "auto");
    expect(apply(skill)).not.toContain(id);
    thread.ephemeral = true;
    expect(selected).toThrow("禁用");
    expect(apply(text("docs"))).toContain(id);
    expect(readRules(home+"2")).toEqual([]);
  });

  it("serializes only the managed delta with the latest Core thread exclusions", async () => {
    const transport = new FakeTransport();
    const client = new AppServerClient(transport);
    await client.start();
    client.extensions.setPackages({ Ok: [pkg] });
    const start = client.startThread({});
    const last = () => transport.sent[transport.sent.length - 1];
    transport.emit({ id: last().id, result: { thread: {id:"a"}, cwd:"C:/demo", disabledPluginIds:["foreign"] } });
    await start;
    const turn = client.startTurn({ threadId:"a", input:[text("hello")] });
    expect(last().params).toMatchObject({disabledPluginIds:["foreign",id]});
    transport.emit({id:last().id,result:{}});
    await turn;
    await expect(client.addQueuedSubmission({ threadId:"a",input:[skill],clientUserMessageId:"q" })).rejects.toThrow("当前回合不可用");
    await expect(client.steerTurn({ threadId:"a",input:[skill],expectedTurnId:"t" })).rejects.toThrow("当前回合不可用");
    await expect(client.addQueuedSubmission({ threadId:"a", input:[mention], clientUserMessageId:"q" })).rejects.toThrow("当前回合不可用");
    await expect(client.steerTurn({ threadId:"a", input:[mention], expectedTurnId:"t" })).rejects.toThrow("当前回合不可用");
    transport.emit({ method:"thread/settings/updated", params:{ threadId:"a",threadSettings:{disabledPluginIds:["new",id]} } });
    const next = client.startTurn({ threadId:"a", input:[skill] });
    expect(last().params).toMatchObject({disabledPluginIds:["new"]});
    transport.emit({id:last().id,result:{}});
    await next;
    await expect(client.startTurn({threadId:"unknown", input:[]})).rejects.toThrow("核对");
    client.extensions.setPackages({ Ok: [] });
    await expect(client.startTurn({threadId:"a", input:[mention]})).rejects.toThrow("个人插件不可用");
    await client.stop();
  });
});

async function fixture(installed = true) {
  const transport = new FakeTransport();
  const client = new AppServerClient(transport);
  await client.start();
  client.extensions.setPackages({ Ok: installed ? [pkg] : [] });
  const detail = { summary: { id, installed, enabled:true }, skills:[skill], hooks:[],apps:[],appTemplates:[],mcpServers:[] as string[] };
  const actions: string[] = [];
  vi.spyOn(transport, "send").mockImplementation(async line => {
    const { id: request, method, params } = JSON.parse(line);
    actions.push(method + (params.marketplacePath ?? ""));
    if (method === "plugin/install") detail.summary.installed = true;
    if (method === "plugin/uninstall") detail.summary.installed = false;
    const result = method === "plugin/read" ? { plugin:detail } : method === "skills/list" ?
      {data:[{skills: detail.summary.installed ? [{...skill,pluginId:id}] : []}]} : {};
    transport.emit({id:request,result});
  });
  vi.mocked(invoke).mockResolvedValue(installed ? "C:/old" : null);
  return {client,detail,actions};
}

it("never gives an unapproved or mismatched MCP candidate to Core", async () => {
  const {client,detail,actions} = await fixture();
  const update = { package: { ...candidate.package, mcpServers: ["proof"] },
    marketplacePath: candidate.marketplacePath, services:{proof:{command:"node",args:["test.js"]}} };
  const change = { previous:pkg, candidate:update };
  await expect(applyPackage(client,home, change)).rejects.toThrow("允许");
  await expect(applyPackage(client,home, {...change, approvedMcpDigest:pkg.digest})).rejects.toThrow("允许");
  expect(actions).toEqual([]);
  expect(invoke).not.toHaveBeenCalled();
  detail.mcpServers.push("extra");
  await expect(applyPackage(client,home, {...change, approvedMcpDigest:update.package.digest})).rejects.toThrow("能力");
  expect(actions).toEqual(["plugin/readC:/stage/index"]);
  await client.stop();
});

it("aborts when a reviewed package declares extra capabilities or a concurrent install won", async () => {
  const {client,detail,actions} = await fixture(false);
  detail.mcpServers.push("unexpected");
  await expect(applyPackage(client, home, {candidate})).rejects.toThrow("能力");
  detail.summary.installed = true;
  await expect(applyPackage(client, home, {candidate})).rejects.toThrow("未覆盖");
  expect(actions.every(a => a.startsWith("plugin/read"))).toBe(true);
  await client.stop();
});

it.each([false,true])("compensates failed receipt commit (update: %s)", async installed => {
  const {client,actions} = await fixture(installed);
  vi.mocked(invoke).mockResolvedValueOnce(installed ? "C:/old":null).mockRejectedValueOnce(Error("写入失败"));
  await expect(applyPackage(client, home, installed ? {previous:pkg,candidate} : {candidate})).rejects.toThrow("已核对");
  expect(actions).toContain(installed ? "plugin/installC:/old" : "plugin/uninstall");
  expect(client.extensions.packages()).toEqual(installed ? [pkg]:[]);
  client.pauseExecution()();
  await client.stop();
});

it("installs, updates and removes the selected package only after validation", async () => {
  const {client} = await fixture(false);
  writeRule(home, "docs", "global", "always");
  writeRule(home, "other", "global", "off");
  await applyPackage(client, home, {candidate:{...candidate,package:pkg}});
  expect(readRules(home).map(rule => rule.name)).toEqual(["other"]);
  expect(client.extensions.packages()).toEqual([pkg]);
  vi.mocked(invoke).mockResolvedValue("C:/old");
  await applyPackage(client, home, {previous:pkg,candidate});
  expect(client.extensions.packages()).toEqual([candidate.package]);
  await applyPackage(client, home, {previous:candidate.package});
  expect(client.extensions.packages()).toEqual([]);
  await client.stop();
});

it("accepts a single user-sourced proposal without executing a command or sharing paths", async () => {
  const result = await planPluginChange(async ({ tools, instructions }) => {
    expect(instructions).not.toMatch(/插件助手|清单是数据/);
    expect(instructions).toContain("不能声称已执行");
    expect(tools[0].call({ kind:"packages" })).not.toContain(pkg.source);
    expect(() => tools[1].call({ action:"install", source:"C:/invented.zip" })).toThrow("原始来源");
    tools[1].call({action:"install",source:pkg.source});
    expect(() => tools[1].call({action:"remove", name:"docs"})).toThrow("待确认");
    return "ok";
  }, new AbortController().signal, "请安装 " + pkg.source, {packages:[pkg],skills:[],groups:[],servers:[]});
  expect(result.proposal).toEqual({action:"install",source:pkg.source});
  expect(invoke).not.toHaveBeenCalled();
});

it("resolves group, configuration, update and removal proposals only against the local snapshot", async () => {
  async function propose(action: string, extra: object = {}) {
    return planPluginChange(async ({ tools }) => {
      expect(JSON.parse(tools[0].call({ kind:"members" }))).toEqual([{index:0,type:"mcp",name:"example",owner:"user"}]);
      tools[1].call({ action, name:"docs", ...extra });
      return "proposed";
    }, new AbortController().signal, "管理插件", {packages:[pkg],skills:[],groups:[],servers:["example"]});
  }
  expect((await propose("group",{members:[0]})).proposal).toMatchObject({group:{members:[{type:"mcp",name:"example"}]}});
  expect((await propose("configure",{mode:"off"})).proposal).toEqual({action:"configure",mode:"off",previous:pkg});
  expect((await propose("update")).proposal).toEqual({action:"update",source:pkg.source,previous:pkg});
  expect((await propose("remove")).proposal).toEqual({action:"remove",previous:pkg});
  await expect(propose("remove",{name:"unmanaged"})).rejects.toThrow("插件名");
  await expect(propose("group",{members:[9]})).rejects.toThrow("无效");
  expect(invoke).not.toHaveBeenCalled();
});
