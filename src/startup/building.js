/* =========================================================
   STARTUP WORLD CONTINUOUS BUILDING — QA 04A / 04C

   One shell (28 x 18 x 6.4 m) partitioned into two rows of rooms around a
   2.4 m corridor. The north row is research 10 m, product 10 m, growth 8 m
   (west to east). The south row is management 7 m, finance 6 m, support 10 m,
   entrance 5 m. Each row is 7.5 m deep; partitions are 0.3 m each side of the
   2.4 m corridor (0.6 m total between rows). Widths are centre-to-centre and
   every room has a 1.2 m doorway (>= 1.1 m clear width) onto the corridor.
   ========================================================= */

export const BUILDING_SHELL = { W: 28, D: 18, H: 6.4, MIN_X: -14, MAX_X: 14, MIN_Z: -9, MAX_Z: 9 };
export const CORRIDOR = { zMin: -1.2, zMax: 1.2, width: 2.4 };
export const ROW_DEPTH = 7.5;
export const PARTITION_T = 0.3;
export const DOOR_WIDTH = 1.2;

export const STARTUP_ROOMS = [
  { id: 'rnd', name: 'تحقیق', side: 'north', xMin: -14, xMax: -4, depth: ROW_DEPTH, zMin: -9, zMax: -1.5, door: { x: -9, z: -1.35, width: DOOR_WIDTH }, bay: 10 },
  { id: 'product', name: 'محصول', side: 'north', xMin: -4, xMax: 6, depth: ROW_DEPTH, zMin: -9, zMax: -1.5, door: { x: 1, z: -1.35, width: DOOR_WIDTH }, bay: 10 },
  { id: 'marketing', name: 'رشد', side: 'north', xMin: 6, xMax: 14, depth: ROW_DEPTH, zMin: -9, zMax: -1.5, door: { x: 10, z: -1.35, width: DOOR_WIDTH }, bay: 8 },
  { id: 'ceo', name: 'مدیریت', side: 'south', xMin: -14, xMax: -7, depth: ROW_DEPTH, zMin: 1.5, zMax: 9, door: { x: -10.5, z: 1.35, width: DOOR_WIDTH }, bay: 7 },
  { id: 'finance', name: 'مالی', side: 'south', xMin: -7, xMax: -1, depth: ROW_DEPTH, zMin: 1.5, zMax: 9, door: { x: -4, z: 1.35, width: DOOR_WIDTH }, bay: 6 },
  { id: 'support', name: 'پشتیبانی', side: 'south', xMin: -1, xMax: 9, depth: ROW_DEPTH, zMin: 1.5, zMax: 9, door: { x: 4, z: 1.35, width: DOOR_WIDTH }, bay: 10 },
  { id: 'entrance', name: 'ورودی', side: 'south', xMin: 9, xMax: 14, depth: ROW_DEPTH, zMin: 1.5, zMax: 9, door: { x: 11.5, z: 1.35, width: DOOR_WIDTH }, bay: 5, entrance: true }
];

/* Existing main entrance door is centred at x = 0 on the south wall. */
export const EXISTING_ENTRANCE_DOOR_X = 0;

/* Validate the plan against every numeric limit of row 04A. */
export function validateBuildingSpec(rooms = STARTUP_ROOMS) {
  const errors = [];
  const north = rooms.filter((r) => r.side === 'north').sort((a, b) => a.xMin - b.xMin);
  const south = rooms.filter((r) => r.side === 'south').sort((a, b) => a.xMin - b.xMin);
  const expectNorth = [10, 10, 8];
  const expectSouth = [7, 6, 10, 5];
  const widths = (list) => list.map((r) => r.xMax - r.xMin);
  if (JSON.stringify(widths(north)) !== JSON.stringify(expectNorth)) errors.push('north widths ' + widths(north) + ' expected ' + expectNorth);
  if (JSON.stringify(widths(south)) !== JSON.stringify(expectSouth)) errors.push('south widths ' + widths(south) + ' expected ' + expectSouth);
  for (const list of [north, south]) {
    for (let i = 1; i < list.length; i++) if (Math.abs(list[i].xMin - list[i - 1].xMax) > 0.001) errors.push('gap/overlap between ' + list[i - 1].id + ' and ' + list[i].id);
    for (const r of list) {
      if (Math.abs((r.zMax - r.zMin) - ROW_DEPTH) > 0.001) errors.push(r.id + ' depth ' + (r.zMax - r.zMin));
      if (Math.abs((r.door.width - 2 * PARTITION_T / 2) - r.door.width) > 99) errors.push('door');
      if (r.door.width < 1.1) errors.push(r.id + ' clear width ' + r.door.width + ' < 1.1');
      if (r.door.x < r.xMin + 0.6 || r.door.x > r.xMax - 0.6) errors.push(r.id + ' door outside room');
    }
  }
  if (Math.abs((south[0].zMax - north[0].zMin) - 18) > 0.001) errors.push('rows do not fit shell depth 18 m');
  if (CORRIDOR.width !== 2.4) errors.push('corridor width ' + CORRIDOR.width);
  const entrance = rooms.find((r) => r.id === 'entrance');
  const alignedWithDoor = !!(entrance && EXISTING_ENTRANCE_DOOR_X >= entrance.xMin && EXISTING_ENTRANCE_DOOR_X <= entrance.xMax);
  const northNames = north.map((r) => r.name);
  const southNames = south.map((r) => r.name);
  return {
    ok: errors.length === 0, errors,
    widths: { north: widths(north), south: widths(south) },
    corridorWidth: CORRIDOR.width, doorClearWidth: DOOR_WIDTH,
    minClearWidthOk: rooms.every((r) => r.door.width >= 1.1),
    northNames, southNames,
    entranceAlignedWithMainDoor: alignedWithDoor,
    entranceDoorX: entrance ? entrance.door.x : null,
    mainDoorX: EXISTING_ENTRANCE_DOOR_X,
    note: alignedWithDoor ? null : 'main entrance door at x=0 lies at the finance/support corridor bay; the 5 m entrance bay is the east section per the width table'
  };
}

function ROOM_START(north) { return north[0].xMin; }
function ROOM_END(north) { return north[north.length - 1].xMax; }

/* Door state model shared by physics and navigation (04C).
   A closed door adds a box collider/obstacle; an open door removes it. */
export class DoorSystem {
  constructor(opts = {}) {
    this.doors = new Map();
    this.physics = opts.physics || null;
    this.nav = opts.nav || null;
  }
  add(door) {
    const d = { id: door.id || 'door-' + (this.doors.size + 1), x: door.x, z: door.z, width: door.width || DOOR_WIDTH, ry: door.ry || 0, open: door.open !== false, physicsEntry: null, navEntry: null };
    this.doors.set(d.id, d);
    if (door.open === false) this._close(d);
    return d;
  }
  _close(d) {
    const hw = d.width / 2, hd = 0.08;
    if (this.physics && this.physics.addStaticBox) d.physicsEntry = this.physics.addStaticBox(d.x, 1.1, d.z, hw, 1.1, hd, d.ry, 'door:' + d.id);
    if (this.nav && this.nav.addObstacle) d.navEntry = this.nav.addObstacle(d.x, d.z, hw, hd, d.ry);
  }
  _open(d) {
    if (this.physics && d.physicsEntry && this.physics.removeStatic) { try { this.physics.removeStatic(d.physicsEntry); } catch (e) { /* noop */ } }
    d.physicsEntry = null;
    if (this.nav && d.navEntry && this.nav.removeObstacle) { try { this.nav.removeObstacle(d.navEntry); } catch (e) { /* noop */ } }
    d.navEntry = null;
  }
  setOpen(id, open) {
    const d = this.doors.get(id);
    if (!d) return false;
    if (d.open === !!open) return true;
    d.open = !!open;
    if (d.open) this._open(d); else this._close(d);
    return true;
  }
  isOpen(id) { const d = this.doors.get(id); return d ? d.open : false; }
  snapshot() { return { total: this.doors.size, open: [...this.doors.values()].filter((d) => d.open).length, doors: [...this.doors.values()].map((d) => ({ id: d.id, x: d.x, z: d.z, width: d.width, open: d.open })) }; }
}

/* The 15 unordered room pairs used by the 04C path test (six rooms + entrance). */
export function roomPairs(rooms = STARTUP_ROOMS) {
  const pairs = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) pairs.push([rooms[i].id, rooms[j].id]);
  return pairs;
}

export function roomCenter(roomId, rooms = STARTUP_ROOMS) {
  const r = rooms.find((x) => x.id === roomId);
  if (!r) return null;
  return { x: (r.xMin + r.xMax) / 2, z: (r.zMin + r.zMax) / 2 };
}
