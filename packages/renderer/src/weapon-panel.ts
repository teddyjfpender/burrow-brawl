import { INFINITE_AMMO, WEAPONS, type WeaponId } from '@burrow-brawl/engine';
import { HUD_FONT, bevelPanel, outlinedText } from './hud.js';
import { drawWeaponIcon } from './weapon-icons.js';

export interface WeaponPanelView {
  readonly ammo: readonly number[];
  readonly selected: WeaponId;
  readonly hover: WeaponId | null;
}

export interface PanelCell {
  readonly id: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface PanelLayout {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cells: readonly PanelCell[];
}

const COLS = 2;
const CELL = 46;
const GAP = 4;
const PAD = 8;
const TITLE = 22;
const INFO = 54;

/** The weapon grid docks to the right edge, like the classic right-click panel. */
export function layoutWeaponPanel(viewW: number, viewH: number): PanelLayout {
  const rows = Math.ceil(WEAPONS.length / COLS);
  const w = PAD * 2 + COLS * CELL + (COLS - 1) * GAP;
  const h = PAD * 2 + TITLE + rows * CELL + (rows - 1) * GAP + INFO;
  const x = viewW - w - 12;
  const y = Math.max(12, (viewH - h) / 2 - 30);
  const cells = WEAPONS.map((wpn, i) => ({
    id: wpn.id,
    x: x + PAD + (i % COLS) * (CELL + GAP),
    y: y + PAD + TITLE + Math.floor(i / COLS) * (CELL + GAP),
    size: CELL,
  }));
  return { x, y, w, h, cells };
}

export function hitTestWeaponPanel(
  layout: PanelLayout,
  x: number,
  y: number,
): WeaponId | null | 'panel' {
  for (const c of layout.cells) {
    if (x >= c.x && x < c.x + c.size && y >= c.y && y < c.y + c.size) return c.id;
  }
  if (x >= layout.x && x < layout.x + layout.w && y >= layout.y && y < layout.y + layout.h)
    return 'panel';
  return null;
}

export function drawWeaponPanel(
  ctx: CanvasRenderingContext2D,
  layout: PanelLayout,
  view: WeaponPanelView,
): void {
  bevelPanel(ctx, layout.x, layout.y, layout.w, layout.h, 'rgba(38,42,64,0.94)');
  outlinedText(ctx, 'WEAPONS', layout.x + layout.w / 2, layout.y + PAD + 8, '#ffd24d', 13);
  for (const c of layout.cells) {
    const ammo = view.ammo[c.id] ?? 0;
    const empty = ammo === 0;
    const hover = view.hover === c.id;
    bevelPanel(ctx, c.x, c.y, c.size, c.size, hover && !empty ? '#4c5891' : '#2a2f4d');
    ctx.globalAlpha = empty ? 0.3 : 1;
    drawWeaponIcon(ctx, c.id, c.x + 5, c.y + 3, c.size - 10);
    ctx.globalAlpha = 1;
    if (!empty && ammo !== INFINITE_AMMO)
      outlinedText(ctx, String(ammo), c.x + c.size - 7, c.y + c.size - 8, '#fff', 11);
    if (view.selected === c.id) {
      ctx.strokeStyle = '#ffd24d';
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x + 1, c.y + 1, c.size - 2, c.size - 2);
    }
  }
  const shown = WEAPONS[view.hover ?? view.selected];
  if (shown) {
    const iy = layout.y + layout.h - INFO + 4;
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 12px ${HUD_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(shown.name, layout.x + PAD, iy);
    ctx.font = `10px ${HUD_FONT}`;
    ctx.fillStyle = '#c8cbe0';
    wrap(ctx, shown.description, layout.x + PAD, iy + 15, layout.w - PAD * 2, 12, 3);
  }
}

function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lh: number,
  maxLines: number,
): void {
  const words = text.split(' ');
  let line = '';
  let n = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y + n * lh);
      n += 1;
      if (n >= maxLines) return;
      line = word;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y + n * lh);
}
