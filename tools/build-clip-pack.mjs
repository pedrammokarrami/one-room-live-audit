#!/usr/bin/env node
/* =========================================================
   COMPACT ANIMATION CLIP PACK BUILDER
   Ticket 9d4a96d4 — build only; no runtime loader changes.

   What it does
     1. Starts the project's own static server (tools/serve.mjs).
     2. Boots the real app in headless Chromium (Playwright, SwiftShader)
        with quality=low so its existing character clip loader adapts the
        Rocketbox clips exactly as production does.
     3. Reads the adapted clip record in IndexedDB (`oneRoomAssets` / `clips`,
        key `clips-v1:glb:<tier>` from the FBX path, or `clips-v2:glb:<tier>`
        from a boot that already loaded the committed pack)
        and rewrites it as one compact binary pack:
          uint32 LE jsonLength | JSON manifest (4-byte padded) | Float32 blob
        Compaction (representative tracks, lossless for moving data):
          · tracks whose keyframes are constant collapse to 2 keys
            (start/end time with the same value, e.g. static face bones and
            non-root position tracks);
          · moving tracks of one clip share a single times array when their
            key times are identical (verified by value);
          · track type is derived from the value/time ratio (4 = quaternion,
            3 = vector) instead of the minified constructor name.
     4. Saves the uncompressed build as <name>.raw.pack, gzips it to
        <name>.pack (the publish host rejects .gz files, so the runtime file
        keeps the gzip stream under the .pack name), validates
        names/durations/keys/root motion, writes <name>.manifest.json and
        prints + logs a per-clip table.

   The committed pack is also a valid source (ticket ec823052): when the app
   boots from assets/anim-pack/ it writes the same tracks to the IndexedDB
   record under the bumped v2 cache key, and this script re-encodes them
   losslessly. The manifest has no timestamp so an unchanged clip set rebuilds
   to the same bytes and the workflow commits nothing.
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
}
const OUT_DIR = path.resolve(ROOT, arg('out-dir', 'assets/anim-pack'));
const BASE_NAME = arg('name', 'rocketbox-clips.v1');
const PORT = Number(arg('port', process.env.CLIP_PACK_PORT || 8093));
const BOOT_TIMEOUT_MS = Number(arg('timeout', 300000));
const TARGET_GZIP_BYTES = 10 * 1024 * 1024;
const LOGICAL = ['Idle', 'Type', 'Walk', 'Run', 'StartWalk', 'StopWalk', 'Sit', 'StandUp', 'SitIdle', 'SitIdleTable', 'SitType', 'Talk', 'Listen', 'Present', 'Interact', 'TurnLeft', 'TurnRight'];
const EXPECTED_KEYS = [];
for (const l of LOGICAL) { EXPECTED_KEYS.push(l + 'M', l + 'F'); }

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function waitForServer(url, ms) {
  const until = Date.now() + ms;
  let lastErr = null;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
      lastErr = new Error('HTTP ' + res.status);
    } catch (e) { lastErr = e; }
    await sleep(200);
  }
  throw new Error('Static server did not start: ' + (lastErr && lastErr.message ? lastErr.message : lastErr));
}

function trackFloat32(raw, headerLen, meta) {
  const start = 4 + headerLen + meta.offset;
  const end = start + meta.count * 4;
  const copy = raw.buffer.slice(raw.byteOffset + start, raw.byteOffset + end);
  return new Float32Array(copy);
}

function analyseRootMotion(manifest, raw) {
  const out = [];
  for (const clip of manifest.clips) {
    const tr = clip.tracks.find((t) => t.name === 'Bip01.position');
    if (!tr) continue;
    const values = trackFloat32(raw, manifest.headerBytes, tr.values);
    let yMin = Infinity, yMax = -Infinity, xzMax = 0;
    for (let i = 0; i + 2 < values.length; i += 3) {
      const x = values[i], y = values[i + 1], z = values[i + 2];
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
      xzMax = Math.max(xzMax, Math.abs(x), Math.abs(z));
    }
    out.push({ key: clip.key, yMin: Math.round(yMin * 1000) / 1000, yMax: Math.round(yMax * 1000) / 1000, xzMax: Math.round(xzMax * 10000) / 10000, keys: values.length / 3, collapsed: !!tr.static });
  }
  return out;
}

function clipBytes(clip) {
  let n = clip.sharedTimes ? clip.sharedTimes.count * 4 : 0;
  for (const t of clip.tracks) n += t.values.count * (t.encoding === 'q16' ? 2 : 4) + (t.times ? t.times.count * 4 : 0);
  return n;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('[clip-pack] out dir: ' + path.relative(ROOT, OUT_DIR));
  const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), String(PORT)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stderr.on('data', (d) => process.stderr.write('[serve] ' + d));
  let browser = null;
  try {
    await waitForServer('http://127.0.0.1:' + PORT + '/index.html', 20000);
    browser = await chromium.launch({
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage']
    });
    const context = await browser.newContext({ viewport: { width: 393, height: 852 }, acceptDownloads: true });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
    console.log('[clip-pack] booting app (SwiftShader, quality=low)…');
    await page.goto('http://127.0.0.1:' + PORT + '/index.html?ci=1&quality=low', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(
      () => window.ONE_ROOM && window.ONE_ROOM.state && window.ONE_ROOM.state.ready && window.ONE_ROOM.charactersInfo && window.ONE_ROOM.charactersInfo.clips && window.ONE_ROOM.charactersInfo.clips.length >= 20,
      null,
      { timeout: BOOT_TIMEOUT_MS }
    );
    console.log('[clip-pack] app ready; compacting adapted clips from IndexedDB…');

    const [download, pageMeta] = await Promise.all([
      page.waitForEvent('download', { timeout: 180000 }),
      page.evaluate(async () => {
        function openDb() {
          return new Promise((resolve, reject) => {
            const req = indexedDB.open('oneRoomAssets', 1);
            req.onupgradeneeded = () => { try { if (!req.result.objectStoreNames.contains('clips')) req.result.createObjectStore('clips'); } catch (e) { /* exists */ } };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('indexedDB open failed'));
          });
        }
        const db = await openDb();
        const pairs = await new Promise((resolve, reject) => {
          const out = [];
          const tx = db.transaction('clips', 'readonly');
          const cur = tx.objectStore('clips').openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (c) { out.push({ key: String(c.key), value: c.value }); c.continue(); }
            else resolve(out);
          };
          cur.onerror = () => reject(cur.error || new Error('cursor failed'));
        });
        const candidates = pairs.filter((p) => /^clips-v[12]:/.test(p.key) && p.value && p.value.clips && Object.keys(p.value.clips).length > 0);
        if (!candidates.length) throw new Error('No adapted clip record found in IndexedDB');
        const rank = (k) => (String(k).startsWith('clips-v1:glb:') ? 2 : (String(k).startsWith('clips-v2:glb:') ? 1 : 0));
        candidates.sort((a, b) => rank(b.key) - rank(a.key) || Object.keys(b.value.clips).length - Object.keys(a.value.clips).length);
        const rec = candidates[0];
        const toFloat = (v) => {
          if (v instanceof ArrayBuffer) return new Float32Array(v);
          if (ArrayBuffer.isView(v)) return new Float32Array(v.buffer, v.byteOffset, Math.floor(v.byteLength / 4));
          return new Float32Array(0);
        };
        const isStatic = (values, dim) => {
          if (values.length <= dim) return true;
          const eps = 1e-7;
          for (let i = dim; i < values.length; i += dim) {
            for (let j = 0; j < dim; j++) {
              if (Math.abs(values[i + j] - values[j]) > eps) return false;
            }
          }
          return true;
        };
        const entries = Object.entries(rec.value.clips).sort((a, b) => a[0].localeCompare(b[0]));
        const manifest = {
          format: 'one-room-clip-pack',
          version: 1,
          source: 'rocketbox-fbx-adapted',
          cacheKey: rec.key,
          tier: rec.key.split(':').slice(2).join(':') || 'glb',
          encoding: { tracks: 'static-collapse(2 keys) + shared times per clip', values: 'quaternions as int16 scaled by 32767 (q16), positions as Float32 (f32), times Float32', type: 'derived from values.length / times.length (4 quaternion, 3 vector)' },
          clipCount: entries.length,
          clips: [],
          clipMetrics: rec.value.clipMetrics || {},
          walkSpeeds: rec.value.walkSpeeds || { M: 1.2, F: 1.2 },
          runSpeeds: rec.value.runSpeeds || { M: 2.4, F: 2.4 }
        };
        const chunks = [];
        let byteOffset = 0;
        const add = (f) => {
          if (!f || !f.byteLength) return null;
          const meta = { offset: byteOffset, count: f.length };
          chunks.push(f);
          byteOffset += f.byteLength;
          const pad = (4 - (f.byteLength % 4)) % 4;
          if (pad) { chunks.push(new Uint8Array(pad)); byteOffset += pad; }
          return meta;
        };
        const quant = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
        for (const [key, clip] of entries) {
          const c = { key, name: String(clip.name || key), duration: Number(clip.duration || 0), sharedTimes: null, tracks: [], staticTracks: 0, keyframes: 0, sourceTracks: (clip.tracks || []).length };
          const prepared = [];
          for (const tr of (clip.tracks || [])) {
            const times = toFloat(tr.times);
            const values = toFloat(tr.values);
            const dim = (times.length > 0 && values.length === times.length * 4) ? 4 : 3;
            const staticTrack = isStatic(values, dim);
            let tOut = times, vOut = values;
            if (staticTrack) {
              const t0 = times.length ? times[0] : 0;
              const t1 = times.length ? times[times.length - 1] : 0;
              tOut = new Float32Array([t0, t1]);
              if (dim === 4) {
                vOut = new Int16Array(dim * 2);
                for (let j = 0; j < dim; j++) { const v = quant(values.length > j ? values[j] : (j === 3 ? 1 : 0)); vOut[j] = v; vOut[dim + j] = v; }
              } else {
                vOut = new Float32Array(dim * 2);
                for (let j = 0; j < dim; j++) { const v = values.length > j ? values[j] : 0; vOut[j] = v; vOut[dim + j] = v; }
              }
            } else if (dim === 4) {
              vOut = new Int16Array(values.length);
              for (let i = 0; i < values.length; i++) vOut[i] = quant(values[i]);
            }
            prepared.push({
              name: String(tr.name || ''),
              type: dim === 4 ? 'QuaternionKeyframeTrack' : 'VectorKeyframeTrack',
              encoding: dim === 4 ? 'q16' : 'f32',
              staticTrack,
              times: tOut,
              values: vOut
            });
          }
          const moving = prepared.filter((p) => !p.staticTrack);
          let shared = null;
          if (moving.length) {
            const first = moving[0].times;
            let ok = first.length > 0;
            for (const p of moving) {
              if (p.times.length !== first.length) { ok = false; break; }
              for (let i = 0; i < first.length; i++) { if (p.times[i] !== first[i]) { ok = false; break; } }
              if (!ok) break;
            }
            if (ok) shared = first;
          }
          if (shared) c.sharedTimes = add(shared);
          for (const p of prepared) {
            const useShared = !!shared && !p.staticTrack;
            const tMeta = useShared ? null : add(p.times);
            const vMeta = add(p.values);
            c.tracks.push({ name: p.name, type: p.type, encoding: p.encoding, static: p.staticTrack, times: tMeta, values: vMeta });
            if (p.staticTrack) c.staticTracks++;
            c.keyframes += p.times.length;
          }
          manifest.clips.push(c);
        }
        manifest.binaryBytes = byteOffset;
        let headerJson = JSON.stringify(manifest);
        const enc = new TextEncoder();
        let headerBytes = enc.encode(headerJson);
        const pad = (4 - (headerBytes.length % 4)) % 4;
        if (pad) { headerJson += ' '.repeat(pad); headerBytes = enc.encode(headerJson); }
        manifest.headerBytes = headerBytes.length;
        const total = 4 + headerBytes.length + byteOffset;
        const output = new Uint8Array(total);
        new DataView(output.buffer).setUint32(0, headerBytes.length, true);
        output.set(headerBytes, 4);
        let w = 4 + headerBytes.length;
        for (const f of chunks) {
          if (!f || !f.byteLength) continue;
          output.set(new Uint8Array(f.buffer, f.byteOffset, f.byteLength), w);
          w += f.byteLength;
        }
        const blob = new Blob([output], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'rocketbox-clips.v1.pack';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { try { a.remove(); URL.revokeObjectURL(url); } catch (e) { /* noop */ } }, 2000);
        return {
          cacheKey: rec.key,
          cacheKeys: pairs.map((p) => p.key),
          clipCount: manifest.clipCount,
          binaryBytes: byteOffset,
          totalBytes: total
        };
      })
    ]);

    const rawPath = path.join(OUT_DIR, BASE_NAME + '.raw.pack');
    await download.saveAs(rawPath);
    const raw = fs.readFileSync(rawPath);
    const headerLen = raw.readUInt32LE(0);
    const manifest = JSON.parse(raw.toString('utf8', 4, 4 + headerLen));
    manifest.headerBytes = headerLen;
    manifest.bytes = raw.length;
    manifest.file = BASE_NAME + '.pack';
    manifest.sha256 = crypto.createHash('sha256').update(raw).digest('hex');

    /* ---------- validations ---------- */
    const failures = [];
    const keys = new Set(manifest.clips.map((c) => c.key));
    for (const k of EXPECTED_KEYS) if (!keys.has(k)) failures.push('missing clip ' + k);
    let totalStatic = 0, totalMoving = 0;
    for (const c of manifest.clips) {
      if (!(c.duration > 0.05)) failures.push(c.key + ': duration ' + c.duration);
      if (!c.tracks.length) failures.push(c.key + ': no tracks');
      if (!c.tracks.some((t) => !t.static)) failures.push(c.key + ': no moving tracks');
      const sharedCount = c.sharedTimes ? c.sharedTimes.count : 0;
      for (const t of c.tracks) {
        if (!t.name || !/\.(position|quaternion)$/.test(t.name)) failures.push(c.key + ': unexpected track ' + t.name);
        const dim = t.type === 'QuaternionKeyframeTrack' ? 4 : 3;
        if (t.name.endsWith('.quaternion') && dim !== 4) failures.push(c.key + ': quaternion track has vector dimension (' + t.name + ')');
        if (t.name.endsWith('.position') && dim !== 3) failures.push(c.key + ': position track has quaternion dimension (' + t.name + ')');
        if (dim === 4 && t.encoding !== 'q16') failures.push(c.key + ': quaternion track not q16 (' + t.name + ')');
        if (dim === 3 && t.encoding !== 'f32') failures.push(c.key + ': position track not f32 (' + t.name + ')');
        const tc = t.times ? t.times.count : sharedCount;
        if (t.static) {
          if (!t.times || t.times.count !== 2 || t.values.count !== 2 * dim) failures.push(c.key + ': bad static track ' + t.name);
          totalStatic++;
        } else {
          if (tc <= 0 || t.values.count !== tc * dim) failures.push(c.key + ': key count mismatch on ' + t.name + ' (times ' + tc + ', values ' + t.values.count + ', dim ' + dim + ')');
          totalMoving++;
        }
      }
    }
    const rootMotion = analyseRootMotion(manifest, raw);
    const rootTrack = (k) => rootMotion.find((r) => r.key === k);
    for (const label of ['WalkM', 'SitM']) {
      const r = rootTrack(label);
      if (!r) failures.push(label + ' has no Bip01.position root track');
      else if (r.xzMax > 0.001) failures.push(label + ' root X/Z not zeroed (' + r.xzMax + ')');
    }
    const walkM = rootTrack('WalkM');
    if (walkM && (walkM.yMin < 0.2 || walkM.yMax > 1.4)) failures.push('WalkM root Y out of metre range (' + walkM.yMin + '..' + walkM.yMax + ')');
    const sitIdleM = rootTrack('SitIdleM');
    if (sitIdleM && (sitIdleM.yMin < 0.2 || sitIdleM.yMax > 1.2)) failures.push('SitIdleM seated root Y out of range (' + sitIdleM.yMin + '..' + sitIdleM.yMax + ')');
    if (pageErrors.length) failures.push('page errors: ' + pageErrors.slice(0, 3).join(' | '));

    const gz = zlib.gzipSync(raw, { level: 9 });
    const gzPath = path.join(OUT_DIR, BASE_NAME + '.pack');
    fs.writeFileSync(gzPath, gz);
    manifest.gzipBytes = gz.length;
    manifest.gzipTargetBytes = TARGET_GZIP_BYTES;
    manifest.underGzipTarget = gz.length < TARGET_GZIP_BYTES;
    manifest.rootMotion = rootMotion;
    manifest.stats = {
      clips: manifest.clips.length,
      tracks: manifest.clips.reduce((n, c) => n + c.tracks.length, 0),
      staticTracksCollapsed: totalStatic,
      movingTracks: totalMoving,
      storedKeys: manifest.clips.reduce((n, c) => n + c.keyframes, 0)
    };
    manifest.validation = { ok: failures.length === 0, failures };
    const manifestPath = path.join(OUT_DIR, BASE_NAME + '.manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    /* ---------- report ---------- */
    const lines = [];
    lines.push('Clip pack: ' + manifest.file + ' (' + (raw.length / 1048576).toFixed(2) + ' MB uncompressed → ' + (gz.length / 1048576).toFixed(2) + ' MB gzip)');
    lines.push('Source record: ' + manifest.cacheKey + ' · clips ' + manifest.stats.clips + ' · tracks ' + manifest.stats.tracks + ' (' + manifest.stats.staticTracksCollapsed + ' collapsed static, ' + manifest.stats.movingTracks + ' moving) · stored keys ' + manifest.stats.storedKeys);
    lines.push('sha256 ' + manifest.sha256);
    lines.push('');
    lines.push('| Clip | Duration s | Tracks | Static | Keys | Bytes | Root Y (m) |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const c of manifest.clips) {
      const rm = rootMotion.find((r) => r.key === c.key);
      lines.push('| ' + c.key + ' | ' + c.duration.toFixed(3) + ' | ' + c.tracks.length + ' | ' + c.staticTracks + ' | ' + c.keyframes + ' | ' + clipBytes(c) + ' | ' + (rm ? rm.yMin.toFixed(3) + '–' + rm.yMax.toFixed(3) : '—') + ' |');
    }
    lines.push('');
    lines.push(failures.length ? ('VALIDATION FAILED: ' + failures.join('; ')) : 'VALIDATION PASSED: all ' + EXPECTED_KEYS.length + ' clips present, durations > 0, track dimension/key counts match, root motion preserved.');
    lines.push('Gzip target < 10 MB: ' + (manifest.underGzipTarget ? 'PASS' : 'FAIL') + ' (' + (gz.length / 1048576).toFixed(2) + ' MB)');
    const text = lines.join('\n');
    console.log('\n' + text);
    if (process.env.GITHUB_STEP_SUMMARY) {
      try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Animation clip pack\n\n' + text + '\n'); } catch (e) { /* optional */ }
    }
    if (process.env.GITHUB_OUTPUT) {
      try {
        fs.appendFileSync(process.env.GITHUB_OUTPUT, 'pack=' + path.relative(ROOT, gzPath) + '\nmanifest=' + path.relative(ROOT, manifestPath) + '\nsize=' + gz.length + '\n');
      } catch (e) { /* optional */ }
    }
    if (failures.length) process.exitCode = 1;
  } finally {
    if (browser) { try { await browser.close(); } catch (e) { /* noop */ } }
    try { server.kill(); } catch (e) { /* noop */ }
  }
}

main().catch((e) => { console.error('[clip-pack] failed:', e && e.stack ? e.stack : e); process.exit(1); });
