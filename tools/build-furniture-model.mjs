#!/usr/bin/env node
/* =========================================================
   SCANNED CC0 FURNITURE MODEL BUILDER (ticket da04aa75)

   Builds the Product desk pilot asset from the official Poly Haven files
   API (never a guessed URL) and packs it with gltfpack (meshoptimizer):

     1. reads https://api.polyhaven.com/files/metal_office_desk and takes the
        1k glTF file plus every file listed in its `include` map (the .bin
        buffer and the 1k diffuse / normal / ARM textures);
     2. runs `gltfpack -i metal_office_desk_1k.gltf -o product-desk.glb -cc -kn -km`
        so the mesh is quantised and compressed with EXT_meshopt_compression
        (decoded in the page by three's MeshoptDecoder) with the textures kept
        as JPEG inside the single GLB;
     3. parses the GLB header and checks the budget: EXT_meshopt_compression
        present, no Draco, a real mesh (>= 500 triangles), file < 4 MB and
        gzipped < 2 MB;
     4. writes assets/models/furniture/product-desk.glb and a manifest JSON
        (author, licence CC0, source URL, sizes, sha256, triangle count).

   The workflow commits both files when they changed so the published site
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
const ASSET = 'metal_office_desk';
const RESOLUTION = '1k';
const OUT_DIR = path.join(ROOT, 'assets/models/furniture');
const OUT_NAME = 'product-desk.glb';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_GZIP_BYTES = 2 * 1024 * 1024;
const MIN_TRIANGLES = 500;

const META = {
  asset: ASSET,
  name: 'Metal Office Desk',
  author: 'Ulan Cabanilla (Poly Haven)',
  source: 'https://polyhaven.com/a/' + ASSET,
  api: 'https://api.polyhaven.com/files/' + ASSET,
  license: 'CC0',
  licenseUrl: 'https://polyhaven.com/license',
  dimensionsMm: [2000, 947, 788],
  resolution: RESOLUTION
};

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
  const json = JSON.parse(raw.toString('utf8', 20, 20 + jsonLen));
  return json;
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

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-furniture-'));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('[furniture] fetching ' + META.api);
  const res = await fetch(META.api, { headers: { 'X-Petros-Client': 'one-room-furniture-build/1.0 (CC0 asset build)' } });
  if (!res.ok) throw new Error('Poly Haven API HTTP ' + res.status);
  const files = await res.json();
  const set = files && files.gltf && files.gltf[RESOLUTION] && files.gltf[RESOLUTION].gltf;
  if (!set || !set.url) throw new Error('files API has no gltf/' + RESOLUTION + ' entry for ' + ASSET);
  const mainName = path.basename(set.url);
  const mainPath = path.join(tmp, mainName);
  const downloads = [];
  downloads.push({ file: mainName, bytes: await download(set.url, mainPath) });
  for (const [rel, info] of Object.entries(set.include || {})) {
    const dest = path.join(tmp, rel);
    downloads.push({ file: rel, bytes: await download(info.url, dest) });
  }
  console.log('[furniture] downloaded ' + downloads.length + ' source files, ' + (downloads.reduce((n, d) => n + d.bytes, 0) / 1024).toFixed(0) + ' KiB');

  const bin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'gltfpack.cmd' : 'gltfpack');
  if (!fs.existsSync(bin)) throw new Error('gltfpack binary not found at ' + path.relative(ROOT, bin) + ' (run npm install)');
  const outPath = path.join(OUT_DIR, OUT_NAME);
  const args = ['-i', mainPath, '-o', outPath, '-cc', '-kn', '-km'];
  const pack = spawnSync(bin, args, { cwd: ROOT, encoding: 'utf8' });
  if (pack.stdout) process.stdout.write(pack.stdout);
  if (pack.stderr) process.stderr.write(pack.stderr);
  if (pack.status !== 0) throw new Error('gltfpack exited with ' + pack.status);
  if (!fs.existsSync(outPath)) throw new Error('gltfpack produced no ' + OUT_NAME);

  const raw = fs.readFileSync(outPath);
  const gzip = zlib.gzipSync(raw, { level: 9 });
  const json = parseGlb(raw);
  const { tris, meshes } = countTriangles(json);
  const extensionsUsed = json.extensionsUsed || [];

  const failures = [];
  if (!extensionsUsed.includes('EXT_meshopt_compression')) failures.push('EXT_meshopt_compression missing (meshopt compression not applied)');
  if (extensionsUsed.includes('KHR_draco_mesh_compression')) failures.push('Draco extension present (decoder not shipped)');
  if (tris < MIN_TRIANGLES) failures.push('only ' + tris + ' triangles (expected a scanned mesh)');
  if (raw.length > MAX_BYTES) failures.push('GLB is ' + raw.length + ' bytes (over ' + MAX_BYTES + ')');
  if (gzip.length > MAX_GZIP_BYTES) failures.push('gzip is ' + gzip.length + ' bytes (over ' + MAX_GZIP_BYTES + ')');

  const manifest = Object.assign({}, META, {
    tool: 'gltfpack -cc -kn -km (meshoptimizer)',
    file: OUT_NAME,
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
  const manifestPath = path.join(OUT_DIR, 'product-desk.manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  const lines = [];
  lines.push('| Field | Value |');
  lines.push('| --- | --- |');
  lines.push('| Asset | ' + META.name + ' (' + ASSET + ', Poly Haven ' + META.resolution + ') |');
  lines.push('| Author / licence | ' + META.author + ' / ' + META.license + ' |');
  lines.push('| Source | ' + META.source + ' |');
  lines.push('| Output | assets/models/furniture/' + OUT_NAME + ' |');
  lines.push('| Size | ' + (raw.length / 1024).toFixed(1) + ' KiB (' + (gzip.length / 1024).toFixed(1) + ' KiB gzip) |');
  lines.push('| Geometry | ' + tris + ' triangles · ' + meshes + ' meshes · ' + (json.materials || []).length + ' materials · ' + (json.images || []).length + ' images |');
  lines.push('| Extensions | ' + (extensionsUsed.join(', ') || 'none') + ' |');
  lines.push('| sha256 | ' + manifest.sha256 + ' |');
  lines.push('| Validation | ' + (failures.length ? 'FAILED: ' + failures.join('; ') : 'PASSED: meshopt-compressed scanned mesh inside the size budget') + ' |');
  const text = lines.join('\n');
  console.log('\n' + text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Scanned furniture model\n\n' + text + '\n'); } catch (e) { /* optional */ }
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* optional */ }
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => { console.error('[furniture] failed:', e && e.stack ? e.stack : e); process.exit(1); });
