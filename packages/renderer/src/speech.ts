import type { Camera, Point } from './camera.js';
import { HUD_FONT } from './hud.js';

interface Bubble {
  readonly mole: number;
  readonly text: string;
  readonly color: string;
  life: number;
  readonly max: number;
}

/**
 * Comic-strip speech bubbles that follow a mole around. One bubble per mole;
 * a new line replaces the old one.
 */
export class SpeechBubbles {
  private items: Bubble[] = [];

  say(mole: number, text: string, color = '#000000', seconds = 2.6): void {
    this.items = this.items.filter((b) => b.mole !== mole);
    this.items.push({ mole, text, color, life: seconds, max: seconds });
  }

  clear(): void {
    this.items = [];
  }

  update(dt: number): void {
    for (const b of this.items) b.life -= dt;
    this.items = this.items.filter((b) => b.life > 0);
  }

  /** Screen-space pass; `head` returns a mole's head position in world pixels. */
  draw(ctx: CanvasRenderingContext2D, camera: Camera, head: (mole: number) => Point | null): void {
    for (const b of this.items) {
      const p = head(b.mole);
      if (!p) continue;
      const s = camera.toScreen(p);
      const age = b.max - b.life;
      const pop = Math.min(1, age * 8);
      const fade = Math.min(1, b.life * 3);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.font = `bold 14px ${HUD_FONT}`;
      const lines = wrapText(ctx, b.text, 190);
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 22;
      const h = lines.length * 17 + 14;
      const x = Math.max(8, Math.min(camera.viewW - w - 8, s.x - w / 2 + 18));
      const y = s.y - 58 - h - 6 * camera.zoom;
      ctx.translate(s.x, y + h);
      ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
      ctx.translate(-s.x, -(y + h));
      // Bubble body
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      const r = 12;
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      // Tail toward the mole
      const tailX = Math.max(x + 14, Math.min(x + w - 14, s.x));
      ctx.lineTo(tailX + 8, y + h);
      ctx.lineTo(s.x, s.y - 40 * Math.min(1, camera.zoom / 2));
      ctx.lineTo(tailX - 6, y + h);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      lines.forEach((l, i) => {
        ctx.fillText(l, x + w / 2, y + 8 + i * 17);
      });
      ctx.fillStyle = b.color;
      ctx.fillRect(x + 10, y + h - 4, w - 20, 2);
      ctx.restore();
    }
  }
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const out: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      out.push(line);
      line = word;
    } else line = test;
  }
  if (line) out.push(line);
  return out;
}
