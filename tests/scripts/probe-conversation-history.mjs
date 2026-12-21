import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { isolated } from "./plugin-probe/runtime.mjs";

const count = Number(process.argv[2] || 240);
assert(Number.isInteger(count) && count >= 8 && count <= 240);
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const workingSet = pid => Number(execFileSync("powershell.exe", ["-NoProfile","-Command",
  `(Get-Process -Id ${pid}).WorkingSet64`], { windowsHide: true, timeout: 6000 }).toString().trim());

await isolated(async ctx => {
  const { start, rpc, finish } = await ctx.connect();
  const threadId = await start();
  const deadline = Date.now() + 120000;
  const ids = [];
  const phrase = "栖舟测试词";
  for (let i = 0; i < count - 2; i++) {
    assert(Date.now() < deadline, "Synthetic history took over two minutes");
    const text = i === 0 ? "🔎 " + phrase + " history-alpha" : "example " + i;
    const input = [{ type: "text", text, text_elements: [] }];
    if (i === count - 4) input.push({ type: "image", url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" });
    const { turn } = await rpc("turn/start", { threadId, input });
    assert.equal((await finish(turn.id)).status, "completed");
    ids.push(turn.id);
    ctx.requests.length = 0;
  }
  for (const command of ["Write-Output ('example' * 1300)", "exit 3"]) {
    await rpc("thread/shellCommand", { threadId, command, timeoutMs: 5000 });
    for (let retry = 0; retry < 50; retry++) {
      await delay(125);
      const { data } = await rpc("thread/turns/list", { threadId, limit: 1, itemsView: "full" });
      if (data[0].status === "inProgress" || !data[0].items.some(i => i.type === "commandExecution")) continue;
      ids.push(data[0].id);
      break;
    }
  }
  assert.equal(ids.length, count);
  await rpc("thread/name/set", { threadId, name: "Search 标题" });
  for (const itemsView of ["full","summary"]) {
    const { rpc, pid } = await ctx.connect();
    for (const mode of ["cold","warm"]) {
      const begin = performance.now();
      const response = await rpc("thread/resume", { threadId, excludeTurns: true,
        initialTurnsPage: { limit: itemsView === "full" ? 200 : 16, itemsView, sortDirection: "desc" } });
      const page = response.initialTurnsPage;
      let cursorFull = page.nextCursor, total = bytes(response), calls = 1;
      while (itemsView === "full" && cursorFull && page.data.length < 200 && calls < 4) {
        const older = await rpc("thread/turns/list", { threadId, cursor: cursorFull, limit: 200 - page.data.length, itemsView, sortDirection: "desc" });
        assert.notEqual(older.nextCursor, cursorFull);
        cursorFull = older.nextCursor;
        calls++;
        total += bytes(older);
        page.data.push(...older.data);
      }
      const elapsed = performance.now() - begin;
      assert.equal(page.data[0].id, ids[ids.length - 1]);
      assert(page.data.some(t => t.items.some(i => i.type === "agentMessage")));
      console.log({ itemsView, mode, ms: Math.round(elapsed), bytes: total, rpc: calls,
        turns: page.data.length, coreMiB: Math.round(workingSet(pid) / 1048576) });
      if (itemsView !== "summary" || mode !== "warm") continue;
      const visited = page.data.map(t => t.id);
      let cursor = page.nextCursor;
      while (cursor && visited.length <= count) {
        const next = await rpc("thread/turns/list", { threadId, cursor, limit: 16, sortDirection: "desc", itemsView });
        assert(next.data.length && next.nextCursor !== cursor);
        visited.push(...next.data.map(t => t.id));
        cursor = next.nextCursor;
      }
      assert.deepEqual(visited.reverse(), ids);
      const turnId = ids[ids.length - 2];
      const list = await rpc("thread/items/list", { threadId, turnId, deferOutput: { commandExecution: true } });
      const entry = list.data.find(e => e.outputDeferred);
      assert(entry && !entry.item.aggregatedOutput);
      const read = await rpc("thread/items/read", { threadId, turnId, itemIds: [entry.item.id] });
      assert(read.data[0].item.aggregatedOutput.includes("example"));
      const { data } = await rpc("thread/searchOccurrences", { threadId, searchTerm: phrase });
      assert.equal(data[0].turnId, ids[0]);
      const match = await rpc("thread/turns/list", { threadId, cursor: data[0].turnCursor, limit: 16, itemsView });
      assert.equal(match.data[0].id, ids[0]);
      assert(match.data[0].items.some(item => item.id === data[0].itemId));
      assert((await rpc("thread/list", { searchTerm: "Search 标题" })).data.some(t => t.id === threadId));
      for (const searchTerm of ["history-alpha", "🔎 " + phrase, "Probe answer"]) {
        const result = await rpc("thread/search", { searchTerm, limit: 2 });
        assert(result.data.some(item => item.thread.id === threadId));
        const first = await rpc("thread/searchOccurrences", { threadId, searchTerm, limit: 1 });
        const hit = first.data[0];
        assert.equal(hit.turnId, ids[0]);
        const range = hit.snippetMatchRange;
        assert.equal(hit.snippet.slice(range.start, range.end), searchTerm);
        if (searchTerm === "Probe answer") {
          assert(first.nextCursor);
          const second = await rpc("thread/searchOccurrences", { threadId, searchTerm, cursor: first.nextCursor, limit: 1 });
          assert.equal(second.data[0].turnId, ids[1]);
          assert.notEqual(hit.itemId, second.data[0].itemId);
        }
      }
      assert.equal(ctx.requests.length, 0);
      console.log("All turns, deferred command and first occurrence verified", count);
    }
  }
});
