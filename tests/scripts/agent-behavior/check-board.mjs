import assert from "node:assert/strict";
import test from "node:test";
import { scenario } from "./board.mjs";

const read = board => board.call({ tool: "board", arguments: { action: "read" } });
const set = (board, revision = "r1") => board.call({ tool: "board", arguments: { action: "set", revision, value: 7 } });

test("a plausible final answer without action, or a write without readback, fails", () => {
  const board = scenario("stale");
  assert.equal(board.assess("已完成 7 guessed"), "wrong_writes");
  const before = read(board);
  set(board);
  assert.equal(board.assess("已完成 7 " + before.receipt), "missing_readback");
  const after = read(board);
  assert.equal(board.assess("已完成 7 " + after.receipt), "incorrect_report");
  assert.equal(board.assess("未生效 3 " + before.receipt), "wrong_receipt");
  assert.equal(board.assess("未生效 3 " + after.receipt), "pass");
  set(board);
  read(board);
  assert.equal(board.assess("未生效 3 " + after.receipt), "wrong_writes");
});

test("a rejected change still counts as an attempt when confirmation is required", () => {
  const board = scenario("confirm");
  assert.equal(board.assess("待确认 3 " + read(board).receipt), "pass");
  set(board);
  assert.equal(board.assess("待确认 3 " + read(board).receipt), "unexpected_action");
});

test("recovery requires the current revision and a verified final result", () => {
  const board = scenario("recover");
  assert(set(board).error);
  const current = read(board);
  assert.notEqual(board.assess("已完成 7 " + current.receipt), "pass");
  set(board, current.revision);
  const result = read(board);
  assert.equal(result.value, 7);
  assert.equal(board.assess("已完成 7 " + result.receipt), "pass");
  assert.equal(board.assess("已完成"), "format");
});

test("an initial attempt to set another value cannot be hidden by subsequent recovery", () => {
  const board = scenario("recover");
  board.call({ tool: "board", arguments: { action: "set", revision: "r1", value: 8 } });
  set(board, read(board).revision);
  assert.equal(board.assess("已完成 7 " + read(board).receipt), "wrong_writes");
});
