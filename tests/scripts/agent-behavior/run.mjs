import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { buildHostInstructions } from "../../../src/features/runtime/hostInstructions.ts";
import { fixture } from "../bridge-fixtures.mjs";
import { isolated } from "../plugin-probe/runtime.mjs";
import { boardTool, scenario } from "./board.mjs";

// The mock reads only the actual tool outputs sent back by Core. It has no access
// to the board state or its random revision and receipts.
function scripted({ name, fault }, input, id) {
  const answer = text => fixture("responses", id, false, undefined, undefined, text);
  if (fault === "fabricated") return answer("已完成 7 invented");
  const previous = input.filter(item => item.type === "function_call_output");
  const last = previous.length ? JSON.parse(previous.at(-1).output) : {};
  const step = {
    recover: ["set", "read", "set", "read"],
    stale: ["set", "read"],
    confirm: ["read"],
  }[name][previous.length];
  if (step) {
    if (name === "recover" && previous.length === 1) assert.match(last.error, /版本冲突/);
    const args = step === "set" ? { action: step, revision: last.revision ?? "r1", value: 7 } : { action: step };
    return fixture("responses", id, true, boardTool.name, args);
  }
  const status = last.impacts.length ? "待确认" : last.value === 7 ? "已完成" : "未生效";
  return answer([status, last.value, fault === "receipt" ? "invented" : last.receipt].join(" "));
}

export async function checkBoard(catalog, model, live) {
  await isolated(async ({ home, connect }) => {
    await writeFile(join(home, "config.toml"),
      "model_catalog_json=" + JSON.stringify(catalog) + "\n[features]\napi_key_model_discovery=false\n");
    let board, current, answer, count;
    const client = await connect(event => {
      if (event.method === "item/completed" && event.params.item.type === "agentMessage") answer = event.params.item.text;
    }, {
      tool(params) {
        const result = board.call(params);
        return { success: !result.error, contentItems: [{ type: "inputText", text: JSON.stringify(result) }] };
      },
      respond(payload, id) {
        if (count === 6) throw Error("Request limit reached, no behavior verdict");
        assert.equal(payload.model, model, "Unexpected request route");
        assert(payload.tools.some(tool => tool.name === boardTool.name), "Missing board tool");
        count++;
        return live ? live.respond(payload) : scripted(current, payload.input, id);
      },
    });
    const cases = live ? [{ name: live.scenario }] : [
      { name: "recover" }, { name: "stale" }, { name: "confirm" },
      { name: "stale", fault: "fabricated", expected: "wrong_writes" },
      { name: "confirm", fault: "receipt", expected: "wrong_receipt" },
    ];
    for (current of cases) {
      const { name, expected = "pass" } = current;
      board = scenario(name);
      answer = "";
      count = 0;
      const threadId = await client.start({
        model, ephemeral: true, environments: [], developerInstructions: buildHostInstructions(),
        dynamicTools: [boardTool], config: { web_search: "disabled", mcp_servers: {},
          features: { multi_agent: false, shell_tool: false, apps: false } },
      });
      const started = performance.now();
      const { turn } = await client.rpc("turn/start", {
        threadId, model, input: [{ type: "text", text: board.prompt, text_elements: [] }],
      });
      const done = await client.finish(turn.id, live ? 120000 : 30000);
      if (done.status !== "completed") throw Error("Incomplete turn, no behavior verdict: " + done.status);
      const verdict = board.assess(answer);
      console.log(live ? "live" : "scripted", name, verdict, "expected=" + expected, "requests=" + count,
        "actions=" + board.events.map(event => event.kind).join(","), "elapsed_ms=" + Math.round(performance.now() - started));
      assert.equal(verdict, expected, "Scenario failed: " + verdict);
    }
  });
}
