import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyInstaller} from '../../site/release.mjs';
import {readFile, readdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';

const root=resolve(import.meta.dirname,'../..');
const config=JSON.parse(await readFile(join(root,'src-tauri/tauri.conf.json'),'utf8'));
const folder=resolve(process.argv[2]??join(root,`release-artifacts/v${config.version}`));
const installers=(await readdir(folder)).filter(name=>name.endsWith('-setup.exe'));
assert.equal(installers.length,1);
const result=await verifyInstaller(folder,config.version,config.plugins.updater.pubkey);
const runtime=JSON.parse((await readFile(join(root,'bundled/runtime-manifest.json'),'utf8')).replace(/^\uFEFF/,''));
for(const entry of [runtime,...runtime.helpers]) {
  const name=entry.fileName.replace(`-${runtime.target}`,'');
  const bytes=await readFile(join(root,'src-tauri/target/release',name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256,`${name} hash mismatch`);
}
console.log(JSON.stringify({...result,signature:'verified',runtime:runtime.version,helpers:'verified'}));
