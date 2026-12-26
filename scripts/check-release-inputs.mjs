import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = realpathSync.native(resolve(import.meta.dirname, ".."));

// Only report the file and category. Never print matched text or a signing path.
const privateKey = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----|untrusted comment: minisign (?:encrypted )?secret key/;
const keyHeaders = ["minisign secret key", "minisign encrypted secret key"].map(header =>
  Buffer.from("untrusted comment: " + header).toString("base64").slice(0, -2));
const token = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{36,}|sk-[a-zA-Z0-9_-]{20,}|cfast_[A-Za-z0-9_-]{20,}|AKID[A-Za-z0-9]{24,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35})/;
const urlCredentials = /https?:\/\/[^/\s:@]{1,64}:[^/\s:@\x00-\x1f]{1,128}@/;
const assignedSecret = /(?:api[_-]?key|(?:access|auth|refresh)[_-]?token|(?:client[_-]?)?secret(?:[_-]?(?:id|key))?|password|XIZHOU_KEY_\w+|CS_MCP_\w+)["']?\s*[:=]\s*["']?(?!(?:XIZHOU_KEY_|CS_MCP_)\w+["'])[A-Za-z0-9_+/=-]{16,}(?=["'\s,;&}\x00]|$)/i;
const bearer = /\bBearer\s+[A-Za-z0-9_+/=.-]{20,}/i;

export function checkContent(label, bytes) {
  const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : "utf8");
  if (privateKey.test(text) || token.test(text) || bearer.test(text) || urlCredentials.test(text) || assignedSecret.test(text)
      || keyHeaders.some(header => text.includes(header))) {
    throw new Error("Possible credential in " + label + ". Remove it before packaging.");
  }
}

export function resourceFile(project, item) {
  if (!/^\.\.\/(?:licenses|bundled\/(?:skills|builtin-plugins))\//.test(item)
      || item.slice(3).split("/").some(name => !name || name === "." || name === ".." || /[\\:*?[\]]/.test(name))) {
    throw new Error("Use individual bundled files, not a directory or glob.");
  }
  const file = join(project, "src-tauri", item);
  if (!lstatSync(file).isFile() || realpathSync.native(file) !== file) {
    throw new Error("Only ordinary files are allowed in bundle.resources.");
  }
  if (/(?:^|\/)(?:\.env(?:\..*)?|(?:credentials?|auth|secrets?|tokens?|config|image-gen)\.(?:json|toml|ya?ml|ini)|id_(?:rsa|ed25519|ecdsa)|.*\.(?:key|pem|ppk|p12|pfx|local))$/i.test(item)) {
    throw new Error("Do not bundle local credential files.");
  }
  return file;
}

export function checkResources(project, resources) {
  for (const item of resources) checkContent(item, readFileSync(resourceFile(project, item)));
}

export function checkBinary(bytes, home = homedir()) {
  checkContent("xizhou.exe", bytes);
  // Rust embeds source locations even with debug symbols stripped.
  for (const path of [home, home.replaceAll("\\", "/")]) {
    if (bytes.includes(path) || bytes.includes(Buffer.from(path, "utf16le"))) {
      throw new Error("Local profile path in xizhou.exe. Check the Rust path remapping before signing.");
    }
  }
}

function checkFrontend(folder) {
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, item.name);
    if (item.isDirectory()) checkFrontend(path);
    else if (item.isFile()) checkContent("dist/" + item.name, readFileSync(path));
    else throw new Error("Unexpected linked frontend asset.");
  }
}

function checkCommittedResources(resources) {
  if (!resources.length) return;
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  const folders = ["bundled/skills", "bundled/builtin-plugins", "licenses"];
  const tracked = new Set(git("ls-tree", "-rz", "--name-only", "HEAD", "--", ...folders).split("\0").filter(Boolean));
  const files = new Set(resources.map(item => item.slice(3)));
  if ([...files].some(file => !tracked.has(file)) ||
      [...tracked].some(file => file.startsWith("bundled/") && !files.has(file))) {
    throw new Error("Bundle resources do not match the committed file list.");
  }
  try {
    git("diff", "--quiet", "HEAD", "--", ...folders);
  } catch {
    throw new Error("Local changes to bundled resources must not enter an installer.");
  }
}

function checkReleaseInputs(mode) {
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  checkResources(root, config.bundle.resources);
  if (mode === "--resources") return;
  if (mode === "--frontend" || mode === "--built") checkFrontend(join(root, "dist"));
  if (mode === "--frontend") return;
  checkCommittedResources(config.bundle.resources);
  if (mode === "--built") {
    checkBinary(readFileSync(join(root, "src-tauri/target/release/xizhou.exe")));
  } else {
    const notes = "docs/releases/v" + config.version + ".md";
    checkContent(notes, readFileSync(join(root, notes)));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    checkReleaseInputs(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
