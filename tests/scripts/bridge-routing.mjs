import { strict as assert } from "node:assert";
import { fixture } from "./bridge-fixtures.mjs";

const upstreamId = "team/MixedCase";
const first = "xz-a/" + upstreamId;
const second = "xz-b/" + upstreamId;

export function routesFor(base) {
  return [["a", "responses"], ["b", "chat"]].map(([id, protocol]) => ({
    baseUrl: base + "/" + id + "/v1", prefix: "xz-" + id + "/",
    key: "mock-" + id, models: [{ id: upstreamId, protocol }],
  }));
}

const opaque = "fixture-for-channel-a-only";
const expected = new Map([
  ["A-first", "a"], ["B-first", "b"], ["A-same", "a"], ["B-long", "b"],
  ["A-switch", "b"], ["A-cold", "b"], ["A-return", "a"],
]);
let release;
const blocked = Promise.withResolvers();
const finished = new Map();

export function completeRouting(threadId, turn) {
  const done = finished.get(threadId);
  if (!done) return false;
  finished.delete(threadId);
  done.resolve(turn);
  return true;
}

export async function routingUpstream(req, res) {
  let raw = "";
  req.setEncoding("utf8");
  for await (const part of req) raw += part;
  const body = JSON.parse(raw);
  const history = JSON.stringify(body.input ?? body.messages);
  const marker = [...expected.keys()].find(tag => history.includes("test-" + tag));
  const site = expected.get(marker);
  assert.ok(site, "Unexpected upstream call");
  expected.delete(marker);
  assert.equal(req.url, site === "a" ? "/a/v1/responses" : "/b/v1/chat/completions");
  assert.equal(req.headers.authorization, "Bearer mock-" + site);
  assert.equal(body.model, upstreamId);
  assert.ok(!body.previous_response_id && !body.prompt_cache_key);
  if (marker.startsWith("A-") && marker !== "A-first") {
    assert.ok(history.includes("test-A-first") && history.includes("ok-A-first"), "lost cross-channel history");
  }
  if (marker === "A-same") {
    assert.ok(body.input.some(item => item.type === "reasoning" && item.encrypted_content === opaque), "missing original reasoning");
  }
  if (site === "b") assert.ok(!raw.includes(opaque), "foreign reasoning reached another account");
  if (marker === "B-long") {
    const gate = Promise.withResolvers();
    release = gate.resolve;
    blocked.resolve();
    await gate.promise;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  let response = fixture(site === "a" ? "responses" : "chat", marker, false);
  if (marker === "A-first") {
    const item = { type: "reasoning", id: "rs_fixture", summary: [], encrypted_content: opaque };
    const events = ["response.output_item.added", "response.output_item.done"]
      .map(type => "event: " + type + "\ndata: " + JSON.stringify({ type, output_index: 0, item }) + "\n\n").join("");
    response = response.replaceAll('"output_index":0', '"output_index":1')
      .replace("event: response.output_item.added", events + "event: response.output_item.added")
      .replace('"output":[', '"output":[' + JSON.stringify(item) + ",");
  }
  res.end(response);
}

export async function checkRouting(rpc, reconnect, cwd, wait) {
  const start = async model => (await rpc("thread/start", { model, cwd, sandbox: "read-only", approvalPolicy: "never" })).thread.id;
  const turn = async (threadId, marker, model) => {
    const completion = Promise.withResolvers();
    finished.set(threadId, completion);
    await rpc("turn/start", { threadId, model, input: [{ type: "text", text: "test-" + marker, text_elements: [] }] });
    const result = await wait(completion.promise);
    assert.equal(result.status, "completed", result.error?.message);
  };
  const a = await start(first);
  const b = await start(second);
  await Promise.all([turn(a, "A-first", first), turn(b, "B-first", second)]);
  await turn(a, "A-same", first);
  const inflight = turn(b, "B-long", second);
  try {
    await wait(Promise.race([blocked.promise, inflight]));
    await turn(a, "A-switch", second);
    assert.ok(finished.has(b), "switch interrupted other thread");
  } finally {
    release?.();
    await inflight;
  }
  await reconnect();
  const read = await rpc("thread/read", { threadId: a, includeTurns: false });
  assert.equal(read.thread.model, second);
  const resumed = await rpc("thread/resume", { threadId: a, excludeTurns: true });
  assert.equal(resumed.model, second);
  await turn(a, "A-cold");
  await turn(a, "A-return", first);
  assert.equal(expected.size, 0);
  console.log("Routing OK: same IDs, concurrent threads, in-flight switch, cold read + resume, round trip");
}
