import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isolated } from "./plugin-probe/runtime.mjs";

await isolated(async ctx => {
  for (const existing of [false, true]) {
    for (const delayed of [false, true]) {
      const started = [];
      const { rpc, start, turn, finish } = await ctx.connect(event => {
        if (event.method === "turn/started") started.push(event.params.turn.id);
      });
      const threadId = await start();
      if (existing) await turn(threadId);
      started.length = 0;
      const before = ctx.requests.length;
      const held = ctx.holdNext();
      const set = change => rpc("thread/goal/set", { threadId, origin: "user", ...change });
      const model = "gpt-6-sol";
      try {
        await rpc("thread/settings/update", {
          threadId, model, effort: "high", summary: "auto", disabledPluginIds: ["demo@local"],
          collaborationMode: { mode: "default", settings: { model, reasoning_effort: "high", developer_instructions: null } },
        });
        if (delayed) await delay(120);
        const result = await set({ objective: "Check a synthetic goal.", status: "active" });
        assert.equal(result.goal.status, "active");
        await held.reached;
        assert.equal(ctx.requests[before].payload.model, model);
        assert.equal(ctx.requests[before].payload.reasoning.effort, "high");
        assert.equal((await set({ status: "paused", tokenBudget: 10000 })).goal.tokenBudget, 10000);
      } finally {
        held.release();
      }
      assert.equal(started.length, 1);
      assert.equal((await finish(started[0])).status, "completed");
      const edited = await set({ objective: "Check another synthetic goal.", status: "paused", tokenBudget: null });
      assert.equal(edited.goal.tokenBudget, null);
      const reconnected = await ctx.connect();
      await reconnected.rpc("thread/resume", { threadId, excludeTurns: true });
      const { goal } = await reconnected.rpc("thread/goal/get", { threadId });
      assert.equal(goal.status, "paused");
      assert.equal(goal.objective, edited.goal.objective);
      assert.equal(ctx.requests.length - before, 1);
      console.log({ existing, delayed, turns: started.length, requests: ctx.requests.length - before });
    }
  }
}, process.argv[2]);
