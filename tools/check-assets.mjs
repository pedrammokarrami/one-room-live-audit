#!/usr/bin/env node
/* QA 02A — validate the asset licence manifest and write assets/ASSET_MANIFEST.json
   with real byte sizes and SHA-256 hashes for every local file.
   Usage: node tools/check-assets.mjs */
import { createHash } from 'node:crypto';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_MANIFEST, validateAssetManifest } from '../src/qa/asset-manifest.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = validateAssetManifest(ASSET_MANIFEST);
if (!check.ok) {
  console.error('Asset manifest rejected records:', check.rejected);
  process.exitCode = 1;
}
const out = [];
for (const rec of ASSET_MANIFEST) {
  const entry = Object.assign({}, rec);
  if (rec.path && !rec.path.startsWith('remote:')) {
    try {
      const buf = await readFile(resolve(root, rec.path));
      entry.bytes = buf.byteLength;
      entry.sha256 = createHash('sha256').update(buf).digest('hex');
      const st = await stat(resolve(root, rec.path));
      entry.mtime = st.mtime.toISOString();
    } catch (e) {
      entry.missing = true;
      entry.error = String(e && e.message ? e.message : e);
    }
  }
  out.push(entry);
}
const missing = out.filter((r) => r.missing);
if (missing.length) { console.error('Missing asset files:', missing.map((m) => m.path)); process.exitCode = 1; }
await writeFile(resolve(root, 'assets/ASSET_MANIFEST.json'), JSON.stringify({ generatedAt: new Date().toISOString(), records: out }, null, 2));
console.log(JSON.stringify({ total: out.length, accepted: check.accepted, rejected: check.rejected.length, missing: missing.length, written: 'assets/ASSET_MANIFEST.json' }, null, 2));
/* Proof (02A): a record with no licence is rejected by the same validator. */
const bad = validateAssetManifest([{ path: 'probe.bin', author: 'x', license: '', licenseUrl: '', rawRedistribution: true, attribution: '', destination: 'published' }]);
if (bad.ok || bad.rejected.length !== 1) { console.error('Missing-licence rejection proof failed'); process.exitCode = 1; }
else console.log('Missing-licence record rejected:', bad.rejected[0].reasons.join('; '));
