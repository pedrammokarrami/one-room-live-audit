#!/usr/bin/env node
/* =========================================================
   GZIP THE ROCKETBOX ANIMATION FBX SOURCES

   The 32 Rocketbox animation FBX files (83.3 MB) are the fallback path of the
   character clip loader now that the GLB cast boots from the compact clip pack
   (ticket ec823052). Stored gzipped they take about 15 MB, which keeps the
   published site well under its 100 MB limit while the fallback stays real.

   For every assets/rocketbox/anim/*.fbx:
     1. gzip level 9 -> <name>.fbx.gz;
     2. verify gunzipSync(gz) equals the source byte for byte;
     3. remove the raw .fbx (the loader fetches *.fbx.gz first and still
        accepts a plain *.fbx when present).

   Running it again with only *.fbx.gz left is a no-op, so the workflow's
   commit does not loop. Prints a per-file table and appends it to the GitHub
   Actions step summary.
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
  if (!names.length) {
    console.log('[anim-gzip] no raw .fbx files left; nothing to do');
    return;
  }
  const rows = [];
  let rawTotal = 0, gzTotal = 0, failures = 0;
  for (const name of names) {
    const src = path.join(DIR, name);
    const dst = src + '.gz';
    const raw = fs.readFileSync(src);
    const gz = zlib.gzipSync(raw, { level: 9 });
    const back = zlib.gunzipSync(gz);
    const ok = back.length === raw.length && back.equals(raw);
    if (!ok) { failures++; console.error('[anim-gzip] round trip mismatch: ' + name); continue; }
    fs.writeFileSync(dst, gz);
    fs.unlinkSync(src);
    rawTotal += raw.length;
    gzTotal += gz.length;
    rows.push('| ' + name + ' | ' + raw.length + ' | ' + gz.length + ' | ' + (raw.length ? (100 * gz.length / raw.length).toFixed(1) : '0.0') + '% | ok |');
  }
  const lines = [];
  lines.push('| File | Raw bytes | Gzip bytes | Ratio | Round trip |');
  lines.push('| --- | --- | --- | --- | --- |');
  lines.push(...rows);
  lines.push('');
  lines.push('Compressed ' + rows.length + ' files: ' + (rawTotal / 1048576).toFixed(2) + ' MB -> ' + (gzTotal / 1048576).toFixed(2) + ' MB');
  const text = lines.join('\n');
  console.log('\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Animation FBX gzip\n\n' + text + '\n'); } catch (e) { /* optional */ }
  }
  if (failures) process.exitCode = 1;
}

try { main(); } catch (e) { console.error('[anim-gzip] failed:', e && e.stack ? e.stack : e); process.exit(1); }
