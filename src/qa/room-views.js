/* 01B: fixed QA camera presets for the six Startup World rooms. Coordinates are
   derived from the building table so every device captures the same framing:
   entry (corridor doorway), desk at 1 m, window at 45 degrees and a face view.
   ?still=1&x=..&y=..&z=..&lx=..&ly=..&lz=..&fov=.. reproduces any of them. */
export const QA_ROOM_VIEWS = {
  ceo: { center: { x: -10.5, z: 5.25 }, desk: { x: -10.5, z: 3.25 }, look: { x: -10.5, y: 1.2, z: 5.25 } },
  rnd: { center: { x: -9, z: -5.25 }, desk: { x: -9, z: -3.25 }, look: { x: -9, y: 1.2, z: -5.25 } },
  product: { center: { x: 1, z: -5.25 }, desk: { x: 1, z: -3.25 }, look: { x: 1, y: 1.2, z: -5.25 } },
  marketing: { center: { x: 10, z: -5.25 }, desk: { x: 10, z: -3.25 }, look: { x: 10, y: 1.2, z: -5.25 } },
  finance: { center: { x: -4, z: 5.25 }, desk: { x: -4, z: 3.25 }, look: { x: -4, y: 1.2, z: 5.25 } },
  support: { center: { x: 4, z: 5.25 }, desk: { x: 4, z: 3.25 }, look: { x: 4, y: 1.2, z: 5.25 } }
};

export function qaFrames() {
  const out = [];
  for (const [room, v] of Object.entries(QA_ROOM_VIEWS)) {
    const north = v.center.z < 0;
    const corridorZ = north ? -1.4 : 1.4;
    const windowAngle = north ? 0.785 : -0.785;
    out.push({ room, kind: 'entry', x: v.center.x, y: 1.62, z: north ? 1.0 : -1.0, lx: v.center.x, ly: 1.3, lz: v.center.z, fov: 60 });
    out.push({ room, kind: 'desk-1m', x: v.desk.x, y: 1.62, z: corridorZ, lx: v.center.x, ly: 1.15, lz: v.center.z, fov: 55 });
    out.push({ room, kind: 'window-45', x: v.center.x + Math.sin(windowAngle) * 3.2, y: 1.62, z: v.center.z + Math.cos(windowAngle) * 3.2, lx: v.center.x + Math.sin(windowAngle) * 6, ly: 2.1, lz: v.center.z + Math.cos(windowAngle) * 6, fov: 55 });
    out.push({ room, kind: 'face', x: v.desk.x + 0.18, y: 1.62, z: corridorZ, lx: v.desk.x, ly: 1.55, lz: v.center.z, fov: 40 });
  }
  return out;
}
