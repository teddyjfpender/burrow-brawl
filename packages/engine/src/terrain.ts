import { H, MOLE_HEIGHT, TERRAIN_WORDS, W } from './constants.js';
import { divTrunc, isqrt } from './math.js';
import type { Rng } from './rng.js';

/** Inclusive rectangle in cell coordinates. */
export interface CellRect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * Destructible terrain bitmap (ENGINE_SPEC §3). Cells outside the map are
 * never solid. The bitmap only ever loses cells.
 */
export class Terrain {
  readonly cells: Uint8Array;
  /** Incremented whenever cells change; lets renderers cache. */
  version = 0;

  constructor(cells?: Uint8Array) {
    if (cells && cells.length !== W * H) {
      throw new RangeError(`terrain must have ${W * H} cells`);
    }
    this.cells = cells ? new Uint8Array(cells) : new Uint8Array(W * H);
  }

  solid(x: number, y: number): boolean {
    if (x < 0 || x >= W || y < 0 || y >= H) return false;
    return this.cells[y * W + x] === 1;
  }

  set(x: number, y: number, value: boolean): void {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    this.cells[y * W + x] = value ? 1 : 0;
    this.version += 1;
  }

  /** True when any body row `[fr-4, fr-1]` of column `c` is solid. */
  bodyBlocked(c: number, footRow: number): boolean {
    for (let r = footRow - MOLE_HEIGHT; r < footRow; r += 1) {
      if (this.solid(c, r)) return true;
    }
    return false;
  }

  bodyFree(c: number, groundRow: number): boolean {
    return !this.bodyBlocked(c, groundRow);
  }

  clearSpan(row: number, x0: number, x1: number): void {
    if (row < 0 || row >= H) return;
    const a = Math.max(0, x0);
    const b = Math.min(W - 1, x1);
    if (a > b) return;
    this.cells.fill(0, row * W + a, row * W + b + 1);
    this.version += 1;
  }

  carveCircle(cx: number, cy: number, r: number): void {
    for (let dy = -r; dy <= r; dy += 1) {
      const half = isqrt(r * r - dy * dy);
      this.clearSpan(cy + dy, cx - half, cx + half);
    }
  }

  carveRect(rect: CellRect): void {
    for (let y = rect.y0; y <= rect.y1; y += 1) this.clearSpan(y, rect.x0, rect.x1);
  }

  clone(): Terrain {
    return new Terrain(this.cells);
  }

  /** Encode as the 256 on-chain u128 words (word `2y + (x >= 128)`, bit `x mod 128`). */
  toWords(): bigint[] {
    const words: bigint[] = new Array<bigint>(TERRAIN_WORDS).fill(0n);
    for (let y = 0; y < H; y += 1) {
      for (let half = 0; half < 2; half += 1) {
        let word = 0n;
        for (let bit = 127; bit >= 0; bit -= 1) {
          word <<= 1n;
          if (this.cells[y * W + half * 128 + bit] === 1) word |= 1n;
        }
        words[y * 2 + half] = word;
      }
    }
    return words;
  }

  static fromWords(words: readonly bigint[]): Terrain {
    if (words.length !== TERRAIN_WORDS) {
      throw new RangeError(`expected ${TERRAIN_WORDS} terrain words, got ${words.length}`);
    }
    const t = new Terrain();
    for (let y = 0; y < H; y += 1) {
      for (let half = 0; half < 2; half += 1) {
        let word = words[y * 2 + half] ?? 0n;
        for (let bit = 0; bit < 128; bit += 1) {
          t.cells[y * W + half * 128 + bit] = Number(word & 1n);
          word >>= 1n;
        }
      }
    }
    return t;
  }

  /** Number of solid cells; handy for tests and conformance vectors. */
  count(): number {
    let n = 0;
    for (const c of this.cells) n += c;
    return n;
  }
}

/** Surface height (first solid row) per column after generation step 2. */
export interface GeneratedTerrain {
  readonly terrain: Terrain;
  readonly heights: readonly number[];
}

/** Procedural island generation (ENGINE_SPEC §3.1). Consumes `rng`. */
export function generateTerrain(rng: Rng): GeneratedTerrain {
  const ctrl: number[] = [];
  for (let i = 0; i <= 8; i += 1) ctrl.push(40 + rng.range(50));

  const heights: number[] = [];
  for (let x = 0; x < W; x += 1) {
    const seg = x >> 5;
    const a = ctrl[seg] ?? 0;
    const b = ctrl[seg + 1] ?? 0;
    const t = x & 31;
    const s = t * t * (96 - 2 * t);
    let h = a + divTrunc((b - a) * s, 32768) + rng.range(2);
    if (x < 20) h += (20 - x) * 4;
    if (x >= 236) h += (x - 235) * 4;
    heights.push(Math.min(h, H));
  }

  const terrain = new Terrain();
  for (let x = 0; x < W; x += 1) {
    const h = heights[x] ?? H;
    for (let y = h; y < H; y += 1) terrain.cells[y * W + x] = 1;
  }

  const caves = 2 + rng.range(3);
  for (let k = 0; k < caves; k += 1) {
    const cx = 30 + rng.range(196);
    const cy = Math.min((heights[cx] ?? 0) + 8 + rng.range(20), 112);
    const r = 5 + rng.range(6);
    terrain.carveCircle(cx, cy, r);
  }
  terrain.version = 0;
  return { terrain, heights };
}
