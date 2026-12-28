import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isolated } from "./plugin-probe/runtime.mjs";

// Check what the model actually sees, including the latest environment after a source is removed.
function visibleRoots({ payload }) {
  const context = payload.input.flatMap(item => item.content ?? [])
    .findLast(part => part.text?.includes("<environment_context>"));
  assert(context, "Missing environment context");
  const roots = context.text.match(/<workspace_roots>(.*?)<\/workspace_roots>/s)?.[1] ?? "";
  return Array.from(roots.matchAll(/<root>(.*?)<\/root>/g), match => match[1]);
}

await isolated(async ({ connect, cwd }) => {
  const primary = join(dirname(cwd), "来源");
  await mkdir(primary);
  const runtimeWorkspaceRoots = [primary, cwd];
  const settings = [];
  let { rpc, turn } = await connect(msg => {
    if (msg.method === "thread/settings/updated") settings.push(msg.params);
  });
  const start = await rpc("thread/start", { cwd, runtimeWorkspaceRoots, permissions: ":workspace", approvalPolicy: "on-request" });
  const threadId = start.thread.id;
  assert.equal(start.cwd, cwd);
  assert.equal(start.sandbox.type, "workspaceWrite");
  assert.deepEqual(start.sandbox.writableRoots, [primary]);
  assert.deepEqual(visibleRoots(await turn(threadId)), runtimeWorkspaceRoots);

  const branch = await rpc("thread/fork", { threadId, runtimeWorkspaceRoots, ephemeral: false, excludeTurns: true });
  assert.equal(branch.thread.cwd, cwd);
  assert.deepEqual(branch.sandbox.writableRoots, [primary]);
  const fork = await rpc("thread/fork", {
    threadId, cwd, runtimeWorkspaceRoots, ephemeral: true, excludeTurns: true, permissions: ":read-only", approvalPolicy: "never",
  });
  assert.equal(fork.activePermissionProfile.id, ":read-only");
  assert.equal(fork.sandbox.type, "readOnly");
  assert.equal(fork.sandbox.networkAccess, false);
  assert.deepEqual(visibleRoots(await turn(fork.thread.id)), runtimeWorkspaceRoots);

  assert(!visibleRoots(await turn(fork.thread.id, [], { runtimeWorkspaceRoots: [cwd] })).includes(primary));
  const side = settings.findLast(item => item.threadId === fork.thread.id).threadSettings;
  assert.equal(side.sandboxPolicy.type, "readOnly");
  assert.equal(side.approvalPolicy, "never");

  const local = { environmentId: "local", cwd, runtimeWorkspaceRoots: [cwd] };
  await rpc("thread/settings/update", { threadId, environments: [local] });
  const narrowed = visibleRoots(await turn(threadId));
  assert(!narrowed.includes(primary));
  const current = settings.findLast(item => item.threadId === threadId).threadSettings;
  assert.deepEqual(current.environments, [local]);
  assert.equal(current.activePermissionProfile.id, ":workspace");
  assert.deepEqual(current.sandboxPolicy.writableRoots, []);

  await rpc("thread/settings/update", { threadId, environments: [{ ...local, runtimeWorkspaceRoots }] });
  assert.deepEqual(visibleRoots(await turn(threadId)), runtimeWorkspaceRoots);
  ({ rpc, turn } = await connect());
  const resumed = await rpc("thread/resume", { threadId, excludeTurns: true, runtimeWorkspaceRoots: [cwd] });
  assert.deepEqual(resumed.thread.environments, [local]);
  assert.deepEqual(resumed.sandbox.writableRoots, []);
  assert(!visibleRoots(await turn(threadId)).includes(primary));

  const full = await rpc("thread/start", { cwd, runtimeWorkspaceRoots, permissions: ":danger-full-access", approvalPolicy: "never" });
  assert.equal(full.sandbox.type, "dangerFullAccess");
  assert.deepEqual(visibleRoots(await turn(full.thread.id)), runtimeWorkspaceRoots);
  await rpc("thread/settings/update", { threadId: full.thread.id, permissions: ":workspace", approvalPolicy: "on-request" });
  await turn(full.thread.id);
  const switched = await rpc("thread/resume", { threadId: full.thread.id, excludeTurns: true });
  assert.deepEqual(switched.sandbox.writableRoots, [primary]);

  for (const folder of runtimeWorkspaceRoots) await writeFile(join(folder, "view-alpha.md"), "");
  const { files } = await rpc("fuzzyFileSearch", { roots: runtimeWorkspaceRoots, query: "view-alpha" });
  assert.deepEqual(new Set(files.map(file => file.root)), new Set(runtimeWorkspaceRoots));
});
console.log("Project sources passed: model context, permissions, fork, hot update, restart and file search.");
