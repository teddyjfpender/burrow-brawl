import { H, W, type Terrain } from '@burrow-brawl/engine';
import { mix, packAbgr, shade, type Rgb } from './color.js';
import { hash2, valueNoise } from './noise.js';
import { createSurface, type Surface, type Surface2D } from './surface.js';
import type { Theme } from './theme.js';
import { CELL_PX, WORLD_H, WORLD_W } from './units.js';

const TOP_DEPTH = 3;

/**
 * Rasterises the destructible terrain bitmap into a textured image: layered
 * soil, embedded stones, a coloured top crust (grass/snow/sand) and a dark
 * rim along every exposed edge. Rebuilt only when the terrain changes.
 */
export class TerrainLayer {
  readonly canvas: Surface;
  private readonly ctx: Surface2D;
  private readonly image: ImageData;
  private readonly pixels: Uint32Array;
  private texture = new Uint32Array(0);
  private topLight: Rgb;
  private topDark: Rgb;
  private edge: number;
  private version = -1;
  private terrainRef: Terrain | null = null;

  constructor(theme: Theme, seed: number) {
    const { canvas, ctx } = createSurface(WORLD_W, WORLD_H);
    this.canvas = canvas;
    this.ctx = ctx;
    this.image = ctx.createImageData(WORLD_W, WORLD_H);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.topLight = theme.topLight;
    this.topDark = theme.topDark;
    this.edge = packAbgr(theme.edge);
    this.setTheme(theme, seed);
  }

  /** Precomputes the soil texture (cosmetic only). */
  setTheme(theme: Theme, seed: number): void {
    this.topLight = theme.topLight;
    this.topDark = theme.topDark;
    this.edge = packAbgr(theme.edge);
    const tex = new Uint32Array(WORLD_W * WORLD_H);
    for (let y = 0; y < WORLD_H; y += 1) {
      const depth = y / WORLD_H;
      for (let x = 0; x < WORLD_W; x += 1) {
        const n1 = valueNoise(x, y, 48, seed);
        const n2 = valueNoise(x, y, 12, seed + 7);
        const n3 = hash2(x >> 1, y >> 1, seed + 13);
        // Horizontal strata wobble.
        const strata = Math.sin((y + n1 * 30) / 9) * 0.5 + 0.5;
        let t = 0.35 * n1 + 0.25 * n2 + 0.2 * strata + 0.2 * depth;
        t = Math.min(1, Math.max(0, t + (n3 - 0.5) * 0.12));
        let c = mix(theme.soilLight, theme.soilDark, t);
        const stone = valueNoise(x, y, 7, seed + 29);
        if (stone > 0.82) {
          const k = Math.min(1, (stone - 0.82) / 0.06);
          c = mix(c, shade(theme.stone, 0.85 + n3 * 0.3), k * 0.85);
        }
        tex[y * WORLD_W + x] = packAbgr(c);
      }
    }
    this.texture = tex;
    this.version = -1;
  }

  /** Re-rasterises if the terrain changed since the last call. */
  update(terrain: Terrain): void {
    if (terrain === this.terrainRef && terrain.version === this.version) return;
    this.terrainRef = terrain;
    this.version = terrain.version;
    const px = this.pixels;
    const tex = this.texture;
    px.fill(0);
    for (let cy = 0; cy < H; cy += 1) {
      for (let cx = 0; cx < W; cx += 1) {
        if (!terrain.solid(cx, cy)) continue;
        // Depth below the nearest open cell above (for the top crust).
        let depth = 0;
        while (depth < TOP_DEPTH && cy - depth - 1 >= 0 && terrain.solid(cx, cy - depth - 1))
          depth += 1;
        const openAbove = cy - depth - 1 >= 0 && depth < TOP_DEPTH;
        const airL = !terrain.solid(cx - 1, cy) && cx > 0;
        const airR = !terrain.solid(cx + 1, cy) && cx < W - 1;
        const airU = cy > 0 && !terrain.solid(cx, cy - 1);
        const airD = cy < H - 1 && !terrain.solid(cx, cy + 1);
        for (let sy = 0; sy < CELL_PX; sy += 1) {
          const y = cy * CELL_PX + sy;
          for (let sx = 0; sx < CELL_PX; sx += 1) {
            const x = cx * CELL_PX + sx;
            const i = y * WORLD_W + x;
            const rim =
              (airL && sx === 0) ||
              (airR && sx === CELL_PX - 1) ||
              (airU && sy === 0) ||
              (airD && sy === CELL_PX - 1);
            if (rim) {
              px[i] = this.edge;
              continue;
            }
            if (openAbove) {
              const d = depth * CELL_PX + sy;
              // Ragged lower boundary of the crust.
              const fringe = TOP_DEPTH * CELL_PX - 3 - Math.floor(hash2(x, 7, 3) * 5);
              if (d < fringe) {
                const k = d / fringe;
                const c = mix(this.topLight, this.topDark, Math.min(1, k + hash2(x, y, 11) * 0.25));
                px[i] = packAbgr(c);
                continue;
              }
            }
            px[i] = tex[i] ?? 0;
          }
        }
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
  }
}
