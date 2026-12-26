import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { checkBinary, checkContent, checkResources } from "../../scripts/check-release-inputs.mjs";

const root = realpathSync.native(resolve(import.meta.dirname, "../.."));
const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const bundled = config.bundle.resources;
const sample = "sk-" + "X".repeat(40);

function fixture(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "xizhou-privacy-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Only named, versioned skill and plugin resources can ship", () => {
  const indexed = execFileSync("git", ["ls-files", "-z", "--", "bundled/skills", "bundled/builtin-plugins"],
    { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  assert.deepEqual(bundled.filter(name => name.startsWith("../bundled/")).sort(), indexed.map(name => "../" + name).sort());
  checkResources(root, bundled);
  checkContent("public key", Buffer.from(config.plugins.updater.pubkey));
});

test("Unlisted local files stay out, credential files and linked directories cannot be listed", t => {
  const project = fixture(t);
  const files = join(project, "bundled/skills");
  mkdirSync(files, { recursive: true });
  mkdirSync(join(project, "src-tauri"));
  writeFileSync(join(files, "SKILL.md"), "normal");
  const privateFiles = ["auth.json", "config.toml", "credentials.json", "secrets.yaml", "image-gen.json", "profile.local"];
  for (const file of privateFiles) writeFileSync(join(files, file), "{}");
  writeFileSync(join(files, ".env.local"), sample);
  checkResources(project, ["../bundled/skills/SKILL.md"]);
  for (const file of [...privateFiles, ".env.local", "*", "../other"]) {
    assert.throws(() => checkResources(project, ["../bundled/skills/" + file]));
  }
  assert.throws(() => checkResources(project, ["../bundled/skills"]));
  symlinkSync(files, join(project, "bundled/builtin-plugins"), "junction");
  assert.throws(() => checkResources(project, ["../bundled/builtin-plugins/SKILL.md"]), /ordinary files/);
});

test("Reject credential markers without echoing them or blocking public documentation", () => {
  for (const value of [sample, "github_pat_" + "f".repeat(48), "-----BEGIN " + "OPENSSH PRIVATE KEY-----",
    Buffer.from("untrusted comment: minisign encrypted secret key\nfixture").toString("base64"),
    "Bearer " + "F".repeat(32), "cfast_" + "F".repeat(32), "AKID" + "F".repeat(32),
    "XIZHOU_KEY_NATIVE_123=" + "F".repeat(20), "CS_MCP_ABCD=" + "F".repeat(24),
    "IMAGE_GEN_STUDIO_API_KEY=" + "F".repeat(20), "TENCENTCLOUD_SECRET_KEY=" + "F".repeat(32),
    '{"secretId":"' + "F".repeat(20) + '"}', "AMAP_MAPS_API_KEY=" + "F".repeat(32),
    'api_key = "' + "D".repeat(30) + '"', "https://user:fixture@example.test/"]) {
    assert.throws(() => checkContent("SKILL.md", Buffer.from(value)), error =>
      error.message.includes("SKILL.md") && !error.message.includes(value));
  }
  checkContent("docs", Buffer.from("Configure OPENAI_API_KEY. https://github.com/example/app"));
  checkContent("UI", Buffer.from('legacy?"XIZHOU_KEY_LEGACY":"XIZHOU_KEY_COMPAT"'));
  checkContent("guide", Buffer.from("api_key = $IMAGE_GEN_STUDIO_API_KEY"));
  const home = "C:\\Users\\dummy";
  for (const encoding of ["utf8", "utf16le"]) {
    assert.throws(() => checkBinary(Buffer.from(home + "\\.cargo\\pkg", encoding), home), /profile path/);
  }
  checkBinary(Buffer.from("/home/.cargo/registry/"), home);
});

test("Debug preflight blocks credentials and the installer also requires committed skill resources", t => {
  assert(config.build.beforeBuildCommand.includes("node scripts/check-release-inputs.mjs --frontend"));
  const project = fixture(t);
  const script = "scripts/check-release-inputs.mjs";
  cpSync(join(root, script), join(project, script));
  mkdirSync(join(project, "src-tauri/target/release"), { recursive: true });
  mkdirSync(join(project, "dist"));
  mkdirSync(join(project, "bundled/skills/test"), { recursive: true });
  writeFileSync(join(project, "src-tauri/target/release/xizhou.exe"), "inert fixture");
  const resource = "bundled/skills/test/SKILL.md";
  const file = join(project, resource);
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({ bundle: { resources: ["../" + resource] } }));
  const options = { cwd: project, stdio: "pipe" };
  const run = mode => execFileSync(process.execPath, [script, mode], options);
  writeFileSync(file, sample);
  for (const mode of ["--resources", "--frontend", "--built"]) {
    assert.throws(() => run(mode), error => error.stderr.includes("SKILL.md") && !error.stderr.includes(sample));
  }
  const git = (...args) => execFileSync("git", args, options);
  git("init", "-q");
  writeFileSync(file, "clean");
  git("add", resource);
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false",
    "-c", "core.hooksPath=disabled", "commit", "-qm", "test");
  run("--built");
  writeFileSync(file, "local edit");
  run("--frontend");
  assert.throws(() => run("--built"), error => error.stderr.includes("Local changes"));
  git("add", resource);
  assert.throws(() => run("--built"), error => error.stderr.includes("Local changes"));
  writeFileSync(join(project, "bundled/skills/test/untracked.md"), "local");
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({
    bundle: { resources: ["../" + resource, "../bundled/skills/test/untracked.md"] },
  }));
  assert.throws(() => run("--built"), error => error.stderr.includes("committed file list"));
});

test("The actual beforeBundle hook rejects generated UI credentials without logging them", t => {
  const project = fixture(t);
  const release = JSON.parse(readFileSync(join(root, "src-tauri/tauri.release.conf.json"), "utf8"));
  assert.equal(release.bundle.createUpdaterArtifacts, false);
  assert.equal(release.build.beforeBundleCommand, "node scripts/check-release-inputs.mjs --built");
  const script = "scripts/check-release-inputs.mjs";
  cpSync(join(root, script), join(project, script));
  mkdirSync(join(project, "src-tauri/target/release"), { recursive: true });
  mkdirSync(join(project, "dist/assets"), { recursive: true });
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({ bundle: { resources: [] } }));
  writeFileSync(join(project, "src-tauri/target/release/xizhou.exe"), "inert fixture");
  const run = () => execFileSync(process.execPath, [script, "--built"], { cwd: project, stdio: "pipe" });
  const file = join(project, "dist/assets/ui.js");
  writeFileSync(file, sample);
  assert.throws(run, error => error.status === 1 && error.stderr.includes("ui.js") && !error.stderr.includes(sample));
  writeFileSync(file, "normal");
  run();
});

test("Preflight checks the whole release note and omits the value from diagnostics", t => {
  const project = fixture(t);
  const script = "scripts/check-release-inputs.mjs";
  cpSync(join(root, script), join(project, script));
  mkdirSync(join(project, "src-tauri"));
  mkdirSync(join(project, "docs/releases"), { recursive: true });
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({ version: "1.2.3", bundle: { resources: [] } }));
  writeFileSync(join(project, "docs/releases/v1.2.3.md"), "# v1.2.3\n## Notes\n- Update\n## Appendix\n" + sample);
  assert.throws(() => execFileSync(process.execPath, [script], { cwd: project, stdio: "pipe" }),
    error => error.status === 1 && error.stderr.includes("v1.2.3.md") && !error.stderr.includes(sample));
});

test("Incremental Debug sync ignores unlisted sources and removes stale copies", t => {
  const project = fixture(t);
  const script = "scripts/sync-debug-skills.mjs";
  for (const file of [script, "scripts/check-release-inputs.mjs"]) cpSync(join(root, file), join(project, file));
  const src = join(project, "bundled/skills/example");
  const out = join(project, "src-tauri/target/debug/_up_/bundled/skills/example");
  const plugin = join(project, "src-tauri/target/debug/_up_/bundled/builtin-plugins");
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, "private.local"), sample);
  for (const dir of [src, out]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "normal");
    writeFileSync(join(dir, "private.local"), sample);
  }
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({
    bundle: { resources: ["../bundled/skills/example/SKILL.md"] },
  }));
  execFileSync(process.execPath, [script], { cwd: project, stdio: "pipe" });
  assert(existsSync(join(src, "private.local")) && existsSync(join(out, "SKILL.md")));
  assert(!existsSync(join(out, "private.local")));
  assert(!existsSync(join(plugin, "private.local")));
});

test("Windows packaging isolates secrets and restores the caller even on failure", { skip: process.platform !== "win32" }, t => {
  const project = fixture(t);
  for (const name of ["build-installer.ps1", "rename-installer.ps1"]) {
    cpSync(join(root, "scripts", name), join(project, "scripts", name));
  }
  mkdirSync(join(project, "src-tauri/target/release/bundle/nsis"), { recursive: true });
  writeFileSync(join(project, "src-tauri/tauri.conf.json"), JSON.stringify({ version: "1.0.0", productName: "demo" }));
  cpSync(join(root, "tests/scripts/fixture-installer.ps1"), join(project, "fixture.ps1"));
  execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "fixture.ps1"],
    { cwd: project, stdio: "pipe" });
});
