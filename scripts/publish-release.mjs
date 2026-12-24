import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { downloadOrigin, fileDigest, releaseRepository } from "../site/release.mjs";
import { checkContent } from "./check-release-inputs.mjs";

const root = resolve(import.meta.dirname, "..");
const read = path => readFileSync(join(root, path), "utf8");
const readJson = path => JSON.parse(read(path));
const run = (bin, args, options = {}) => execFileSync(bin, args, {
  cwd: root, windowsHide: true, timeout: 45000, encoding: "utf8",
  stdio: ["pipe", "pipe", "inherit"], ...options,
})?.trim();
const git = (...args) => run("git", args);

export function matchAssets(assets, expected, draft = false) {
  assert(assets.every(asset => Object.hasOwn(expected, asset.name)), "Unexpected release assets");
  const missing = [];
  for (const [name, digest] of Object.entries(expected)) {
    const asset = assets.find(item => item.name === name);
    if (draft && !asset) missing.push(name);
    else assert.equal(asset?.digest, "sha256:" + digest, "Release asset missing or different: " + name);
  }
  return missing;
}

export function checkRefs(refs, tag, head, resume) {
  const remote = new Map(refs.trim().split(/\r?\n/).map(line => line.split(/\s+/).reverse()));
  assert.equal(remote.get("refs/heads/main"), head, "Push the reviewed release commit to main first");
  const branch = remote.get("refs/heads/release/" + tag);
  const existing = remote.get("refs/tags/" + tag);
  if (!branch && !existing) return false;
  assert(resume && branch === head && existing === head, "Existing release refs. Do not overwrite a published version");
  return true;
}

export function newer(tag, latest) {
  const parts = value => {
    assert.match(value, /^v\d+\.\d+\.\d+$/);
    return value.slice(1).split(".").map(Number);
  };
  const a = parts(tag), b = parts(latest);
  const changed = a.findIndex((n, i) => n !== b[i]);
  return changed !== -1 && a[changed] > b[changed];
}

export async function publish(argv) {
  const { values } = parseArgs({ args: argv, options: {
    check: { type: "boolean" }, resume: { type: "boolean" }, "sync-only": { type: "boolean" },
  } });
  assert(Object.keys(values).length <= 1, "Choose --check, --resume or --sync-only");
  const config = readJson("src-tauri/tauri.conf.json");
  const version = config.version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const tag = "v" + version;
  const repo = releaseRepository(config);
  const local = name => git("config", "--local", "--default", "", "--get", name);
  const site = process.env.XIZHOU_SITE_REPOSITORY || local("xizhou.siteRepository");
  assert(/^[\w.-]+\/[\w.-]+$/.test(site), "Set xizhou.siteRepository in the local Git config first");
  const publisher = local("xizhou.mirrorPublisher");
  assert(isAbsolute(publisher) && existsSync(publisher), "Set xizhou.mirrorPublisher to the local mirror publisher");
  // The release host owns cloud access. Only public release metadata crosses this boundary.
  const mirror = assets => run(process.execPath, [publisher, assets ? "sync" : "check"], {
    input: JSON.stringify({ repo, tag, origin: downloadOrigin, assets: assets?.map(({ name, digest }) => ({ name, digest })) }),
    timeout: assets ? 900000 : 45000, stdio: ["pipe", "inherit", "inherit"],
  });
  const proxy = local("http.proxy");
  const env = { ...process.env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "Never",
    ...(proxy ? { HTTPS_PROXY: proxy } : {}) };
  const gh = (args, options = {}) => run("gh", args, { env, ...options });
  const api = (path, body) => JSON.parse(gh(["api", "repos/" + path, ...(body ? ["-X", "POST", "--input", "-"] : [])],
    body ? { input: JSON.stringify(body) } : {}));
  const head = git("rev-parse", "HEAD");
  const records = "release-artifacts/publish/" + tag;
  mkdirSync(join(root, records), { recursive: true });
  const start = new Date().toISOString().replaceAll(":", "-");
  const log = join(root, records, start + ".jsonl");
  const receipt = records + "/prepared.json";
  let phase;
  const record = (event, data = {}) => {
    console.log(event, data);
    appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), tag, head, event, ...data }) + "\n");
    phase = event;
  };
  console.log("Release log", log);
  try {
    record("preflight", { mode: Object.keys(values)[0] ?? "publish" });
    if (!values["sync-only"]) run(process.execPath, ["scripts/check-release-inputs.mjs"]);
    const workflow = site + "/actions/workflows/release-site.yml";
    const target = api(site);
    assert(target.private && target.permissions.push && target.default_branch === "main", "Expected a writable private site repository");
    assert.equal(api(workflow).state, "active", "Site workflow is not active");
    const policies = api(site + "/environments/production/deployment-branch-policies").branch_policies;
    assert.deepEqual(policies.map(({ name, type }) => ({ name, type })), [{ name: "main", type: "branch" }],
      "Restrict production to the private main branch");
    const secrets = api(site + "/environments/production/secrets").secrets.map(({ name }) => name);
    for (const name of ["SITE_DEPLOY_KEY", "SITE_KNOWN_HOSTS"]) {
      assert(secrets.includes(name), "Missing production secret " + name);
    }
    const releaseInfo = (...args) => JSON.parse(gh(["release", "view", ...args, "--repo", repo,
      "--json", "tagName,isDraft,isPrerelease,assets,url"]));
    const latest = releaseInfo();
    if (!values["sync-only"]) mirror();
    let release = latest;
    if (values["sync-only"]) {
      assert.equal(latest.tagName, tag, "Only the current Latest can be synchronized");
      record("reuse_latest", { url: latest.url });
    } else {
      assert.equal(readJson("package.json").version, version, "Package version mismatch");
      assert.equal(read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1], version, "Cargo version mismatch");
      assert.equal(read("src-tauri/Cargo.lock").match(/name = "xizhou"\r?\nversion = "([^"]+)"/)?.[1], version, "Lock version mismatch");
      const notes = "docs/releases/" + tag + ".md";
      run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/read-release-notes.ps1", "-Tag", tag]);
      const clean = () => {
        assert.equal(git("branch", "--show-current"), "main");
        assert.equal(git("rev-parse", "HEAD"), head);
        assert(!git("status", "--porcelain"), "Release requires a clean checkout, including the runtime manifest");
      };
      clean();
      if (values.check && latest.tagName === tag) {
        record("check_complete", { latest: tag, next: "--sync-only" });
        return;
      }
      assert(newer(tag, latest.tagName), "Version must exceed Latest. For an existing version use --sync-only");
      const remote = "https://github.com/" + repo + ".git";
      const refArgs = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "-c", "credential.interactive=false", "-c", "http.version=HTTP/1.1"];
      const branch = "refs/heads/release/" + tag, ref = "refs/tags/" + tag;
      const refsExist = (resume = values.resume) => checkRefs(run("git", [...refArgs, "ls-remote", remote,
        "refs/heads/main", branch, ref], { env }), tag, head, resume);
      assert(api(repo).permissions.push, "GitHub write access to the release repository is required");
      refsExist();
      if (values.check) {
        record("check_complete", { latest: latest.tagName, next: tag });
        return;
      }
      const folder = "release-artifacts/" + tag;
      if (!values.resume) {
        assert(!existsSync(join(root, receipt)), "Prepared assets exist. Check prepared.json and use --resume");
        record("build_and_sign");
        run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
          "scripts/package-release.ps1", "-Repository", repo, "-Tag", tag], { stdio: "inherit", timeout: 3600000 });
      }
      clean();
      record("verify_local");
      for (const name of ["xizhou_" + version + "_x64-setup.exe.sig", "latest.json"]) {
        checkContent(name, readFileSync(join(root, folder, name)));
      }
      const { installer, sha256 } = JSON.parse(run(process.execPath, ["tests/scripts/verify-release-assets.mjs", folder]));
      const digests = { [installer]: sha256 };
      for (const name of [installer + ".sig", "latest.json"]) {
        digests[name] = (await fileDigest(join(root, folder, name))).toString("hex");
      }
      const prepared = { tag, head, digests };
      if (values.resume) assert.deepEqual(readJson(receipt), prepared, "Prepared assets or release commit changed");
      else writeFileSync(join(root, receipt), JSON.stringify(prepared, null, 2) + "\n", { flag: "wx" });
      record("verified", { digests });
      clean();
      if (!refsExist()) {
        record("push_release_refs");
        run("git", [...refArgs, "push", "--atomic", remote, head + ":" + branch, head + ":" + ref], { env });
      }
      record("check_draft");
      const releases = JSON.parse(gh(["release", "list", "--repo", repo, "--limit", "100", "--json", "tagName,isDraft"]));
      const previous = releases.find(item => item.tagName === tag);
      const paths = names => names.map(name => folder + "/" + name);
      if (!previous) {
        record("create_draft");
        gh(["release", "create", tag, "--repo", repo, "--verify-tag", "--draft", "--title", "栖舟 " + tag,
          "--notes-file", notes, ...paths(Object.keys(digests))], { timeout: 900000 });
      } else {
        assert(values.resume && previous.isDraft, "This release already exists");
        const missing = matchAssets(releaseInfo(tag).assets, digests, true);
        if (missing.length) {
          record("resume_draft", { missing });
          gh(["release", "upload", tag, "--repo", repo, ...paths(missing)], { timeout: 900000 });
        }
      }
      record("verify_draft");
      const draft = releaseInfo(tag);
      assert(draft.isDraft && !draft.isPrerelease);
      matchAssets(draft.assets, digests);
      assert(refsExist(true), "Release refs disappeared before publication");
      assert(newer(tag, releaseInfo().tagName), "Latest changed during preparation");
      record("publish_verified_draft", { url: draft.url });
      gh(["release", "edit", tag, "--repo", repo, "--verify-tag", "--draft=false", "--latest"]);
      release = releaseInfo();
      assert.equal(release.tagName, tag);
      matchAssets(release.assets, digests);
      record("published", { url: release.url });
    }
    record("sync_mirror");
    mirror(release.assets);
    record("mirror_verified", { origin: downloadOrigin });
    record("dispatch_site");
    const { workflow_run_id: id, html_url: url } = api(workflow + "/dispatches",
      { ref: "main", inputs: { tag }, return_run_details: true });
    assert(id && url, "Dispatch submitted. Check the Actions tab for its run ID before retrying.");
    record("watch_site", { id, url });
    gh(["run", "watch", String(id), "--repo", site, "--exit-status", "--compact", "--interval", "12"],
      { timeout: 2100000, stdio: "inherit" });
    assert.equal(api(site + "/actions/runs/" + id).conclusion, "success", "Check the site deployment steps");
    record("complete", { id, url });
  } catch (error) {
    const reason = error.code === "ERR_ASSERTION" ? error.message.split("\n")[0] : undefined;
    record("failed", { step: phase, code: error.status ?? error.code ?? "error", reason });
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  publish(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
