import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, createReadStream, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: {
  assets: { type: "string" }, check: { type: "boolean" }, publish: { type: "string" },
} });
assert(!(values.check && values.publish), "Choose either --check or --publish");
if (values.publish != null) assert.match(values.publish, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, "Expected an SSH host alias");
const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
const endpoint = config.plugins.updater.endpoints[0];
const [, project] = endpoint.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\/latest\/download\/latest\.json$/) ?? [];
assert(project, "Expected the GitHub updater endpoint");
const repo = "https://github.com/" + project;
const folder = resolve(values.assets ?? join(root, "release-artifacts/v" + config.version));
const output = join(root, "release-artifacts/site");
const run = (command, args, env) => execFileSync(command, args, {
  encoding: "utf8", cwd: root, windowsHide: true, timeout: 30000, env,
}).trim();
const { version, installer, sha256 } = JSON.parse(run(process.execPath, [
  "tests/scripts/verify-release-assets.mjs", folder,
]));
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(installer, "xizhou_" + version + "_x64-setup.exe");
const tag = "v" + version;
const file = join(folder, installer);
async function digest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

if (values.check || values.publish) {
  const proxy = run("git", ["config", "--local", "--default", "", "--get", "http.proxy"]);
  const latest = JSON.parse(run("gh", [
    "release", "view", "--repo", project, "--json", "tagName,assets",
  ], { ...process.env, GH_PROMPT_DISABLED: "1", ...(proxy && { HTTPS_PROXY: proxy }) }));
  assert.equal(latest.tagName, tag, "The latest GitHub release does not match the local version");
  for (const name of [installer, installer + ".sig", "latest.json"]) {
    const expected = name === installer ? sha256 : await digest(join(folder, name));
    assert.equal(latest.assets.find(asset => asset.name === name)?.digest, "sha256:" + expected,
      "GitHub asset missing or changed: " + name);
  }
  console.log("Verified GitHub Latest and all three assets:", tag);
}

const size = (statSync(file).size / 1048576).toFixed(1);
const fields = { repo, tag, installer, sha256, size };
const html = readFileSync(join(root, "site/index.html"), "utf8").replace(/{{(\w+)}}/g, (_, key) => {
  assert(Object.hasOwn(fields, key), "Unknown site field: " + key);
  return fields[key];
});
const assets = new Map([
  [installer, file],
  ["icon.svg", join(root, "assets/branding/xizhou-app-icon.svg")],
  ["cover.svg", join(root, "site/cover.svg")],
  ["preview.webp", join(root, "docs/assets/file-preview.webp")],
  ["tour.mp4", join(root, "docs/assets/tour.mp4")],
]);
mkdirSync(join(output, tag), { recursive: true });
for (const [name, source] of assets) copyFileSync(source, join(output, tag, name));
assert.equal(await digest(join(output, tag, installer)), sha256, "Installer changed during staging");
writeFileSync(join(output, "index.html.tmp"), html);
renameSync(join(output, "index.html.tmp"), join(output, "index.html"));
console.log(join(output, "index.html"), tag, size + " MiB");

if (values.publish) {
  // Only send the files generated above. Never serve the build tree or older working files.
  const files = ["index.html", ...Array.from(assets.keys(), name => tag + "/" + name)];
  const checks = [];
  for (const name of files) {
    const hash = name === tag + "/" + installer ? sha256 : await digest(join(output, name));
    checks.push(hash + "  " + name);
  }
  const deploy = readFileSync(join(root, "site/publish.sh"), "utf8").replaceAll("\r\n", "\n");
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const command = "systemd-run --user --quiet --wait --pipe --collect --expand-environment=no -p MemoryMax=96M -p CPUQuota=25% "
    + "-p TasksMax=12 -p RuntimeMaxSec=900 -p LimitCORE=0 /bin/bash -c " + quote(deploy)
    + " publish /srv/xizhou-download " + tag + " " + quote(checks.join("\n"));
  const options = { windowsHide: true, timeout: 920000 };
  const ssh = spawn("ssh", ["-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=10",
    "-oClearAllForwardings=yes", "-oForwardAgent=no", values.publish, command],
    { ...options, stdio: ["pipe", "inherit", "inherit"] });
  const tar = spawn("tar", ["-cf", "-", ...files], {
    ...options, cwd: output, stdio: ["ignore", "pipe", "inherit"],
  });
  const [[tarCode], [sshCode]] = await Promise.all([once(tar, "close"), once(ssh, "close"), pipeline(tar.stdout, ssh.stdin)]);
  assert.equal(tarCode, 0, "Site archive failed");
  assert.equal(sshCode, 0, "Site upload failed. Check the current page before retrying.");
  console.log("Static site synchronized:", tag);
}
