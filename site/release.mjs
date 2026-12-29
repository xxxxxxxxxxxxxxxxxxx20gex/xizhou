import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export function releaseRepository(config) {
  const [endpoint] = config.plugins.updater.endpoints;
  const match = endpoint?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\/latest\/download\/latest\.json$/);
  assert(match, "Expected the GitHub updater endpoint");
  return match[1];
}

export async function fileDigest(file, algorithm = "sha256") {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest();
}

// The distribution server can verify the signed installer without a Windows build tree.
export async function verifyInstaller(folder, version, publicKeyBase64) {
  const installer = "xizhou_" + version + "_x64-setup.exe";
  const file = join(folder, installer);
  const manifest = JSON.parse(await readFile(join(folder, "latest.json"), "utf8"));
  const signature = (await readFile(file + ".sig", "utf8")).trim();
  const platform = manifest.platforms["windows-x86_64"];
  assert.equal(manifest.version, version);
  assert.equal(platform.signature.trim(), signature, "Updater signature does not match the manifest");
  assert(platform.url.endsWith("/v" + version + "/" + installer), "Installer URL does not match version");

  const decodeLines = value => Buffer.from(value, "base64").toString("utf8").trim().split(/\r?\n/);
  const lines = decodeLines(signature);
  const publicPacket = Buffer.from(decodeLines(publicKeyBase64)[1], "base64");
  const packet = Buffer.from(lines[1], "base64");
  assert.equal(publicPacket.length, 42);
  assert.equal(packet.length, 74);
  assert(packet.subarray(2, 10).equals(publicPacket.subarray(2, 10)), "signature key ID mismatch");
  const publicKey = createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), publicPacket.subarray(10)]),
    format: "der", type: "spki",
  });
  const algorithm = packet.subarray(0, 2).toString();
  assert(["Ed", "ED"].includes(algorithm), "unknown minisign algorithm");
  const message = algorithm === "ED" ? await fileDigest(file, "blake2b512") : await readFile(file);
  assert(verify(null, message, publicKey, packet.subarray(10)), "installer signature invalid");
  assert(lines[2].startsWith("trusted comment: "));
  const comment = Buffer.concat([packet.subarray(10), Buffer.from(lines[2].slice(17))]);
  assert(verify(null, comment, publicKey, Buffer.from(lines[3], "base64")), "trusted comment signature invalid");
  return { version, installer, sha256: (await fileDigest(file)).toString("hex") };
}

// This allowlist also bounds what the production receiver fetches from the public checkout.
export const demoFiles = [
  "base.css", "race.css", "scenes.css", "demo.css", "records.js", "race.js", "motion.js", "demo.js",
  "figtree.woff2", "han.woff2", "hand.woff2", "fonts.txt",
  "paint.webp", "pencil.webp", "blueprint.webp", "dusk.webp", "bay.webp", "blue.webp", "red.webp",
  "sail-paint.webp", "sail-pencil.webp", "project.webp", "side.webp", "channels.webp", "sketch.webp", "workshop.webp",
  "replay.html", "tracks.csv", "report.xlsx", "orange.jpg", "teal.jpg", "indigo.jpg", "puffin.zip",
];

// A page-only update can share a release tag, but never overwrite the rollback page's scripts or artwork.
export function demoDirectory(folder) {
  const digest = createHash("sha256");
  for (const name of demoFiles) {
    const bytes = readFileSync(join(folder, name));
    digest.update(name + ":" + bytes.length + ":").update(bytes);
  }
  return "demo-" + digest.digest("hex").slice(0, 20);
}

export function renderPage(template, { repo, tag, installer, sha256, bytes, bundle }) {
  const download = repo + "/releases/download/" + tag + "/" + installer;
  const fields = { repo, tag, installer, download, sha256, bundle, size: (bytes / 1048576).toFixed(1) };
  return template.replace(/{{(\w+)}}/g, (_, key) => {
    assert(Object.hasOwn(fields, key), "Unknown site field: " + key);
    return fields[key];
  });
}
