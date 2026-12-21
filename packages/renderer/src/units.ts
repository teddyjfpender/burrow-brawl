import { H, SUB, W, WATER_ROW } from '@burrow-brawl/engine';

/** World pixels per terrain cell. The whole renderer works in world pixels. */
export const CELL_PX = 4;
export const WORLD_W = W * CELL_PX;
export const WORLD_H = H * CELL_PX;
export const WATER_Y = WATER_ROW * CELL_PX;

/** Engine sub-cell fixed point → world pixels. */
export function subToPx(v: number): number {
  return (v / SUB) * CELL_PX;
}

export function cellToPx(c: number): number {
  return c * CELL_PX;
}
