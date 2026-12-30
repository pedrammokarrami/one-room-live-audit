/* =========================================================
   ASSET LICENCE MANIFEST & VALIDATOR — QA 02A

   Every shipped file in assets/ carries its source URL, author, licence,
   whether raw redistribution is allowed, the attribution obligation, size
   (filled when hashed in the browser or by tools/check-assets.mjs), SHA-256
   and destination. validateAssetManifest() rejects any record whose licence
   is missing or unknown, and reports exactly which ones were rejected.
   ========================================================= */

export const ASSET_LICENCES = {
  rocketbox: {
    name: 'Microsoft Rocketbox', license: 'MIT', licenseUrl: 'https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE',
    rawRedistribution: true, attribution: 'Microsoft Rocketbox (MIT); PBR GLB conversion by CodePawl (MIT).',
    source: 'https://github.com/microsoft/Microsoft-Rocketbox'
  },
  threeExamples: {
    name: 'three.js examples', license: 'See source', licenseUrl: 'https://github.com/mrdoob/three.js/blob/dev/LICENSE',
    rawRedistribution: true, attribution: 'three.js examples (MIT); avatar.glb is Ready Player Me (check RPM terms), rig_source.glb is Mixamo (Adobe Mixamo terms).',
    source: 'https://github.com/mrdoob/three.js/tree/dev/examples/models'
  },
  polyHaven: {
    name: 'Poly Haven', license: 'CC0', licenseUrl: 'https://polyhaven.com/license',
    rawRedistribution: true, attribution: 'Optional credit: Poly Haven (CC0).',
    source: 'https://polyhaven.com/our-api'
  },
  quaternius: {
    name: 'Quaternius Universal Animation Library', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    rawRedistribution: true, attribution: 'Quaternius Universal Animation Library (CC0 1.0); optional credit.',
    source: 'https://quaternius.com/packs/universalanimationlibrary.html'
  }
};

const R = ASSET_LICENCES.rocketbox;
const T = ASSET_LICENCES.threeExamples;
const P = ASSET_LICENCES.polyHaven;
const Q = ASSET_LICENCES.quaternius;

const GLB_CAST = ['business-male-01', 'business-male-02', 'business-male-03', 'business-male-04', 'business-male-05', 'business-male-06',
  'business-female-01', 'business-female-02', 'business-female-03', 'business-female-04'];

export const ASSET_MANIFEST = [
  ...GLB_CAST.map((n) => ({
    path: 'assets/metahuman/mobile/' + n + '.glb', kind: 'character-glb', author: 'Microsoft Rocketbox / CodePawl conversion',
    sourceUrl: 'https://github.com/codepawl/rocketbox-avatars-glb', license: R.license, licenseUrl: R.licenseUrl,
    rawRedistribution: true, attribution: R.attribution, destination: 'published', bytes: null, sha256: null
  })),
  ...['business-female-02', 'business-female-02_lod1', 'business-female-02_lod2', 'business-female-02_lod3'].map((n) => ({
    path: 'assets/metahuman/' + n + '.glb', kind: 'character-lod', author: 'Microsoft Rocketbox / CodePawl conversion',
    sourceUrl: 'https://github.com/codepawl/rocketbox-avatars-glb', license: R.license, licenseUrl: R.licenseUrl,
    rawRedistribution: true, attribution: R.attribution, destination: 'published', bytes: null, sha256: null
  })),
  ...['f_gestic_listen_neutral_01', 'f_gestic_presentation_left_01', 'f_gestic_talk_neutral_01', 'f_idle_look_around_01',
    'f_idle_neutral_01', 'f_run_neutral_01', 'f_sit_chair_idle_look_around', 'f_sit_chair_idle_neutral_01',
    'f_sit_down_chair_01', 'f_sit_stand_up_chair_01', 'f_sit_table_breathe_01', 'f_sit_table_idle_look_around',
    'f_turn_left_90', 'f_turn_right_90', 'f_walk_neutral_01', 'f_work_table',
    'm_gestic_listen_neutral_01', 'm_gestic_presentation_left_01', 'm_gestic_talk_neutral_01', 'm_idle_look_around_01',
    'm_idle_neutral_01', 'm_run_neutral_01', 'm_sit_chair_idle_look_around', 'm_sit_chair_idle_neutral_01',
    'm_sit_down_chair_01', 'm_sit_stand_up_chair_01', 'm_sit_table_breathe_01', 'm_sit_table_idle_look_around',
    'm_turn_left_90', 'm_turn_right_90', 'm_walk_neutral_01', 'm_work_table'].map((n) => ({
    path: 'assets/rocketbox/anim/' + n + '.max.fbx', kind: 'animation-fbx', author: 'Microsoft Rocketbox',
    sourceUrl: R.source, license: R.license, licenseUrl: R.licenseUrl,
    rawRedistribution: true, attribution: R.attribution, destination: 'published', bytes: null, sha256: null
  })),
  {
    path: 'assets/anim-pack/rocketbox-clips.v1.pack', kind: 'animation-pack', author: 'Microsoft Rocketbox / ONE ROOM compact clip-pack build',
    sourceUrl: R.source, license: R.license, licenseUrl: R.licenseUrl,
    rawRedistribution: true, attribution: R.attribution, destination: 'published', bytes: null, sha256: null
  },
  {
    path: 'assets/anim-pack/locomotion-clips.v1.pack', kind: 'animation-pack', author: 'Quaternius Universal Animation Library (CC0) / ONE ROOM Bip01 retarget + derived blends',
    sourceUrl: Q.source, license: Q.license, licenseUrl: Q.licenseUrl,
    rawRedistribution: true, attribution: Q.attribution, destination: 'published', bytes: null, sha256: null,
    mirror: 'https://github.com/J-Ponzo/gltf-universal-animation-library@e24c23cf2a1323488a3faa226ea7ea21f644b73e',
    clips: 26, captured: 7, derived: 6,
    note: 'Captured clips (Jog, Sprint, CrouchIdle, CrouchWalk, JumpStart, JumpAir, JumpLand) are Quaternius clips retargeted to the Rocketbox Bip01 rig; derived clips (WalkBack, StrafeLeft, StrafeRight, Accel, Decel, Stumble) are marked combined in the pack manifest and the Character Lab.'
  },
  {
    path: 'assets/hdr/venice_sunset_1k.hdr', kind: 'hdri', author: 'Poly Haven (originally via three.js examples)',
    sourceUrl: 'https://polyhaven.com/a/venice_sunset', license: P.license, licenseUrl: P.licenseUrl,
    rawRedistribution: true, attribution: 'Poly Haven (CC0), optional credit.', destination: 'published', bytes: null, sha256: null
  },
  {
    path: 'assets/models/avatar.glb', kind: 'fallback-avatar', author: 'Ready Player Me (via three.js examples)',
    sourceUrl: T.source, license: 'Ready Player Me sample terms', licenseUrl: 'https://readyplayer.me/terms',
    rawRedistribution: true, attribution: 'Ready Player Me sample avatar via three.js examples.', destination: 'published',
    bytes: null, sha256: null, review: 'confirm terms before commercial redistribution'
  },
  {
    path: 'assets/models/furniture/product-desk.glb', kind: 'scanned-furniture', author: 'Ulan Cabanilla (Poly Haven)',
    sourceUrl: 'https://polyhaven.com/a/metal_office_desk', license: P.license, licenseUrl: P.licenseUrl,
    rawRedistribution: true, attribution: 'Ulan Cabanilla / Poly Haven (CC0).', destination: 'published', bytes: null, sha256: null
  },
  {
    path: 'assets/models/furniture/product-chair.glb', kind: 'scanned-furniture', author: 'James Ray Cock (Poly Haven)',
    sourceUrl: 'https://polyhaven.com/a/dining_chair_02', license: P.license, licenseUrl: P.licenseUrl,
    rawRedistribution: true, attribution: 'James Ray Cock / Poly Haven (CC0).', destination: 'published', bytes: null, sha256: null
  },
  {
    path: 'assets/models/furniture/product-monitor-stand.glb', kind: 'scanned-furniture', author: 'Rico Cilliers (Poly Haven)',
    sourceUrl: 'https://polyhaven.com/a/katana_stand_01', license: P.license, licenseUrl: P.licenseUrl,
    rawRedistribution: true, attribution: 'Rico Cilliers / Poly Haven (CC0).', destination: 'published', bytes: null, sha256: null
  },
  {
    path: 'assets/models/rig_source.glb', kind: 'reference-rig', author: 'Mixamo / Adobe (via three.js examples)',
    sourceUrl: T.source, license: 'Adobe Mixamo terms', licenseUrl: 'https://www.mixamo.com/#/?page=1&query=soldier',
    rawRedistribution: false, attribution: 'Mixamo content subject to Adobe Mixamo terms; optional reference, not loaded at runtime.',
    destination: 'published', bytes: null, sha256: null, review: 'raw redistribution not granted; keep optional or replace'
  },
  ...Object.entries({
    herringbone_parquet: 'floor 3.4 m (product floor, via src/pbr.js runtime loader, not bundled)',
    american_walnut_veneer: 'walnut desk 1.0 m (runtime loader)',
    concrete_floor_01: 'concrete 2.0 m (runtime loader)'
  }).map(([id, dest]) => ({
    path: 'remote:polyhaven/' + id, kind: 'pbr-texture-set', author: P.name,
    sourceUrl: 'https://polyhaven.com/a/' + id, license: 'CC0', licenseUrl: 'https://polyhaven.com/license',
    rawRedistribution: true, attribution: 'Poly Haven (CC0), optional credit.', destination: dest,
    bytes: null, sha256: null, filesApi: 'https://api.polyhaven.com/files/' + id
  }))
];

const REQUIRED = ['path', 'author', 'license', 'licenseUrl', 'rawRedistribution', 'attribution', 'destination'];

/* A record is accepted only when every contract field is present and the
   licence is not empty / unknown / TBD. Returns the rejected records with the
   exact reasons, so a missing-licence record is provably kept out. */
export function validateAssetManifest(records = ASSET_MANIFEST) {
  const accepted = [];
  const rejected = [];
  (records || []).forEach((rec, i) => {
    const reasons = [];
    for (const k of REQUIRED) {
      if (rec[k] === undefined || rec[k] === null || rec[k] === '') reasons.push('missing ' + k);
    }
    const lic = String(rec.license || '').trim();
    if (!lic || /^(unknown|tbd|n\/a|none|-|\?)$/i.test(lic)) reasons.push('licence unknown or missing');
    if (rec.rawRedistribution === undefined) reasons.push('raw redistribution not stated');
    if (reasons.length) rejected.push({ index: i, path: rec.path || '(no path)', reasons });
    else accepted.push(rec);
  });
  const duplicates = [];
  const seen = new Map();
  accepted.forEach((r) => {
    if (seen.has(r.path)) duplicates.push(r.path);
    seen.set(r.path, true);
  });
  return { ok: rejected.length === 0 && duplicates.length === 0, total: records.length, accepted: accepted.length, rejected, duplicates };
}

/* Fill bytes + SHA-256 for every local asset (browser SubtleCrypto).
   Remote Poly Haven sets are excluded: they are not redistributed in the bundle. */
export async function hashLocalAssets(baseUrl = '', records = ASSET_MANIFEST) {
  const out = [];
  for (const rec of records) {
    if (!rec.path || rec.path.startsWith('remote:')) continue;
    try {
      const res = await fetch(new URL(rec.path, baseUrl || location.href).href, { cache: 'force-cache' });
      if (!res.ok) { out.push({ path: rec.path, error: 'HTTP ' + res.status }); continue; }
      const buf = await res.arrayBuffer();
      let sha256 = null;
      try {
        if (crypto && crypto.subtle) {
          const d = await crypto.subtle.digest('SHA-256', buf);
          sha256 = Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
        }
      } catch (e) { /* digest unavailable in this context */ }
      out.push({ path: rec.path, bytes: buf.byteLength, sha256 });
    } catch (e) {
      out.push({ path: rec.path, error: String(e && e.message ? e.message : e) });
    }
  }
  return out;
}

export function manifestSummary() {
  const v = validateAssetManifest(ASSET_MANIFEST);
  const byKind = {};
  for (const r of ASSET_MANIFEST) byKind[r.kind] = (byKind[r.kind] || 0) + 1;
  return { total: ASSET_MANIFEST.length, byKind, valid: v.ok, rejected: v.rejected };
}
