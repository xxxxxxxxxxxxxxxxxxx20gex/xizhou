import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkContent, resourceFile } from "./check-release-inputs.mjs";

// Tauri copies changed resources but leaves deleted files in incremental Debug builds.
const root = realpathSync.native(resolve(import.meta.dirname, ".."));
const output = join(root, "src-tauri", "target", "debug", "_up_", "bundled");

function inventory(directory) {
  if (realpathSync.native(directory) !== directory) throw new Error(`Unexpected resource directory: ${directory}`);
  const entries = new Map();
  function scan(relative) {
    for (const item of readdirSync(join(directory, relative), { withFileTypes: true })) {
      const name = join(relative, item.name);
      if (item.isDirectory()) {
        entries.set(name, null);
        scan(name);
      } else if (item.isFile()) {
        entries.set(name, createHash("sha256").update(readFileSync(join(directory, name))).digest("hex"));
      } else {
        throw new Error(`Unsupported bundled resource: ${name}`);
      }
    }
  }
  scan("");
  return entries;
}

// Match the Tauri allowlist even when local files exist next to the source.
const { bundle } = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
const prefix = "../bundled/";
const expected = new Map();
const resources = bundle.resources.filter(path => path.startsWith(prefix));
for (const path of resources) {
  const name = join(path.slice(prefix.length));
  const bytes = readFileSync(resourceFile(root, path));
  checkContent(path, bytes);
  expected.set(name, createHash("sha256").update(bytes).digest("hex"));
  for (let dir = dirname(name); dir !== "."; dir = dirname(dir)) expected.set(dir, null);
}
const actual = inventory(output);
if (!expected.has("skills")) throw new Error("Missing source skills");
for (const [name, hash] of expected) {
  if (actual.get(name) !== hash) throw new Error(`Missing or mismatched Debug resource: ${name}`);
  actual.delete(name);
}
// Remove only unmatched generated entries, children first. Never recursively delete a tree.
for (const [name, hash] of [...actual].reverse()) {
  const path = join(output, name);
  if (realpathSync.native(path) !== path) throw new Error(`Unexpected Debug path: ${name}`);
  if (hash === null) rmdirSync(path);
  else unlinkSync(path);
}
console.log(`Debug skills and plugins verified: ${expected.size} entries; removed ${actual.size} stale entries.`);
