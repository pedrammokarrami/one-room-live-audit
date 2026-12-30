#!/usr/bin/env node
/* =========================================================
   GZIP THE ROCKETBOX ANIMATION FBX SOURCES

   The 32 Rocketbox animation FBX files (83.3 MB) are the fallback path of the
   character clip loader now that the GLB cast boots from the compact clip pack
   (ticket ec823052). Gzip-compressed they take about 15 MB, which keeps the
   published site well under its 100 MB limit while the fallback stays real.

   The publish host rejects files ending in .gz, so every *.max.fbx is
   compressed IN PLACE: the file holds the gzip stream and the loader inflates
   it when it sees the gzip magic (a plain uncompressed FBX still works).

   For every assets/rocketbox/anim/*.max.fbx that is not already a gzip stream:
     1. gzip level 9 -> written back to the same file;
     2. verify gunzipSync(result) equals the previous content byte for byte.

   Running it again with compressed files in place is a no-op, so the
   workflow's commit does not loop. Prints a per-file table and appends it to
   the GitHub Actions step summary.
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'assets/rocketbox/anim');

function main() {
  if (!fs.existsSync(DIR)) throw new Error('missing ' + path.relative(ROOT, DIR));
  const names = fs.readdirSync(DIR).filter((f) => f.endsWith('.fbx')).sort();
  if (!names.length) throw new Error('no .max.fbx files in ' + path.relative(ROOT, DIR));
  const rows = [];
  let rawTotal = 0, gzTotal = 0, converted = 0, failures = 0;
  for (const name of names) {
    const file = path.join(DIR, name);
    const cur = fs.readFileSync(file);
    if (cur.length >= 2 && cur[0] === 0x1f && cur[1] === 0x8b) {
      rows.push('| ' + name + ' | — | ' + cur.length + ' | already gzip | ok |');
      continue;
    }
    const gz = zlib.gzipSync(cur, { level: 9 });
    const back = zlib.gunzipSync(gz);
    if (back.length !== cur.length || !back.equals(cur)) {
      failures++;
      console.error('[anim-gzip] round trip mismatch: ' + name);
      continue;
    }
    fs.writeFileSync(file, gz);
    converted++;
    rawTotal += cur.length;
    gzTotal += gz.length;
    rows.push('| ' + name + ' | ' + cur.length + ' | ' + gz.length + ' | ' + (cur.length ? (100 * gz.length / cur.length).toFixed(1) : '0.0') + '% | ok |');
  }
  const lines = [];
  lines.push('| File | Raw bytes | Stored bytes | Ratio | Round trip |');
  lines.push('| --- | --- | --- | --- | --- |');
  lines.push(...rows);
  lines.push('');
  lines.push(converted
    ? ('Compressed ' + converted + ' files: ' + (rawTotal / 1048576).toFixed(2) + ' MB -> ' + (gzTotal / 1048576).toFixed(2) + ' MB')
    : 'Nothing to do: every animation FBX already holds a gzip stream.');
  const text = lines.join('\n');
  console.log('\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Animation FBX gzip\n\n' + text + '\n'); } catch (e) { /* optional */ }
  }
  if (failures) process.exitCode = 1;
}

try { main(); } catch (e) { console.error('[anim-gzip] failed:', e && e.stack ? e.stack : e); process.exit(1); }
