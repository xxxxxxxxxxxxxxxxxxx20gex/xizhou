import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = realpathSync.native(resolve(import.meta.dirname, ".."));

// Only report the file and category. Never print matched text or a signing path.
const privateKey = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----|untrusted comment: minisign (?:encrypted )?secret key/;
const keyHeaders = ["minisign secret key", "minisign encrypted secret key"].map(header =>
  Buffer.from("untrusted comment: " + header).toString("base64").slice(0, -2));
const token = /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{36,}|sk-[a-zA-Z0-9_-]{32,})/;
const urlCredentials = /https?:\/\/[^/\s:@]{1,64}:[^/\s:@\x00-\x1f]{1,128}@/;
const assignedSecret = /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)["']?\s*[:=]\s*["'][A-Za-z0-9_+/=-]{24,}["']/i;

export function checkContent(label, bytes) {
  const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : "utf8");
  if (privateKey.test(text) || token.test(text) || urlCredentials.test(text) || assignedSecret.test(text)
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
  if (/(?:^|\/)(?:\.env(?:\..*)?|credentials\.toml|auth\.json|id_rsa|id_ed25519|.*\.(?:key|pem|ppk|p12|pfx))$/i.test(item)) {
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

function checkReleaseInputs(built) {
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  checkResources(root, config.bundle.resources);
  if (built) {
    checkFrontend(join(root, "dist"));
    checkBinary(readFileSync(join(root, "src-tauri/target/release/xizhou.exe")));
  } else {
    const notes = "docs/releases/v" + config.version + ".md";
    checkContent(notes, readFileSync(join(root, notes)));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    checkReleaseInputs(process.argv[2] === "--built");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
