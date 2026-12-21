import { SUB } from './constants.js';

/** `round(sin(d°) · 16384)` for `d ∈ [0, 90]`. Normative (ENGINE_SPEC §1). */
export const SIN_TABLE: readonly number[] = Object.freeze([
  0, 286, 572, 857, 1143, 1428, 1713, 1997, 2280, 2563, 2845, 3126, 3406, 3686, 3964, 4240, 4516,
  4790, 5063, 5334, 5604, 5872, 6138, 6402, 6664, 6924, 7182, 7438, 7692, 7943, 8192, 8438, 8682,
  8923, 9162, 9397, 9630, 9860, 10087, 10311, 10531, 10749, 10963, 11174, 11381, 11585, 11786,
  11982, 12176, 12365, 12551, 12733, 12911, 13085, 13255, 13421, 13583, 13741, 13894, 14044, 14189,
  14330, 14466, 14598, 14726, 14849, 14968, 15082, 15191, 15296, 15396, 15491, 15582, 15668, 15749,
  15826, 15897, 15964, 16026, 16083, 16135, 16182, 16225, 16262, 16294, 16322, 16344, 16362, 16374,
  16382, 16384,
]);

/** `sign(a) · floor(|a| / b)` for `b > 0`. */
export function divTrunc(a: number, b: number): number {
  const q = Math.floor(Math.abs(a) / b);
  return a < 0 && q !== 0 ? -q : q;
}

/** `floor(v / SUB)`, flooring towards negative infinity. */
export function cellOf(v: number): number {
  return Math.floor(v / SUB);
}

/** Exact integer square root: `floor(sqrt(n))` for `n >= 0`. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r -= 1;
  while ((r + 1) * (r + 1) <= n) r += 1;
  return r;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function sinDeg(d: number): number {
  return SIN_TABLE[d] ?? 0;
}

export function cosDeg(d: number): number {
  return SIN_TABLE[90 - d] ?? 0;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/**
 * Unit aim direction scaled to one cell (`SUB`). `aim` ∈ [-90, 90], positive is up.
 * Screen coordinates: +y is down.
 */
export function aimDirection(facing: 1 | -1, aim: number): Vec2 {
  const a = Math.abs(aim);
  const s = aim < 0 ? -1 : aim > 0 ? 1 : 0;
  return { x: facing * cosDeg(a), y: -s * sinDeg(a) };
}

/** Launch velocity for `power ∈ [0, 100]` (ENGINE_SPEC §7). */
export function launchVelocity(facing: 1 | -1, aim: number, power: number): Vec2 {
  const a = Math.abs(aim);
  const s = aim < 0 ? -1 : aim > 0 ? 1 : 0;
  return {
    x: facing * Math.floor((cosDeg(a) * power) / 100),
    y: -s * Math.floor((sinDeg(a) * power) / 100),
  };
}
