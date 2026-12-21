import { WIND_MAX } from '@burrow-brawl/engine';
import type { Camera } from './camera.js';
import { cosmeticRng } from './noise.js';
import type { Theme } from './theme.js';
import { WATER_Y } from './units.js';

interface Flake {
  x: number;
  y: number;
  vy: number;
  spin: number;
  size: number;
  color: string;
}

interface Cloud {
  x: number;
  y: number;
  w: number;
  speed: number;
}

/**
 * Sky gradient, two parallax hill ranges, wind-blown clouds and ambient
 * debris (leaves, sand or snow) — all drawn in screen space.
 */
export class Background {
  private theme: Theme;
  private readonly far: number[] = [];
  private readonly near: number[] = [];
  private readonly flakes: Flake[] = [];
  private readonly clouds: Cloud[] = [];

  constructor(theme: Theme, seed: number) {
    this.theme = theme;
    const rand = cosmeticRng(seed);
    for (let i = 0; i < 64; i += 1) this.far.push(rand());
    for (let i = 0; i < 64; i += 1) this.near.push(rand());
    for (let i = 0; i < 7; i += 1) {
      this.clouds.push({
        x: rand() * 2000,
        y: 30 + rand() * 160,
        w: 80 + rand() * 140,
        speed: 0.4 + rand() * 0.8,
      });
    }
    for (let i = 0; i < 70; i += 1) {
      this.flakes.push({
        x: rand(),
        y: rand(),
        vy: 0.02 + rand() * 0.05,
        spin: rand() * Math.PI * 2,
        size: 1.5 + rand() * 2.5,
        color: theme.debrisColors[Math.floor(rand() * theme.debrisColors.length)] ?? '#fff',
      });
    }
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
  }

  update(dt: number, wind: number): void {
    const w = wind / WIND_MAX;
    for (const c of this.clouds) c.x += (w * 40 + 4) * c.speed * dt;
    for (const f of this.flakes) {
      f.x += (w * 0.12 + Math.sin(f.spin) * 0.01) * dt;
      f.y += f.vy * dt;
      f.spin += dt * 2;
      if (f.y > 1) f.y -= 1;
      f.x = ((f.x % 1) + 1) % 1;
    }
  }

  private ridge(
    ctx: CanvasRenderingContext2D,
    heights: readonly number[],
    baseY: number,
    amp: number,
    offset: number,
    width: number,
    color: string,
  ): void {
    const seg = width / 16;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, ctx.canvas.height);
    const start = Math.floor(offset / seg) - 1;
    for (let k = start; k * seg - offset < width + seg; k += 1) {
      const idx = ((k % heights.length) + heights.length) % heights.length;
      const h = heights[idx] ?? 0;
      const x = k * seg - offset;
      ctx.lineTo(x, baseY - h * amp);
    }
    ctx.lineTo(width, ctx.canvas.height);
    ctx.closePath();
    ctx.fill();
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, wind: number): void {
    const w = cam.viewW;
    const h = cam.viewH;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, this.theme.skyTop);
    g.addColorStop(1, this.theme.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Clouds drift with the wind.
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (const c of this.clouds) {
      const span = w + 400;
      const x = ((((c.x - cam.x * 0.1) % span) + span) % span) - 200;
      const y = c.y - (cam.y - 256) * 0.05;
      ctx.beginPath();
      ctx.ellipse(x, y, c.w / 2, c.w / 7, 0, 0, Math.PI * 2);
      ctx.ellipse(x - c.w / 4, y + 4, c.w / 3.5, c.w / 9, 0, 0, Math.PI * 2);
      ctx.ellipse(x + c.w / 4, y + 3, c.w / 3, c.w / 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const horizon = cam.toScreen({ x: 0, y: WATER_Y }).y;
    this.ridge(ctx, this.far, horizon - 60, 90, cam.x * 0.15, w, this.theme.farHills);
    this.ridge(ctx, this.near, horizon - 10, 70, cam.x * 0.35 + 300, w, this.theme.nearHills);

    // Ambient debris across the whole screen.
    const lean = Math.max(-1, Math.min(1, wind / WIND_MAX));
    for (const f of this.flakes) {
      const x = f.x * w;
      const y = f.y * h;
      ctx.fillStyle = f.color;
      if (this.theme.debris === 'leaves') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(f.spin + lean);
        ctx.fillRect(-f.size, -f.size / 3, f.size * 2, (f.size * 2) / 3);
        ctx.restore();
      } else {
        ctx.fillRect(x, y, f.size * 0.7, f.size * 0.7);
      }
    }
  }
}

/** Animated water drawn over the bottom of the world (screen space). */
export function drawWater(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  theme: Theme,
  time: number,
): void {
  const top = cam.toScreen({ x: 0, y: WATER_Y }).y;
  const h = cam.viewH;
  if (top > h + 20) return;
  const w = cam.viewW;
  const layers = 4;
  for (let l = 0; l < layers; l += 1) {
    const y0 = top + l * 7 * cam.zoom * 0.5;
    const amp = (3 + l) * cam.zoom * 0.5;
    const freq = 0.025 / cam.zoom;
    const phase = time * (1.2 + l * 0.35) + l * 1.7;
    const g = ctx.createLinearGradient(0, y0, 0, h);
    g.addColorStop(0, l === 0 ? theme.water : theme.waterDeep);
    g.addColorStop(1, theme.waterDeep);
    ctx.globalAlpha = l === 0 ? 0.75 : 0.85;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, h);
    const worldX0 = cam.toWorld({ x: 0, y: 0 }).x;
    for (let x = 0; x <= w + 8; x += 8) {
      const wx = worldX0 + x / cam.zoom;
      ctx.lineTo(x, y0 + Math.sin(wx * freq * cam.zoom + phase) * amp);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    if (l === 0) {
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = theme.foam;
      ctx.lineWidth = Math.max(1, cam.zoom * 0.75);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}
