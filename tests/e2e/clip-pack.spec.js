import { test, expect } from '@playwright/test';
import { boot } from './helpers.js';

/* Compact animation clip pack loader (ticket ec823052).

   The GLB cast now fetches one gzipped clip pack instead of the 32 Rocketbox
   FBX files: the decoded clips keep the same 34 names, durations, track types
   and root motion, and the adapted tracks are cached in IndexedDB under the
   bumped v2 key. When the pack is missing or invalid the loader falls back to
   the unchanged FBX path. */
test.describe.configure({ mode: 'serial' });

const LOGICAL = ['Idle', 'Type', 'Walk', 'Run', 'StartWalk', 'StopWalk', 'Sit', 'StandUp', 'SitIdle', 'SitIdleTable', 'SitType', 'Talk', 'Listen', 'Present', 'Interact', 'TurnLeft', 'TurnRight'];
const EXPECTED_KEYS = LOGICAL.flatMap((l) => [l + 'M', l + 'F']).sort();
// Locomotion mocap pack (ticket ebfcba90): 13 logical clips x M/F on top of the
// 34 Rocketbox clips; the base IndexedDB cache record still stores 34 only.
const LOCO_LOGICAL = ['WalkBack', 'StrafeLeft', 'StrafeRight', 'Jog', 'Sprint', 'Accel', 'Decel', 'Stumble', 'CrouchIdle', 'CrouchWalk', 'JumpStart', 'JumpAir', 'JumpLand'];
const LOCO_KEYS = LOCO_LOGICAL.flatMap((l) => [l + 'M', l + 'F']).sort();
// Derived interaction clips (ticket 740f7efd): built at load from cast clips,
// never written into the base IndexedDB cache.
const INTERACTION_KEYS = ['OpenDoor', 'CloseDoor', 'Wave', 'Point', 'Handshake', 'Hug', 'Phone', 'PickUp', 'PutDown', 'LeanWall']
  .flatMap((l) => [l + 'M', l + 'F']).sort();
const ALL_KEYS = EXPECTED_KEYS.concat(LOCO_KEYS, INTERACTION_KEYS).sort();
const FBX_KEYS = EXPECTED_KEYS.concat(INTERACTION_KEYS).sort();

test('clip pack: first boot loads all 60 clips from the compact packs and caches the 34 Rocketbox clips under v2', async ({ page }) => {
  test.setTimeout(900000);
  const errors = await boot(page, 'low');
  expect(errors).toEqual([]);
  const r = await page.evaluate(async () => {
    const R = window.ONE_ROOM;
    const C = R.characters, rb = C.rb;
    const rootRange = (clip, name) => {
      const tr = clip.tracks.find((t) => t.name === name);
      if (!tr) return null;
      let min = Infinity, max = -Infinity, xz = 0;
      for (let i = 0; i + 2 < tr.values.length; i += 3) {
        const y = tr.values[i + 1];
        if (y < min) min = y;
        if (y > max) max = y;
        xz = Math.max(xz, Math.abs(tr.values[i]), Math.abs(tr.values[i + 2]));
      }
      return { min, max, xz };
    };
    const durations = {};
    for (const k of ['IdleM', 'TalkF', 'SitIdleM', 'WalkM', 'RunF', 'TurnLeftF']) durations[k] = +C.clips[k].duration.toFixed(3);
    let tracks = 0, quatTracks = 0, badTracks = 0;
    for (const clip of Object.values(C.clips)) {
      for (const tr of clip.tracks) {
        tracks++;
        const size = tr.getValueSize();
        if (size === 4) quatTracks++;
        if (size !== 3 && size !== 4) badTracks++;
        if (tr.values.length !== tr.times.length * size) badTracks++;
      }
    }
    const cache = await new Promise((resolve) => {
      const req = indexedDB.open('oneRoomAssets', 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore('clips'); } catch (e) { /* exists */ } };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('clips')) { resolve([]); return; }
        const cur = db.transaction('clips', 'readonly').objectStore('clips').openCursor();
        const out = [];
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) {
            out.push({ key: String(c.key), version: c.value && c.value.version, clips: c.value && c.value.clips ? Object.keys(c.value.clips).length : 0 });
            c.continue();
          } else resolve(out);
        };
        cur.onerror = () => resolve(out);
      };
      req.onerror = () => resolve([]);
    });
    const res = performance.getEntriesByType('resource');
    const pack = res.find((e) => /rocketbox-clips\.v1\.pack/.test(e.name));
    const locoPack = res.find((e) => /locomotion-clips\.v1\.pack/.test(e.name));
    return {
      clipSource: rb.clipSource,
      castClipSource: R.charactersInfo.cast.clipSource,
      clipPackError: rb.clipPackError,
      locoSource: rb.locoSource,
      locoPackError: rb.locoPackError,
      locoClips: rb.locoClipCount,
      clips: Object.keys(C.clips).sort(),
      durations,
      tracks, quatTracks, badTracks,
      walkRoot: rootRange(C.clips.WalkM, 'Bip01.position'),
      sitRoot: rootRange(C.clips.SitIdleM, 'Bip01.position'),
      sitRootHeights: rb.sitRoot,
      walkSpeed: rb.walkSpeed, runSpeed: rb.runSpeed,
      cache,
      packBytes: pack ? (pack.transferSize || pack.encodedBodySize) : 0,
      locoPackBytes: locoPack ? (locoPack.transferSize || locoPack.encodedBodySize) : 0,
      fbxRequests: res.filter((e) => /rocketbox\/anim\/.*\.fbx/.test(e.name)).length,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.clipSource).toBe('pack');
  expect(r.castClipSource).toBe('pack');
  expect(r.clipPackError).toBe(null);
  expect(r.locoSource).toBe('pack');
  expect(r.locoPackError).toBe(null);
  expect(r.locoClips).toBe(26);
  expect(r.clips).toEqual(ALL_KEYS);
  expect(r.fbxRequests, 'no FBX animation file is fetched when the packs load').toBe(0);
  expect(r.packBytes).toBeGreaterThan(1000000);
  expect(r.packBytes, 'first-boot clip transfer stays under 10 MB').toBeLessThan(10 * 1024 * 1024);
  expect(r.locoPackBytes).toBeGreaterThan(50000);
  expect(r.locoPackBytes, 'locomotion pack stays under 1.5 MB gzipped').toBeLessThan(1.5 * 1024 * 1024);
  expect(r.durations.IdleM).toBeCloseTo(11.667, 2);
  expect(r.durations.TalkF).toBeCloseTo(27.333, 2);
  expect(r.durations.SitIdleM).toBeCloseTo(36.1, 1);
  expect(r.durations.WalkM).toBeCloseTo(1.2, 2);
  expect(r.durations.RunF).toBeCloseTo(0.767, 2);
  expect(r.durations.TurnLeftF).toBeCloseTo(2.333, 2);
  expect(r.tracks).toBeGreaterThan(5000);
  expect(r.quatTracks).toBeGreaterThan(2500);
  expect(r.badTracks).toBe(0);
  expect(r.walkRoot.xz).toBeLessThan(0.001);
  expect(r.walkRoot.min).toBeGreaterThan(0.2);
  expect(r.walkRoot.max).toBeLessThan(1.4);
  expect(r.sitRoot.xz).toBeLessThan(0.001);
  expect(r.sitRoot.min).toBeGreaterThan(0.2);
  expect(r.sitRoot.max).toBeLessThan(1.2);
  expect(Math.abs(r.sitRootHeights.M - 0.59)).toBeLessThan(0.05);
  expect(Math.abs(r.sitRootHeights.F - 0.61)).toBeLessThan(0.05);
  expect(r.walkSpeed).toBeGreaterThan(0);
  expect(r.runSpeed).toBeGreaterThan(r.walkSpeed);
  const v2 = r.cache.find((c) => /^clips-v2:glb:/.test(c.key));
  expect(v2, 'the pack boot writes the v2 cache record: ' + JSON.stringify(r.cache)).toBeTruthy();
  expect(v2.version).toBe(2);
  expect(v2.clips, 'the base cache record stores the 34 Rocketbox clips; locomotion clips merge at load').toBe(34);
});

test('clip pack: a missing pack falls back to the FBX loader with the same clips', async ({ page }) => {
  test.setTimeout(900000);
  await page.route('**/assets/anim-pack/*', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' }));
  // The fallback parses 32 compressed FBX files in software WebGL; give it a
  // longer boot window than the pack path under shard contention.
  const errors = await boot(page, 'low', 480000);
  expect(errors).toEqual([]);
  const r = await page.evaluate(() => {
    const R = window.ONE_ROOM;
    const C = R.characters;
    return {
      clipSource: C.rb.clipSource,
      clipPackError: C.rb.clipPackError,
      locoSource: C.rb.locoSource,
      locoPackError: C.rb.locoPackError,
      clips: Object.keys(C.clips).sort(),
      walkSpeed: C.rb.walkSpeed,
      errors: R.errors
    };
  });
  expect(r.errors).toEqual([]);
  expect(r.clipSource).toBe('fbx');
  expect(r.clipPackError).toMatch(/404/);
  expect(r.locoSource).toBe('none');
  expect(r.locoPackError).toBeNull();
  expect(r.clips).toEqual(FBX_KEYS);
  expect(r.walkSpeed).toBeGreaterThan(0);
});
