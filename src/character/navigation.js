import * as THREE from 'three';
import {
  init as initRecast, NavMeshQuery, Crowd, exportNavMesh, importNavMesh,
  exportTileCache, importTileCache
} from '@recast-navigation/core';
import { generateSoloNavMesh, generateTileCache, createDefaultTileCacheMeshProcess } from '@recast-navigation/generators';
import { PHYS } from './physics.js';

/* =========================================================
   AIGAMERIA CHARACTER ENGINE — navigation (recast-navigation 0.44.0)

   The NavMesh is generated from the layout's real colliders (floor bounds
   minus every obstacle footprint) with Recast's TileCache generator, so
   moving obstacles can be added and removed and only the tiles they touch
   are rebuilt (tileCache.update(navMesh)), never the whole mesh. The
   generated TileCache + NavMesh are exported (exportTileCache), kept in
   localStorage and imported on the next visit instead of being rebuilt.
   ========================================================= */

const NAV_VERSION = 3;
const NAV_CELL = 0.25;
const NAV_STORE_PREFIX = 'aigemeria.navmesh.';

/* Recast configuration in voxels (cs/ch are metres per voxel), the units
   recast-navigation's own generators use. tileSize 32 = 6.4 m tiles: the
   room is a 5 x 3 tile grid, so a moved obstacle touches only a few tiles. */
const NAV_CONFIG = {
  cs: 0.2, ch: 0.1,
  walkableSlopeAngle: 50,
  walkableHeight: 19,     // 1.9 m agent height
  walkableClimb: 3,       // 0.3 m climbable step
  walkableRadius: 2,      // 0.4 m agent radius
  maxEdgeLen: 14,
  maxSimplificationError: 1.3,
  minRegionArea: 8,
  mergeRegionArea: 20,
  maxVertsPerPoly: 6,
  detailSampleDist: 6,
  detailSampleMaxError: 1,
  buildBvTree: true
};
const TILE_CACHE_CONFIG = Object.assign({}, NAV_CONFIG, {
  tileSize: 32, expectedLayersPerTile: 4, maxObstacles: 128
});

const NAV_CELL_M = NAV_CELL;

function bytesToBase64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(s);
}

function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function hashLayout(colliders, bounds) {
  let h = 2166136261;
  const mix = (v) => { h ^= Math.round(v * 100) | 0; h = Math.imul(h, 16777619); };
  mix(bounds.minX); mix(bounds.maxX); mix(bounds.minZ); mix(bounds.maxZ);
  mix(TILE_CACHE_CONFIG.tileSize); mix(NAV_VERSION);
  for (const c of colliders) { mix(c.x); mix(c.z); mix(c.hw); mix(c.hd); mix(c.ry || 0); }
  return (h >>> 0).toString(36);
}

/* Rasterise the walkable floor: cells inside the room and clear of every
   obstacle footprint. Returns a Uint8Array of nx * nz. */
export function rasterizeFloor(colliders, bounds = PHYS.bounds, cell = NAV_CELL_M) {
  const x0 = bounds.minX, z0 = bounds.minZ;
  const nx = Math.max(1, Math.round((bounds.maxX - bounds.minX) / cell));
  const nz = Math.max(1, Math.round((bounds.maxZ - bounds.minZ) / cell));
  const grid = new Uint8Array(nx * nz).fill(1);
  for (const c of colliders) {
    const cos = Math.abs(Math.cos(c.ry || 0)), sin = Math.abs(Math.sin(c.ry || 0));
    const ex = c.hw * cos + c.hd * sin;
    const ez = c.hw * sin + c.hd * cos;
    const ix0 = Math.max(0, Math.floor((c.x - ex - x0) / cell));
    const ix1 = Math.min(nx - 1, Math.floor((c.x + ex - x0) / cell));
    const iz0 = Math.max(0, Math.floor((c.z - ez - z0) / cell));
    const iz1 = Math.min(nz - 1, Math.floor((c.z + ez - z0) / cell));
    for (let iz = iz0; iz <= iz1; iz++) {
      const cz = z0 + (iz + 0.5) * cell;
      for (let ix = ix0; ix <= ix1; ix++) {
        const cx = x0 + (ix + 0.5) * cell;
        const dx = cx - c.x, dz = cz - c.z;
        const lx = dx * Math.cos(c.ry || 0) - dz * Math.sin(c.ry || 0);
        const lz = dx * Math.sin(c.ry || 0) + dz * Math.cos(c.ry || 0);
        if (Math.abs(lx) <= c.hw && Math.abs(lz) <= c.hd) grid[iz * nx + ix] = 0;
      }
    }
  }
  return { grid, nx, nz, x0, z0, cell };
}

/* Greedy maximal rectangles over the walkable cells: the triangle soup fed
   to Recast, and what the debug overlay draws. */
export function walkableRectangles(raster) {
  const { grid, nx, nz, x0, z0, cell } = raster;
  const g = Uint8Array.from(grid);
  const rects = [];
  for (let iz = 0; iz < nz; iz++) {
    let ix = 0;
    while (ix < nx) {
      if (!g[iz * nx + ix]) { ix++; continue; }
      let ix1 = ix;
      while (ix1 + 1 < nx && g[iz * nx + ix1 + 1]) ix1++;
      let iz1 = iz;
      while (iz1 + 1 < nz) {
        let ok = true;
        for (let xx = ix; xx <= ix1; xx++) if (!g[(iz1 + 1) * nx + xx]) { ok = false; break; }
        if (!ok) break;
        iz1++;
      }
      for (let zz = iz; zz <= iz1; zz++) for (let xx = ix; xx <= ix1; xx++) g[zz * nx + xx] = 0;
      rects.push({ x: x0 + ix * cell, z: z0 + iz * cell, w: (ix1 - ix + 1) * cell, d: (iz1 - iz + 1) * cell });
      ix = ix1 + 1;
    }
  }
  return rects;
}

export function rectanglesToTriangles(rects) {
  const positions = [], indices = [];
  for (const r of rects) {
    const p0 = [r.x, 0, r.z], p1 = [r.x, 0, r.z + r.d];
    const p2 = [r.x + r.w, 0, r.z + r.d], p3 = [r.x + r.w, 0, r.z];
    const base = positions.length / 3;
    positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
    // Up-facing (+Y) winding.
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions, indices };
}

/* The region an agent can stand in: the walkable cells after eroding by the
   agent radius (what Recast's erodeWalkableArea produces on the floor). */
export function erodedFloor(raster, radiusMetres) {
  const { grid, nx, nz, cell } = raster;
  const r = Math.ceil(radiusMetres / cell);
  const out = new Uint8Array(nx * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      if (!grid[z * nx + x]) continue;
      let ok = true;
      for (let dz = -r; dz <= r && ok; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r + 1) continue;
          const xx = x + dx, zz = z + dz;
          if (xx < 0 || zz < 0 || xx >= nx || zz >= nz || !grid[zz * nx + xx]) { ok = false; break; }
        }
      }
      out[z * nx + x] = ok ? 1 : 0;
    }
  }
  return out;
}

export class NavEngine {
  constructor() {
    this.ready = false;
    this.navMesh = null;
    this.tileCache = null;
    this.query = null;
    this.crowd = null;
    this.cached = false;
    this.buildMs = 0;
    this.navMeshBytes = 0;
    this.rects = null;
    this.eroded = null;
    this.navRects = null;
    this.obstacles = [];
    this.stats = { builds: 0, cacheHits: 0, failures: 0, tileUpdates: 0, obstacleUpdates: 0 };
    this.useTileCache = true;
  }

  async init() {
    if (this.ready) return;
    await initRecast();
    this.ready = true;
  }

  dispose() {
    for (const o of this.obstacles) {
      try { if (this.tileCache && this.tileCache.removeObstacle) this.tileCache.removeObstacle(o.obstacle); } catch (e) { /* noop */ }
    }
    this.obstacles = [];
    if (this.crowd) { try { this.crowd.destroy(); } catch (e) { /* noop */ } this.crowd = null; }
    if (this.query) { try { this.query.destroy(); } catch (e) { /* noop */ } this.query = null; }
    if (this.navMesh) { try { this.navMesh.destroy(); } catch (e) { /* noop */ } this.navMesh = null; }
    this.tileCache = null;
  }

  build(colliders, cacheKey) {
    this.dispose();
    const raster = rasterizeFloor(colliders);
    this.rects = walkableRectangles(raster);
    this.eroded = erodedFloor(raster, PHYS.player.radius + 0.08);
    // The region agents can actually stand in: what the debug overlay draws
    // as the navigation mesh.
    this.navRects = walkableRectangles({ grid: this.eroded, nx: raster.nx, nz: raster.nz, x0: raster.x0, z0: raster.z0, cell: raster.cell });
    this.rasterDims = { nx: raster.nx, nz: raster.nz, x0: raster.x0, z0: raster.z0, cell: raster.cell };
    this.navMeshBytes = 0;
    const key = NAV_STORE_PREFIX + 'v' + NAV_VERSION + '.' + cacheKey + '.' + hashLayout(colliders, PHYS.bounds);

    let cachedBytes = null;
    try {
      const stored = window.localStorage.getItem(key);
      if (stored) cachedBytes = base64ToBytes(stored);
    } catch (e) { cachedBytes = null; }

    if (cachedBytes) {
      try {
        const imported = importTileCache(cachedBytes, createDefaultTileCacheMeshProcess());
        if (imported && imported.navMesh && imported.tileCache) {
          this.navMesh = imported.navMesh;
          this.tileCache = imported.tileCache;
          this.query = new NavMeshQuery(this.navMesh, { maxNodes: 1024 });
          this.cached = true; this.buildMs = 0;
          this.navMeshBytes = cachedBytes.length;
          this.stats.cacheHits++;
          return { success: true, cached: true, buildMs: 0, bytes: cachedBytes.length, rects: this.rects.length, triangles: this.rects.length * 2, tileCache: true };
        }
      } catch (e) { /* stored mesh unreadable: rebuild below */ }
    }

    const { positions, indices } = rectanglesToTriangles(this.rects);
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let result = null;
    if (this.useTileCache && typeof generateTileCache === 'function') {
      try {
        result = generateTileCache(positions, indices, Object.assign({}, TILE_CACHE_CONFIG, {
          tileCacheMeshProcess: createDefaultTileCacheMeshProcess()
        }));
      } catch (e) { result = null; }
    }
    let usedTileCache = !!(result && result.success && result.tileCache);
    if (!usedTileCache) {
      result = generateSoloNavMesh(positions, indices, NAV_CONFIG);
    }
    this.buildMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.stats.builds++;
    if (!result || !result.success) {
      this.stats.failures++;
      return { success: false, error: result ? result.error : 'navmesh build failed', buildMs: this.buildMs, rects: this.rects.length };
    }
    this.navMesh = result.navMesh;
    this.tileCache = usedTileCache ? result.tileCache : null;
    this.query = new NavMeshQuery(this.navMesh, { maxNodes: 1024 });
    this.cached = false;
    try {
      let exported = null;
      if (this.tileCache) exported = exportTileCache(this.navMesh, this.tileCache);
      else exported = exportNavMesh(this.navMesh);
      this.navMeshBytes = exported.length;
      window.localStorage.setItem(key, bytesToBase64(exported));
    } catch (e) { /* storage full or private mode: the NavMesh still works */ }
    return { success: true, cached: false, buildMs: +this.buildMs.toFixed(1), bytes: this.navMeshBytes, rects: this.rects.length, triangles: indices.length / 3, tileCache: usedTileCache };
  }

  createCrowd(maxAgents) {
    if (this.crowd) { try { this.crowd.destroy(); } catch (e) { /* noop */ } }
    this.crowd = new Crowd(this.navMesh, { maxAgents, maxAgentRadius: 0.45 });
    return this.crowd;
  }

  /* ---------------- TileCache moving obstacles ---------------- */
  /* A box obstacle for the TileCache: halfExtents y is tall enough to cut the
     corridor for good, so no path can be planned through it. */
  addObstacle(x, z, hw, hd, ry = 0) {
    if (!this.tileCache) return null;
    const pos = { x, y: 0.4, z };
    const half = { x: Math.max(0.12, hw), y: 1.2, z: Math.max(0.12, hd) };
    const r = this.tileCache.addBoxObstacle(pos, half, ry || 0);
    if (!r || !r.success) return null;
    const entry = { obstacle: r.obstacle, x, z, hw: half.x, hd: half.z, ry: ry || 0 };
    this.obstacles.push(entry);
    this.stats.obstacleUpdates++;
    return entry;
  }

  removeObstacle(entry) {
    if (!entry) return false;
    if (this.tileCache && this.tileCache.removeObstacle) {
      try { this.tileCache.removeObstacle(entry.obstacle); } catch (e) { return false; }
    }
    const i = this.obstacles.indexOf(entry);
    if (i >= 0) this.obstacles.splice(i, 1);
    return true;
  }

  moveObstacle(entry, x, z, ry = 0) {
    if (!entry || !this.tileCache) return false;
    try { this.tileCache.removeObstacle(entry.obstacle); } catch (e) { /* noop */ }
    const pos = { x, y: 0.4, z };
    const half = { x: entry.hw, y: 1.2, z: entry.hd };
    const r = this.tileCache.addBoxObstacle(pos, half, ry);
    if (!r || !r.success) return false;
    entry.obstacle = r.obstacle; entry.x = x; entry.z = z; entry.ry = ry;
    this.stats.obstacleUpdates++;
    return true;
  }

  /* Rebuild only the tiles touched by obstacle requests, a bounded number of
     passes per call so no single frame rebuilds the whole mesh. */
  updateMesh(maxPasses = 4) {
    if (!this.tileCache || !this.navMesh) return { upToDate: true, updates: 0 };
    let upToDate = false, updates = 0;
    for (let i = 0; i < maxPasses; i++) {
      let r = null;
      try { r = this.tileCache.update(this.navMesh); } catch (e) { break; }
      updates++; this.stats.tileUpdates++;
      upToDate = !!(r && r.upToDate);
      if (upToDate) break;
    }
    return { upToDate, updates };
  }

  /* Nearest walkable point to (x, z). */
  nearestPoint(x, z) {
    if (!this.query) return { success: false, point: { x, y: 0, z } };
    const r = this.query.findClosestPoint({ x, y: 0, z }, { halfExtents: { x: 3, y: 2, z: 3 } });
    return r;
  }

  /* A random walkable point near (x, z). Detour can hand back a point
     outside the circle when the circle crosses a navmesh gap, so a point
     outside the radius is drawn again (a bounded number of times). */
  randomNear(x, z, radius) {
    if (!this.query) return { success: false, randomPoint: { x, y: 0, z } };
    let best = null, bestD = Infinity;
    for (let i = 0; i < 6; i++) {
      const r = this.query.findRandomPointAroundCircle({ x, y: 0, z }, radius, { halfExtents: { x: 2, y: 2, z: 2 } });
      if (!r || !r.randomPoint) continue;
      const d = Math.hypot(r.randomPoint.x - x, r.randomPoint.z - z);
      if (d <= radius + 0.05) return r;
      if (d < bestD) { bestD = d; best = r; }
    }
    return best || { success: false, randomPoint: { x, y: 0, z } };
  }

  /* Smooth path between two world positions, for debug drawing and for
     validating that a target is actually reachable. */
  path(from, to) {
    if (!this.query) return { success: false, path: [] };
    return this.query.computePath({ x: from.x, y: 0, z: from.z }, { x: to.x, y: 0, z: to.z }, { maxStraightPathPoints: 128 });
  }
}
