import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': cacheControl });
    res.end(data);
  });
}).listen(port, host, () => console.log('serving ' + root + ' on http://' + host + ':' + port));
