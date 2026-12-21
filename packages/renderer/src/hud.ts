import { WIND_MAX } from '@burrow-brawl/engine';

export const HUD_FONT = '"Trebuchet MS", "Verdana", "Segoe UI", sans-serif';

export interface TeamHud {
  readonly name: string;
  readonly color: string;
  readonly hp: number;
  readonly maxHp: number;
}

/** Outlined text, the staple of the classic artillery-game HUD. */
export function outlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  size: number,
  align: CanvasTextAlign = 'center',
): void {
  ctx.font = `bold ${size}px ${HUD_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size / 4);
  ctx.strokeStyle = '#000';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** Black, rounded label box with a coloured border (name/HP tags). */
export function tagBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  color: string,
  size: number,
): void {
  ctx.font = `bold ${size}px ${HUD_FONT}`;
  const w = ctx.measureText(text).width + size * 0.7;
  const h = size + 4;
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Bevelled panel: light top-left edge, dark bottom-right edge. */
export function bevelPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x, y, w, 2);
  ctx.fillRect(x, y, 2, h);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, y + h - 2, w, 2);
  ctx.fillRect(x + w - 2, y, 2, h);
}

/** Bottom-left turn timer. */
export function drawTimer(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  seconds: number,
  color: string,
): void {
  const w = 58;
  const h = 46;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
  const urgent = seconds <= 5;
  outlinedText(
    ctx,
    String(Math.max(0, Math.ceil(seconds))),
    x + w / 2,
    y + h / 2 + 1,
    urgent ? '#ff5050' : '#ffffff',
    28,
  );
}

/** Bottom-centre team health bars, tallest team first. */
export function drawTeamBars(
  ctx: CanvasRenderingContext2D,
  cx: number,
  bottom: number,
  teams: readonly TeamHud[],
): void {
  const barMax = 180;
  const rowH = 16;
  const sorted = [...teams].sort((a, b) => b.hp - a.hp);
  const totalMax = Math.max(1, ...teams.map((t) => t.maxHp));
  sorted.forEach((t, i) => {
    const y = bottom - (sorted.length - i) * (rowH + 4);
    ctx.font = `bold 12px ${HUD_FONT}`;
    const nameW = Math.max(70, ctx.measureText(t.name).width + 12);
    const x0 = cx - (nameW + barMax + 6) / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    roundRect(ctx, x0, y, nameW, rowH, 3);
    ctx.fill();
    ctx.fillStyle = t.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.name, x0 + nameW / 2, y + rowH / 2 + 0.5);
    const bw = Math.max(0, (t.hp / totalMax) * barMax);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x0 + nameW + 6, y, barMax + 4, rowH);
    const g = ctx.createLinearGradient(0, y, 0, y + rowH);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, t.color);
    g.addColorStop(1, t.color);
    ctx.fillStyle = g;
    ctx.fillRect(x0 + nameW + 8, y + 2, bw, rowH - 4);
  });
}

/** Bottom-right wind meter with animated chevrons. */
export function drawWind(
  ctx: CanvasRenderingContext2D,
  right: number,
  bottom: number,
  wind: number,
  time: number,
): void {
  const half = 80;
  const h = 14;
  const x = right - half * 2 - 8;
  const y = bottom - h;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  roundRect(ctx, x - 4, y - 4, half * 2 + 8, h + 8, 4);
  ctx.fill();
  const mid = x + half;
  const frac = Math.max(-1, Math.min(1, wind / WIND_MAX));
  const len = Math.abs(frac) * half;
  ctx.save();
  ctx.beginPath();
  if (frac >= 0) ctx.rect(mid, y, len, h);
  else ctx.rect(mid - len, y, len, h);
  ctx.clip();
  ctx.fillStyle = frac >= 0 ? '#d93030' : '#2f6fe0';
  ctx.fillRect(x, y, half * 2, h);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  const dir = frac >= 0 ? 1 : -1;
  const shift = ((time * 40) % 12) * dir;
  for (let k = -2; k < (half * 2) / 12 + 2; k += 1) {
    const cx = x + k * 12 + shift;
    ctx.beginPath();
    ctx.moveTo(cx - 3 * dir, y + 2);
    ctx.lineTo(cx + 2 * dir, y + h / 2);
    ctx.lineTo(cx - 3 * dir, y + h - 2);
    ctx.lineTo(cx - 6 * dir, y + h - 2);
    ctx.lineTo(cx - 1 * dir, y + h / 2);
    ctx.lineTo(cx - 6 * dir, y + 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.fillRect(mid - 1, y - 2, 2, h + 4);
}
