/* Dialogue camera clearance helpers: pure geometry over the active layout's
   colliders plus the reduced-motion query (Phase 1 modularisation). */
export function createDialogueCameraHelpers(ctx) {
  function dialoguePointBlocked(x, z) {
    const layout = ctx.getActiveLayout();
    if (!layout || !layout.colliders) return false;
    for (const c of layout.colliders) {
      const dx = x - c.x, dz = z - c.z;
      const cos = Math.cos(-(c.ry || 0)), sin = Math.sin(-(c.ry || 0));
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      if (Math.abs(lx) < c.hw + 0.12 && Math.abs(lz) < c.hd + 0.12) return true;
    }
    return false;
  }

  function dialogueSegmentBlocked(ax, az, bx, bz) {
    for (let i = 1; i <= 8; i++) {
      const t = i / 9;
      if (dialoguePointBlocked(ax + (bx - ax) * t, az + (bz - az) * t)) return true;
    }
    return false;
  }

  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  return { dialoguePointBlocked, dialogueSegmentBlocked, prefersReducedMotion };
}
