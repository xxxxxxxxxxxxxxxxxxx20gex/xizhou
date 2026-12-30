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
  const changes = [];
  let { rpc, turn } = await connect(msg => {
    if (msg.method === "project/changed") changes.push(msg.params);
    if (msg.method === "thread/settings/updated") settings.push(msg.params);
  });
  const workspace = { permissions: ":workspace", approvalPolicy: "on-request", approvalsReviewer: "user" };
  const roots = runtimeWorkspaceRoots.map(path => ({ path }));
  const { project: a } = await rpc("project/create", { name: "wave", roots, idempotencyKey: "a" });
  const metadata = { "xizhou.legacyRoots": JSON.stringify([cwd]) };
  const { project: b } = await rpc("project/create", { name: "网关消费展示", roots, metadata, idempotencyKey: "b" });
  assert.notEqual(a.id, b.id);
  const first = await rpc("project/list", { limit: 1 });
  const second = await rpc("project/list", { cursor: first.nextCursor, limit: 1 });
  assert.deepEqual(new Set([first.data[0].id, second.data[0].id]), new Set([a.id, b.id]));
  assert(changes.some(item => item.projectId === b.id));
  const independent = await rpc("thread/start", { cwd, projectId: a.id, ...workspace });
  assert.equal(independent.thread.projectId, a.id);
  assert.deepEqual(independent.sandbox.writableRoots, []);
  await turn(independent.thread.id);
  const start = await rpc("thread/start", { cwd, projectId: b.id, runtimeWorkspaceRoots, ...workspace });
  assert.equal(start.thread.projectId, b.id);
  const threadId = start.thread.id;
  assert.equal(start.cwd, cwd);
  assert.equal(start.sandbox.type, "workspaceWrite");
  assert.deepEqual(start.sandbox.writableRoots, [primary]);
  assert.deepEqual(visibleRoots(await turn(threadId)), runtimeWorkspaceRoots);

  const branch = await rpc("thread/fork", { threadId, runtimeWorkspaceRoots, ephemeral: false, excludeTurns: true });
  assert.equal(branch.thread.cwd, cwd);
  assert.equal(branch.thread.projectId, b.id);
  const owned = await rpc("thread/list", { projectId: b.id, archived: false });
  assert.deepEqual(new Set(owned.data.map(row => row.id)), new Set([threadId, branch.thread.id]));
  assert.equal((await rpc("thread/list", { projectId: null, cwd: [cwd] })).data.length, 0);
  assert.deepEqual(branch.sandbox.writableRoots, [primary]);
  const fork = await rpc("thread/fork", {
    threadId, cwd, runtimeWorkspaceRoots, ephemeral: true, excludeTurns: true, threadSource: "xizhou-side-chat", ...workspace,
  });
  assert.equal(fork.activePermissionProfile.id, workspace.permissions);
  assert.equal(fork.sandbox.type, "workspaceWrite");
  assert.deepEqual(fork.sandbox.writableRoots, [primary]);
  assert.equal(fork.approvalPolicy, workspace.approvalPolicy);
  assert.deepEqual(visibleRoots(await turn(fork.thread.id, [], workspace)), runtimeWorkspaceRoots);

  const sideSettings = () => settings.findLast(item => item.threadId === fork.thread.id).threadSettings;
  const narrowedSide = await turn(fork.thread.id, [], { ...workspace, runtimeWorkspaceRoots: [cwd] });
  assert(!visibleRoots(narrowedSide).includes(primary));
  assert.deepEqual(sideSettings().sandboxPolicy.writableRoots, []);
  for (const access of [
    { permissions: ":danger-full-access", approvalPolicy: "never", approvalsReviewer: "user" },
    { permissions: ":read-only", approvalPolicy: "on-request", approvalsReviewer: "auto_review" },
  ]) {
    await turn(fork.thread.id, [], access);
    const side = sideSettings();
    assert.equal(side.activePermissionProfile.id, access.permissions);
    assert.equal(side.approvalPolicy, access.approvalPolicy);
    assert.equal(side.approvalsReviewer, access.approvalsReviewer);
  }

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
  const renamed = await rpc("project/update", { projectId: b.id, name: "展示", roots: [{ path: primary }] });
  assert.deepEqual(renamed.project.metadata, metadata);
  assert.deepEqual(renamed.project.roots, [{ path: primary }]);
  ({ rpc, turn } = await connect());
  assert.equal((await rpc("thread/read", { threadId })).thread.projectId, b.id);
  assert.equal((await rpc("thread/read", { threadId: branch.thread.id })).thread.projectId, b.id);
  assert.equal((await rpc("thread/read", { threadId: independent.thread.id })).thread.projectId, a.id);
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
console.log("Project sources passed: shared roots, project IDs, model context, permissions, fork, hot update, restart and file search.");
