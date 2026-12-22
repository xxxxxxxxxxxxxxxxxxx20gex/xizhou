import { describe, expect, it } from "vitest";
import { LiveTurns } from "./liveTurns";
import { thread, turn } from "./threadControllerFixtures";

describe("LiveTurns", () => {
  it("merges background deltas once and refuses a late start after completion", () => {
    const live = new LiveTurns();
    const ongoing = turn("a");
    const snapshot = thread("thread-1", { turns: [ongoing] });
    snapshot.status = { type: "active", activeFlags: [] };
    live.start(snapshot.id, ongoing);
    for (const delta of ["你", "好"]) {
      live.observe(snapshot.id, { type: "agentDelta", notification: { threadId: snapshot.id, turnId: "a", itemId: "answer", delta } });
    }
    live.restore(snapshot, true);
    live.restore(snapshot, true);
    expect(snapshot.turns[0].items).toEqual([expect.objectContaining({ text: "你好" })]);
    expect(live.restore({ ...snapshot, id: "unrelated" }, true)).toBeUndefined();
    live.finish(snapshot.id, { ...snapshot.turns[0], status: "completed" });
    expect(live.start(snapshot.id, ongoing)).toBe(false);
    live.restore(snapshot, false);
    expect(snapshot.turns[0].status).toBe("completed");
    expect(snapshot.status.type).toBe("idle");
    live.reset();
    expect(live.start(snapshot.id, ongoing)).toBe(true);
  });
});
