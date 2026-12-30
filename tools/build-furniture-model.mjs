#!/usr/bin/env node
/* =========================================================
   SCANNED CC0 FURNITURE MODEL BUILDER (tickets da04aa75, f0e35a42)

   Builds the Product scanned furniture pilot assets from the official Poly
   Haven files API (never a guessed URL) and packs them with gltfpack
   (meshoptimizer):

     1. reads https://api.polyhaven.com/files/<asset> and takes the 1k glTF
        file plus every file listed in its `include` map (the .bin buffer and
        the 1k diffuse / normal / ARM textures);
     2. runs `gltfpack -i <asset>_1k.gltf -o <out>.glb -cc -kn -km` (plus
        `-si <ratio>` when the asset is simplified) so the mesh is quantised
        and compressed with EXT_meshopt_compression (decoded in the page by
        three's MeshoptDecoder) with the textures kept as JPEG inside the
        single GLB;
     3. parses the GLB header and checks the budget: EXT_meshopt_compression
        present, no Draco, a real mesh above the asset's triangle floor, and
        file/gzip size under its ceiling;
     4. writes each GLB and its manifest JSON (author, licence CC0, source
        URL, sizes, sha256, triangle count) under assets/models/furniture/.

   The workflow commits the outputs when they changed so the published site
   serves them from assets/models/furniture/.
   ========================================================= */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESOLUTION = '1k';
const OUT_DIR = path.join(ROOT, 'assets/models/furniture');

const ASSETS = [
  {
    asset: 'metal_office_desk',
    name: 'Metal Office Desk',
    author: 'Ulan Cabanilla (Poly Haven)',
    dimensionsMm: [2000, 947, 788],
    out: 'product-desk.glb',
    manifest: 'product-desk.manifest.json',
    describe: 'Product desk pilot (ticket da04aa75)',
    simplify: null,
    minTriangles: 500,
    maxBytes: 4 * 1024 * 1024,
    maxGzipBytes: 2 * 1024 * 1024
  },
  {
    asset: 'dining_chair_02',
    name: 'Dining Chair 02',
    author: 'James Ray Cock (Poly Haven)',
    dimensionsMm: [434, 576, 973],
    out: 'product-chair.glb',
    manifest: 'product-chair.manifest.json',
    describe: 'Product chair pilot (ticket f0e35a42): modern tufted-leather chair, simplified for the room budget',
    simplify: 0.55,
    minTriangles: 6000,
    maxBytes: 3 * 1024 * 1024,
    maxGzipBytes: 2.5 * 1024 * 1024
  },
  {
    asset: 'katana_stand_01',
    name: 'Katana Stand 01',
    author: 'Rico Cilliers (Poly Haven)',
    dimensionsMm: [296, 53, 182],
    out: 'product-monitor-stand.glb',
    manifest: 'product-monitor-stand.manifest.json',
    describe: 'Product monitor stand pilot (ticket 5662894e): scanned CC0 wooden display stand used as the monitor stand',
    simplify: null,
    minTriangles: 1000,
    maxBytes: 2 * 1024 * 1024,
    maxGzipBytes: 1.5 * 1024 * 1024
  }
];

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'X-Petros-Client': 'one-room-furniture-build/1.0 (CC0 asset build)' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return buf.length;
}

function parseGlb(raw) {
  if (raw.length < 20) throw new Error('GLB too small');
  if (raw.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB (bad magic)');
  if (raw.readUInt32LE(4) !== 2) throw new Error('unsupported GLB version ' + raw.readUInt32LE(4));
  const jsonLen = raw.readUInt32LE(12);
  if (raw.readUInt32LE(16) !== 0x4e4f534a) throw new Error('first GLB chunk is not JSON');
  return JSON.parse(raw.toString('utf8', 20, 20 + jsonLen));
}

function countTriangles(json) {
  let tris = 0, meshes = 0;
  const accessors = json.accessors || [];
  for (const mesh of json.meshes || []) {
    meshes++;
    for (const prim of mesh.primitives || []) {
      const mode = prim.mode === undefined ? 4 : prim.mode;
      if (mode !== 4) continue;
      const idx = prim.indices !== undefined ? accessors[prim.indices] : prim.attributes && accessors[prim.attributes.POSITION];
      if (idx && idx.count) tris += Math.floor(idx.count / 3);
    }
  }
  return { tris, meshes };
}

async function buildOne(cfg, bin) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-furniture-'));
  const api = 'https://api.polyhaven.com/files/' + cfg.asset;
  console.log('[furniture] ' + cfg.asset + ': fetching ' + api);
  const res = await fetch(api, { headers: { 'X-Petros-Client': 'one-room-furniture-build/1.0 (CC0 asset build)' } });
  if (!res.ok) throw new Error('Poly Haven API HTTP ' + res.status + ' for ' + cfg.asset);
  const files = await res.json();
  const set = files && files.gltf && files.gltf[RESOLUTION] && files.gltf[RESOLUTION].gltf;
  if (!set || !set.url) throw new Error('files API has no gltf/' + RESOLUTION + ' entry for ' + cfg.asset);
  const mainName = path.basename(set.url);
  const mainPath = path.join(tmp, mainName);
  let downloaded = 0, bytes = 0;
  downloaded++;
  bytes += await download(set.url, mainPath);
  for (const [rel, info] of Object.entries(set.include || {})) {
    downloaded++;
    bytes += await download(info.url, path.join(tmp, rel));
  }
  console.log('[furniture] ' + cfg.asset + ': downloaded ' + downloaded + ' source files, ' + (bytes / 1024).toFixed(0) + ' KiB');

  const outPath = path.join(OUT_DIR, cfg.out);
  const args = ['-i', mainPath, '-o', outPath, '-cc', '-kn', '-km'];
  if (cfg.simplify) args.push('-si', String(cfg.simplify));
  const pack = spawnSync(bin, args, { cwd: ROOT, encoding: 'utf8' });
  if (pack.stdout) process.stdout.write(pack.stdout);
  if (pack.stderr) process.stderr.write(pack.stderr);
  if (pack.status !== 0) throw new Error('gltfpack exited with ' + pack.status + ' for ' + cfg.asset);
  if (!fs.existsSync(outPath)) throw new Error('gltfpack produced no ' + cfg.out);

  const raw = fs.readFileSync(outPath);
  const gzip = zlib.gzipSync(raw, { level: 9 });
  const json = parseGlb(raw);
  const { tris, meshes } = countTriangles(json);
  const extensionsUsed = json.extensionsUsed || [];

  const failures = [];
  if (!extensionsUsed.includes('EXT_meshopt_compression')) failures.push('EXT_meshopt_compression missing (meshopt compression not applied)');
  if (extensionsUsed.includes('KHR_draco_mesh_compression')) failures.push('Draco extension present (decoder not shipped)');
  if (tris < cfg.minTriangles) failures.push('only ' + tris + ' triangles (expected >= ' + cfg.minTriangles + ')');
  if (raw.length > cfg.maxBytes) failures.push('GLB is ' + raw.length + ' bytes (over ' + cfg.maxBytes + ')');
  if (gzip.length > cfg.maxGzipBytes) failures.push('gzip is ' + gzip.length + ' bytes (over ' + cfg.maxGzipBytes + ')');

  const manifest = {
    asset: cfg.asset,
    name: cfg.name,
    author: cfg.author,
    source: 'https://polyhaven.com/a/' + cfg.asset,
    api,
    license: 'CC0',
    licenseUrl: 'https://polyhaven.com/license',
    dimensionsMm: cfg.dimensionsMm,
    resolution: RESOLUTION,
    tool: 'gltfpack -cc -kn -km' + (cfg.simplify ? ' -si ' + cfg.simplify : '') + ' (meshoptimizer)'
  };
  if (cfg.simplify) manifest.simplify = cfg.simplify;
  Object.assign(manifest, {
    file: cfg.out,
    bytes: raw.length,
    gzipBytes: gzip.length,
    sha256: crypto.createHash('sha256').update(raw).digest('hex'),
    triangles: tris,
    meshes,
    materials: (json.materials || []).length,
    images: (json.images || []).length,
    extensionsUsed,
    validation: { ok: failures.length === 0, failures }
  });
  fs.writeFileSync(path.join(OUT_DIR, cfg.manifest), JSON.stringify(manifest, null, 2));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* optional */ }
  return { cfg, manifest, raw, gzip, failures };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const bin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'gltfpack.cmd' : 'gltfpack');
  if (!fs.existsSync(bin)) throw new Error('gltfpack binary not found at ' + path.relative(ROOT, bin) + ' (run npm install)');
  const results = [];
  for (const cfg of ASSETS) results.push(await buildOne(cfg, bin));

  const lines = [];
  lines.push('| Asset | Source (Poly Haven) | Output | Size | Gzip | Geometry | Extensions | Validation |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const { cfg, manifest, raw, gzip, failures } of results) {
    lines.push('| ' + cfg.name + ' (' + cfg.author + ', ' + manifest.license + ') ' + (cfg.simplify ? '· simplify ' + cfg.simplify : '') +
      ' | ' + manifest.source + ' | assets/models/furniture/' + cfg.out + ' | ' + (raw.length / 1024).toFixed(1) + ' KiB' +
      ' | ' + (gzip.length / 1024).toFixed(1) + ' KiB | ' + manifest.triangles + ' tris · ' + manifest.meshes + ' meshes · ' +
      manifest.materials + ' materials · ' + manifest.images + ' images | ' + (manifest.extensionsUsed.join(', ') || 'none') +
      ' | ' + (failures.length ? 'FAILED: ' + failures.join('; ') : 'PASSED') + ' |');
  }
  lines.push('');
  lines.push('| File | sha256 |');
  lines.push('| --- | --- |');
  for (const { cfg, manifest } of results) lines.push('| ' + cfg.out + ' | ' + manifest.sha256 + ' |');
  const text = lines.join('\n');
  console.log('\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Scanned furniture models\n\n' + text + '\n'); } catch (e) { /* optional */ }
  }
  if (results.some((r) => r.failures.length)) process.exitCode = 1;
}

main().catch((e) => { console.error('[furniture] failed:', e && e.stack ? e.stack : e); process.exit(1); });
