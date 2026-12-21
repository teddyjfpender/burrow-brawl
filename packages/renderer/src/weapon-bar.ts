import { INFINITE_AMMO, WEAPONS, type WeaponId } from '@burrow-brawl/engine';
import { HUD_FONT, bevelPanel, outlinedText } from './hud.js';
import { drawWeaponIcon } from './weapon-icons.js';

export interface WeaponBarView {
  readonly ammo: readonly number[];
  readonly selected: WeaponId;
  readonly hover: WeaponId | null;
  /** 0..1 attention pulse at the start of a turn. */
  readonly pulse: number;
}

export interface BarSlot {
  readonly id: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

const SLOT = 54;
const GAP = 3;

/** Hotkey label per weapon slot (F1..F10). */
export function weaponHotkey(index: number): string {
  return `F${String(index + 1)}`;
}

/** Always-visible weapon strip docked bottom-left, above the turn timer. */
export function layoutWeaponBar(
  viewW: number,
  viewH: number,
): { slots: BarSlot[]; x: number; y: number; w: number; h: number } {
  const n = WEAPONS.length;
  const size = Math.max(30, Math.min(SLOT, Math.floor((viewW * 0.75 - 24) / n) - GAP));
  const w = n * (size + GAP) - GAP + 16;
  const h = size + 30;
  const x = 12;
  const y = viewH - 72 - h;
  const slots = WEAPONS.map((wpn, i) => ({
    id: wpn.id,
    x: x + 8 + i * (size + GAP),
    y: y + 22,
    size,
  }));
  return { slots, x, y, w, h };
}

export function hitTestWeaponBar(
  layout: { slots: readonly BarSlot[] },
  x: number,
  y: number,
): WeaponId | null {
  for (const s of layout.slots) {
    if (x >= s.x && x < s.x + s.size && y >= s.y && y < s.y + s.size) return s.id;
  }
  return null;
}

export function drawWeaponBar(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutWeaponBar>,
  view: WeaponBarView,
  time: number,
): void {
  bevelPanel(ctx, layout.x, layout.y, layout.w, layout.h, 'rgba(30,34,62,0.92)');
  const sel = WEAPONS[view.selected];
  ctx.font = `bold 12px ${HUD_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd24d';
  ctx.fillText(sel ? sel.name.toUpperCase() : '', layout.x + 9, layout.y + 11);
  ctx.fillStyle = '#c8cbe0';
  ctx.textAlign = 'right';
  ctx.font = `11px ${HUD_FONT}`;
  ctx.fillText('Q / E · F1–F10 · click to switch', layout.x + layout.w - 9, layout.y + 11);
  for (let i = 0; i < layout.slots.length; i += 1) {
    const s = layout.slots[i];
    if (!s) continue;
    const ammo = view.ammo[s.id] ?? 0;
    const empty = ammo === 0;
    const selected = view.selected === s.id;
    const lift = selected ? -3 : 0;
    bevelPanel(
      ctx,
      s.x,
      s.y + lift,
      s.size,
      s.size,
      selected ? '#5b6bd6' : view.hover === s.id && !empty ? '#454f8f' : '#232848',
    );
    ctx.globalAlpha = empty ? 0.25 : 1;
    drawWeaponIcon(ctx, s.id, s.x + 4, s.y + 3 + lift, s.size - 8);
    ctx.globalAlpha = 1;
    ctx.font = `bold 9px ${HUD_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = empty ? '#777' : '#9fa6d6';
    ctx.fillText(weaponHotkey(i), s.x + 3, s.y + 2 + lift);
    if (!empty && ammo !== INFINITE_AMMO)
      outlinedText(ctx, String(ammo), s.x + s.size - 7, s.y + s.size - 8 + lift, '#fff', 11);
    if (empty) {
      ctx.strokeStyle = 'rgba(255,80,80,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x + 6, s.y + 6);
      ctx.lineTo(s.x + s.size - 6, s.y + s.size - 6);
      ctx.stroke();
    }
    if (selected) {
      ctx.strokeStyle = '#ffd24d';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(s.x + 1, s.y + 1 + lift, s.size - 2, s.size - 2);
    }
  }
  if (view.pulse > 0) {
    const a = view.pulse * (0.5 + 0.5 * Math.sin(time * 10));
    ctx.strokeStyle = `rgba(255,210,77,${a.toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.strokeRect(layout.x - 3, layout.y - 3, layout.w + 6, layout.h + 6);
  }
}
