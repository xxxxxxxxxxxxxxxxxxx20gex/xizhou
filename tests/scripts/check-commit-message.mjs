import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";

const directory = mkdtempSync(join(tmpdir(), "xizhou commit-"));
const file = join(directory, "COMMIT_EDITMSG");
after(() => rmSync(directory, { recursive: true, force: true }));

function check(message, expected) {
  writeFileSync(file, message);
  const result = spawnSync("git", [
    "-c", "core.hooksPath=.githooks", "hook", "run", "commit-msg", "--", file,
  ], { encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, expected, result.error?.message ?? result.stderr);
  if (expected !== 0) assert.match(result.stderr, /AGENTS\.md/);
}

test("接受模块、仓库级、发布与迁移说明", () => {
  check("fix(desktop-pet): 保留手动编辑\r\n\r\n原因：异步结果可能迟到。\r\n", 0);
  check("docs: 更新文档索引", 0);
  check("release: 发布 v0.5.0", 0);
  check("feat(api-v2)!: 更新协议\n\nBREAKING CHANGE: 先升级调用端", 0);
});

test("保留 Git 生成的合并、回滚和自动整理标题", () => {
  check("Merge branch 'main'", 0);
  check('Revert "旧标题"', 0);
  check("fixup! 旧标题", 0);
});

test("拒绝缺类型、缺范围、空描述、格式错误和无迁移说明的破坏性变更", () => {
  for (const message of [
    "更新代码", "unknown(ui): 更新图标", "fix: 修复侧聊", "fix(sideChat): 修复侧聊",
    "fix(pet): 保留草稿", "docs:   ", "docs: 更新文档\n缺少空行", "feat(api)!: 更改接口",
  ]) check(message, 1);
});
