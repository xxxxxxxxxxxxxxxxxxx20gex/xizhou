import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isolated } from "./plugin-probe/runtime.mjs";

const input = text => [{ type: "text", text, text_elements: [] }];
await isolated(async ctx => {
  const { start, rpc, finish } = await ctx.connect();
  const threadId = await start();
  const held = ctx.holdNext();
  const { turn } = await rpc("turn/start", { threadId, input: input("hold") });
  try {
    await held.reached;
    const add = async key => (await rpc("thread/queue/add", {
      threadId, clientUserMessageId: "pending-" + key, input: input("test-" + key),
    })).queuedSubmission;
    const a = await add("A"), b = await add("B"), c = await add("C");
    const { queuedSubmission } = await rpc("thread/queue/update", {
      threadId, queuedSubmissionId: b.id, input: input("test-B2"),
    });
    assert.equal(queuedSubmission.id, b.id);
    assert.equal(queuedSubmission.clientUserMessageId, b.clientUserMessageId);
    await rpc("thread/queue/reorder", { threadId, queuedSubmissionIds: [c.id, a.id, b.id] });
    await assert.rejects(rpc("thread/queue/reorder", { threadId, queuedSubmissionIds: [b.id] }));
    const first = await rpc("thread/queue/list", { threadId, limit: 2 });
    assert.equal(first.data.length, 2);
    assert.ok(first.nextCursor);
    const last = await rpc("thread/queue/list", { threadId, cursor: first.nextCursor });
    assert.equal(last.nextCursor, null);
    assert.deepEqual([...first.data, ...last.data].map(i => i.input[0].text), ["test-C", "test-A", "test-B2"]);
  } finally { held.release(); }
  await finish(turn.id);
  for (let i = 0; i < 50 && ctx.requests.length < 4; i++) await delay(75);
  const { data } = await rpc("thread/turns/list", { threadId, itemsView: "full", sortDirection: "asc" });
  assert.deepEqual(data.flatMap(t => t.items.filter(i => i.type === "userMessage").map(i => i.content[0].text)), ["hold", "test-C", "test-A", "test-B2"]);
  assert.equal(ctx.requests.length, 4);
  console.log("Edited queue executed C, A, B2");
});

await isolated(async ctx => {
  const { start, rpc } = await ctx.connect();
  const threadId = await start();
  const held = ctx.holdNext();
  await rpc("turn/start", { threadId, input: input("hold") });
  try {
    await held.reached;
    const ids = [];
    for (const key of ["A", "B", "C"]) {
      const { queuedSubmission } = await rpc("thread/queue/add", { threadId, clientUserMessageId: key, input: input(key) });
      ids.push(queuedSubmission.id);
    }
    await rpc("thread/queue/update", { threadId, queuedSubmissionId: ids[1], input: input("B2") });
    await rpc("thread/queue/reorder", { threadId, queuedSubmissionIds: [ids[2], ids[0], ids[1]] });
    await ctx.stop();
  } finally { held.release(); }
  const next = await ctx.connect();
  await next.rpc("thread/resume", { threadId, excludeTurns: true });
  const { data } = await next.rpc("thread/queue/list", { threadId });
  assert.deepEqual(data.map(i => i.input[0].text), ["C", "A", "B2"]);
  console.log("Queue survived same-home Core restart");
});
