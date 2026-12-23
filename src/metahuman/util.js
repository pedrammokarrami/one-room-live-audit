/* Shared helpers for the MetaHuman NPC vertical slice. */

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => { const u = clamp(t); return u * u * (3 - 2 * u); };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const easeInOut = (t) => { const u = clamp(t); return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; };

export function detectLang(text) {
  return /[\u0600-\u06FF]/.test(String(text || '')) ? 'fa-IR' : 'en-US';
}

export function isPersian(text) { return detectLang(text) === 'fa-IR'; }

/* Shortest-arc yaw interpolation (radians). */
export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = clamp(Math.ceil((p / 100) * sorted.length) - 1, 0, sorted.length - 1);
  return sorted[Math.floor(i)];
}

export function bytesToMB(n) {
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}
