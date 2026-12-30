import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createAiProxy } from './ai-proxy.mjs';
import { createSyncService } from './sync-service.mjs';
import { createStartupBrain } from './startup-brain.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';
const ai = createAiProxy();
const startupBrain = createStartupBrain({ ai });
// 09C: optional stable-host sync service. Authorization token and persistent
// store path come from the owner's host environment; preview storage is not a
// permanent database (see docs/QA_REPORT_36_TASKS.md).
const sync = createSyncService({ token: process.env.SYNC_TOKEN || null, storePath: process.env.SYNC_STORE_PATH || null });
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.hdr': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm'
};
/* Phase 1: the room boots by downloading ~67 MB, most of it the Rocketbox
   animation FBX files. They are served uncompressed today, so the first visit
   spends ~28 s on the network alone. Compress static payloads on the way out
   (cached per file mtime) and leave already-compressed formats alone. */
/* The .fbx animation sources are stored gzip-compressed already (ticket
   ec823052), so they are served as-is; gzipping them again on the way out
   would only inflate them twice. */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.glb', '.gltf', '.svg', '.hdr', '.wasm']);
const gzipCache = new Map();
function gzipFor(file, stat) {
  const key = file + ':' + stat.mtimeMs + ':' + stat.size;
  let buf = gzipCache.get(key);
  if (!buf) {
    buf = zlib.gzipSync(fs.readFileSync(file), { level: 6 });
    if (gzipCache.size > 64) gzipCache.clear();
    gzipCache.set(key, buf);
  }
  return buf;
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // AIGAMERIA AI proxy: same-origin endpoints for the page; the key stays on the
  // server (process.env.AIGAMERIA_API_KEY). Startup blueprint analysis is stored
  // as a JSON file in data/startup-blueprint.json.
  if (url.pathname.startsWith('/api/ai/')) { ai.handle(req, res, url); return; }
  if (url.pathname.startsWith('/api/startup/')) { startupBrain.handle(req, res, url); return; }
  if (url.pathname.startsWith('/api/sync/')) { sync.handle(req, res, url); return; }
  let file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found: ' + url.pathname); return; }
    const cacheControl = url.pathname.startsWith('/assets/') ? 'public, max-age=86400' : 'no-store';
    const ext = path.extname(file).toLowerCase();
    const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    if (acceptsGzip && COMPRESSIBLE.has(ext)) {
      try {
        const gz = gzipFor(file, fs.statSync(file));
        res.writeHead(200, {
          'content-type': MIME[ext] || 'application/octet-stream',
          'cache-control': cacheControl,
          'content-encoding': 'gzip',
          vary: 'Accept-Encoding',
          'content-length': gz.length
        });
        res.end(gz);
        return;
      } catch (e) { /* fall through to the uncompressed response */ }
    }
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': cacheControl });
    res.end(data);
  });
}).listen(port, host, () => console.log('serving ' + root + ' on http://' + host + ':' + port));
