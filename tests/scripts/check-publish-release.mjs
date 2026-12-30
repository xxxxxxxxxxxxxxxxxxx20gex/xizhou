import "./check-package-privacy.mjs";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { Window } from "happy-dom";
import { checkRefs, matchAssets, newer } from "../../scripts/publish-release.mjs";
import { demoDirectory, demoFiles, releaseRepository, renderPage } from "../../site/release.mjs";

const root = resolve(import.meta.dirname, "../..");
const head = "a".repeat(40);
const tag = "v1.0.0";
const main = head + "\trefs/heads/main";
const pushed = main + "\n" + head + "\trefs/heads/release/" + tag + "\n" + head + "\trefs/tags/" + tag;

test("The download page references a complete demo bundle and immutable release downloads", () => {
  const template = readFileSync(join(root, "site/index.html"), "utf8");
  const repo = "https://github.com/example/xizhou";
  const installer = "xizhou_1.0.0_x64-setup.exe";
  const sha256 = "b".repeat(64);
  const source = join(root, "site/voyage");
  const bundle = demoDirectory(source);
  assert.match(bundle, /^demo-[a-f0-9]{20}$/);
  const html = renderPage(template, { repo, tag, installer, bytes: 123456, sha256, bundle });
  const files = Array.from(html.matchAll(/(?:href|src)="\.\/demo-[a-f0-9]+\/([^"]+)"/g), match => match[1]);
  for (const name of demoFiles) {
    const bytes = readFileSync(join(source, name));
    if (name.endsWith(".webp")) assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    if (name === "base.css") {
      const previews = [...bytes.toString().matchAll(/url\([\w-]+\.webp\),\s*url\("data:image\/webp;base64,([^"]+)"\)/g)];
      assert.equal(previews.length, 4, "Both themes need inline previews for pencil and paint");
      for (const [, data] of previews) assert.equal(Buffer.from(data, "base64").toString("ascii", 8, 12), "WEBP");
    }
    if (name.endsWith(".css")) {
      for (const match of bytes.toString().matchAll(/url\(["']?([\w.-]+)["']?\)/g)) files.push(match[1]);
    }
  }
  assert.deepEqual(new Set(files), new Set(demoFiles));
  assert.equal(html.match(/data-output=/g).length, 7);
  assert.equal(html.match(/role="tab"/g).length, 5);
  assert(!html.includes("{{"));
  assert(html.includes('href="./' + tag + "/" + installer + '" download'));
  assert.match(html, /href="https:\/\/www\.feishu\.cn\/docx\/[A-Za-z0-9]+"[^>]*>飞书下载/);
  const primary = repo + "/releases/download/" + tag + "/" + installer;
  assert.equal(html.split('class="cta" href="' + primary + '"').length, 3);
  assert.equal(html.split('href="' + primary + '"').length, 3);
  assert(html.includes('src="./' + tag + '/tour.mp4"'));
  assert(html.includes('data-sha256="' + sha256 + '"'));
  assert(!html.includes("Get-FileHash"));
  assert.throws(() => renderPage("{{unexpected}}", {}), /Unknown site field/);
});

test("Release and site publishing share the GitHub updater repository", () => {
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json")));
  assert.equal(releaseRepository(config), "xxxxxxxxxxxxxxxxxxx20gex/xizhou");
  config.plugins.updater.endpoints = ["https://example.com/latest.json"];
  assert.throws(() => releaseRepository(config), /GitHub updater endpoint/);
});

function openDownloadPage(t, clipboard) {
  const window = new Window();
  t.after(() => window.close());
  const { document } = window;
  const template = readFileSync(join(root, "site/index.html"), "utf8");
  document.write(template.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link [^>]*>/g, ""));
  const scripts = [...template.matchAll(/<script src="\.\/{{bundle}}\/([\w.-]+)"/g)];
  runInNewContext(scripts.map(([, name]) => readFileSync(join(root, "site/voyage", name), "utf8")).join("\n"), {
    document, navigator: { clipboard },
    matchMedia: window.matchMedia.bind(window), IntersectionObserver: window.IntersectionObserver,
    addEventListener: window.addEventListener.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window), setTimeout: window.setTimeout.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window), performance,
    Option: function (text) {
      const option = document.createElement("option");
      option.textContent = text;
      return option;
    },
  });
  return document;
}

test("Each bundled standalone skill has a selectable example that copies only its question", async t => {
  let copied;
  const clipboard = { writeText: async text => { copied = text; } };
  const document = openDownloadPage(t, clipboard);
  const choices = [...document.querySelectorAll("#skills input")];
  const copy = document.querySelector(".copy-prompt");
  const { bundle } = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json")));
  const shipped = bundle.resources.flatMap(path => path.match(/^\.\.\/bundled\/skills\/([^/]+)\/SKILL\.md$/)?.[1] ?? []);
  assert(shipped.length);
  assert.deepEqual(choices.map(input => input.getAttribute("aria-controls")).sort(), shipped.sort());
  assert(document.querySelector('nav a[href="#skills"]'));
  assert(choices[0].checked);
  for (const choice of choices) {
    choice.click();
    const active = document.querySelectorAll("#skills article:not([hidden])");
    assert.equal(active.length, 1);
    assert.equal(active[0].id, choice.getAttribute("aria-controls"));
    assert.equal(copy.textContent, "复制提问");
    await copy.onclick();
    assert(copied && copied === active[0].querySelector("p").textContent);
    assert.equal(copy.textContent, "已复制");
  }
  const pending = Promise.withResolvers();
  clipboard.writeText = () => pending.promise;
  const previous = copy.onclick();
  choices[0].click();
  pending.resolve();
  await previous;
  assert.equal(copy.textContent, "复制提问");
  clipboard.writeText = async () => { throw new Error("denied"); };
  await copy.onclick();
  assert.equal(copy.textContent, "请手动复制");
  assert.equal(document.getSelection().toString(), document.querySelector("#image-gen p").textContent);
});

test("The QQ dialog copies only the visible group number and keeps it selectable on denial", async t => {
  let copied;
  const clipboard = { writeText: async text => { copied = text; } };
  const document = openDownloadPage(t, clipboard);
  const trigger = document.querySelector('footer [aria-controls="qq-group"]');
  const group = document.querySelector("#qq-group");
  const copy = group.querySelector(".group-number button");
  assert(!group.open);
  trigger.click();
  assert(group.open && !document.querySelector("#viewer").open);
  assert.equal(group.querySelector("a").href, "https://qm.qq.com/q/enxukcB3Ta");
  assert.match(group.querySelector(".group-qr").src, /^data:image\/webp;base64,/);
  await copy.onclick();
  assert.equal(copied, "760083670");
  assert.equal(copy.textContent, "已复制");
  group.querySelector(".group-heading button").click();
  assert(!group.open);
  trigger.click();
  assert.equal(copy.textContent, "复制群号");
  clipboard.writeText = async () => { throw new DOMException("denied", "NotAllowedError"); };
  await copy.onclick();
  assert.equal(document.getSelection().toString(), copied);
  assert.equal(copy.textContent, "请手动复制");
  group.click();
  assert(!group.open);
});

test("The tour ignores interrupted playback but offers a fallback for an unavailable video", async (t) => {
  const document = openDownloadPage(t);
  const video = document.querySelector("#media video");
  const fallback = document.querySelector("#media a");
  const replay = document.querySelector("[data-movie]");
  const close = document.querySelector("#viewer button");
  const pending = Promise.withResolvers();
  video.play = () => pending.promise;
  replay.click();
  close.click();
  video.play = async () => {};
  replay.click();
  pending.reject(new DOMException("interrupted", "AbortError"));
  await Promise.resolve();
  assert(!video.hidden && fallback.hidden);
  close.click();
  video.play = async () => { throw new DOMException("missing", "NotSupportedError"); };
  replay.click();
  await Promise.resolve();
  assert(video.hidden && !fallback.hidden);
  assert.equal(fallback.getAttribute("href"), video.getAttribute("src"));
  close.click();
  document.querySelector("#tab-4").click();
  assert.equal(document.querySelector("#deliver").download, "海鹦动作.zip");
  document.querySelector("#tab-3").click();
  document.querySelector(".choices button:last-child").click();
  assert.match(document.querySelector("#deliver").href, /indigo\.jpg$/);
});

test("Publishing cannot move an existing tag or branch, resume requires both exact refs", () => {
  assert(!checkRefs(main, tag, head, false));
  assert(checkRefs(pushed, tag, head, true));
  assert.throws(() => checkRefs(pushed, tag, head, false));
  assert.throws(() => checkRefs(pushed.replaceAll(head, "b".repeat(40)), tag, head, true));
  assert.throws(() => checkRefs(pushed.split("\n").slice(0, 2).join("\n"), tag, head, true));
  assert(newer("v0.10.0", "v0.9.8"));
  assert(!newer(tag, tag));
  assert(!newer("v0.9.8", "v0.10.0"));
  assert.throws(() => newer(tag + "-beta", tag));
});

test("Only absent draft assets can be filled in", () => {
  const expected = { "latest.json": "abc", "app.exe": "xyz" };
  const assets = [{ name: "latest.json", digest: "sha256:abc" }];
  assert.deepEqual(matchAssets(assets, expected, true), ["app.exe"]);
  assert.throws(() => matchAssets(assets, expected));
  assert.throws(() => matchAssets([{ name: "latest.json", digest: "sha256:wrong" }], expected, true));
  assert.throws(() => matchAssets([...assets, { name: "other" }], expected, true));
});

// Execute an isolated copy with a fake process boundary. No Git, signing, upload or SSH.
async function scenario(t) {
  const directory = mkdtempSync(join(tmpdir(), "xizhou-publish-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const put = (name, data) => {
    const file = join(directory, name);
    mkdirSync(resolve(file, ".."), { recursive: true });
    writeFileSync(file, data);
  };
  const json = data => JSON.stringify(data);
  const entry = join(directory, "scripts/publish-release.mjs");
  const source = readFileSync(join(root, "scripts/publish-release.mjs"), "utf8");
  put("scripts/publish-release.mjs", source.replace('from "node:child_process"', 'from "./mock.mjs"'));
  put("scripts/mock.mjs", "export const execFileSync = (...args) => globalThis.releaseStub(...args);");
  put("site/release.mjs", readFileSync(join(root, "site/release.mjs")));
  put("scripts/check-release-inputs.mjs", readFileSync(join(root, "scripts/check-release-inputs.mjs")));
  put("src-tauri/tauri.conf.json", json({ version: "1.0.0", plugins: { updater: {
    endpoints: ["https://github.com/example/client/releases/latest/download/latest.json"],
  } } }));
  put("package.json", json({ version: "1.0.0" }));
  put("src-tauri/Cargo.toml", 'version = "1.0.0"');
  put("src-tauri/Cargo.lock", 'name = "xizhou"\nversion = "1.0.0"');
  const installer = "xizhou_1.0.0_x64-setup.exe";
  const files = [installer, installer + ".sig", "latest.json"];
  const sha = text => createHash("sha256").update(text).digest("hex");
  const assets = files.map(name => ({ name, digest: "sha256:" + sha(name) }));
  const calls = [];
  const state = { draft: false, published: false, refs: false, site: true, assets, calls, put };
  state.secretNames = ["SITE_DEPLOY_KEY", "SITE_KNOWN_HOSTS"];
  globalThis.releaseStub = (program, args, options) => {
    const cmd = args.join(" ");
    calls.push(cmd);
    if (program === "git") {
      if (args[0] === "config") return args.at(-1) === "xizhou.siteRepository" ? "example/site" : "";
      if (args[0] === "rev-parse") return head;
      if (args[0] === "branch") return "main";
      if (args[0] === "status") return "";
      if (args.includes("ls-remote")) {
        if (state.draft && state.lostRefs) return main;
        return state.refs ? pushed : main;
      }
      if (args.includes("push")) {
        assert(args.includes("--atomic"));
        state.refs = true;
        return "";
      }
    }
    if (program === "powershell.exe") {
      if (cmd.includes("package-release.ps1")) {
        for (const name of files) put("release-artifacts/" + tag + "/" + name, state.inject?.[name] ?? name);
      }
      return "";
    }
    if (program === process.execPath) return json({ installer, sha256: sha(installer) });
    assert.equal(program, "gh");
    if (args[0] === "api") {
      if (args[1].endsWith("/dispatches")) {
        assert(state.published);
        assert.deepEqual(JSON.parse(options.input), { ref: "main", inputs: { tag }, return_run_details: true });
        return json({ workflow_run_id: 456, html_url: "https://github.com/example/site/actions/runs/456" });
      }
      if (args[1].endsWith("release-site.yml")) return json({ state: "active" });
      if (args[1].endsWith("/deployment-branch-policies")) return json({ branch_policies: [{ name: "main", type: "branch" }] });
      if (args[1].endsWith("/secrets")) return json({ secrets: state.secretNames.map(name => ({ name })) });
      if (args[1].endsWith("/runs/456")) return json({ conclusion: state.site ? "success" : "failure" });
      return json({ private: true, permissions: { push: true }, default_branch: "main" });
    }
    if (cmd.startsWith("release view ")) {
      if (args[2] !== tag && !state.published) return json({ tagName: "v0.9.0" });
      return json({ tagName: tag, isDraft: state.draft, assets: state.assets });
    }
    if (cmd.startsWith("release list ")) return json(state.draft ? [{ tagName: tag, isDraft: true }] : []);
    if (cmd.startsWith("release create ")) {
      assert(state.refs && args.includes("--draft") && args.includes("--verify-tag"));
      state.draft = true;
      if (state.interrupt) {
        state.assets = assets.slice(0, 1);
        throw new Error("Interrupted upload");
      }
      return "";
    }
    if (cmd.startsWith("release upload ")) {
      assert(!args.includes("--clobber"));
      assert(!args.some(arg => arg.endsWith(".exe")));
      state.assets = assets;
      return "";
    }
    if (cmd.startsWith("release edit ")) {
      assert(state.draft && args.includes("--draft=false") && args.includes("--latest"));
      state.published = true;
      state.draft = false;
      return "";
    }
    if (cmd.startsWith("run watch 456 ")) return "";
    throw new Error("Unexpected command " + cmd);
  };
  t.after(() => { delete globalThis.releaseStub; });
  const { publish } = await import(pathToFileURL(entry).href);
  return { publish, state, events: () => {
    const dir = join(directory, "release-artifacts/publish/" + tag);
    return readdirSync(dir).filter(name => name.endsWith(".jsonl")).flatMap(name =>
      readFileSync(join(dir, name), "utf8").trim().split("\n").map(line => JSON.parse(line)));
  } };
}

test("Missing production configuration stops before packaging or publishing", async t => {
  const { publish, state } = await scenario(t);
  state.secretNames.pop();
  await assert.rejects(publish([]), /Missing production secret SITE_KNOWN_HOSTS/);
  assert(!state.refs && !state.published && !state.calls.some(c => c.includes("package-release.ps1")));
});

test("Dry check has no side effects, a failed site can retry without signing or publishing again", async t => {
  const { publish, state, events } = await scenario(t);
  await publish(["--check"]);
  assert(!state.refs && !state.published && !state.calls.some(c => c.includes("package-release.ps1")));
  state.site = false;
  await assert.rejects(publish([]), /site deployment/);
  assert(state.published && events().some(e => e.event === "failed" && e.step === "watch_site"));
  state.site = true;
  await publish(["--sync-only"]);
  assert.equal(state.calls.filter(c => c.includes("package-release.ps1")).length, 1);
  assert.equal(state.calls.filter(c => c.startsWith("release edit ")).length, 1);
  assert(events().some(e => e.event === "complete" && e.id === 456));
});

test("Disappearing refs during upload stop publication and leave a diagnostic", async t => {
  const { publish, state, events } = await scenario(t);
  state.lostRefs = true;
  await assert.rejects(publish([]), /Release refs disappeared/);
  assert(state.draft && !state.published);
  assert(events().some(e => e.step === "verify_draft" && e.reason.includes("refs disappeared")));
});

test("Credential markers in release metadata stop before pushing refs or writing sensitive errors", async t => {
  const { publish, state, events } = await scenario(t);
  const value = "ghp_" + "Y".repeat(36);
  state.inject = { "latest.json": JSON.stringify({ notes: value }) };
  await assert.rejects(publish([]), error => error.message.includes("latest.json") && !error.message.includes(value));
  assert(!state.refs && !state.published);
  assert(!JSON.stringify(events()).includes(value));
});

test("Interrupted drafts resume with matching local receipt and only missing files", async t => {
  const { publish, state } = await scenario(t);
  state.interrupt = true;
  await assert.rejects(publish([]), /Interrupted/);
  state.put("release-artifacts/v1.0.0/latest.json", "different");
  await assert.rejects(publish(["--resume"]), /Prepared assets/);
  state.put("release-artifacts/v1.0.0/latest.json", "latest.json");
  await publish(["--resume"]);
  assert(state.published);
  assert.equal(state.calls.filter(c => c.includes("package-release.ps1")).length, 1);
  assert.equal(state.calls.filter(c => c.startsWith("release upload ")).length, 1);
});
