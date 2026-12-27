/* Phase 1 modularisation: boot-time constants and pure helpers extracted from
   main.js. Nothing here touches the scene, the renderer or the DOM. */
import * as THREE from 'three';
import { readStoredOverride } from '../quality.js';

export const QUERY = (() => { try { return new URLSearchParams(window.location.search); } catch (e) { return null; } })();
export const QUALITY_OVERRIDE = (QUERY && QUERY.get('quality')) || readStoredOverride();
export const STILL_MODE = !!(QUERY && (QUERY.get('still') === '1' || QUERY.get('capture') === '1'));
export const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
export const clamp = THREE.MathUtils.clamp;
export const easeInOutCubic = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInCubic = (t) => t * t * t;
export const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
