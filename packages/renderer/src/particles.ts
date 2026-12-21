export type ParticleKind =
  'fire' | 'smoke' | 'debris' | 'spark' | 'bubble' | 'drop' | 'ring' | 'flash' | 'confetti';

export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  readonly maxLife: number;
  size: number;
  readonly color: string;
  readonly gravity: number;
}

/** Floating text (damage numbers, captions) in world pixels. */
export interface FloatText {
  x: number;
  y: number;
  life: number;
  readonly text: string;
  readonly color: string;
}

const MAX_PARTICLES = 1500;

/** Cosmetic particle system. Never affects gameplay. */
export class Particles {
  readonly items: Particle[] = [];
  readonly texts: FloatText[] = [];

  add(p: Omit<Particle, 'maxLife'>): void {
    if (this.items.length >= MAX_PARTICLES) this.items.shift();
    this.items.push({ ...p, maxLife: p.life });
  }

  text(x: number, y: number, text: string, color: string): void {
    this.texts.push({ x, y, text, color, life: 1.6 });
  }

  get active(): boolean {
    return this.items.length > 0 || this.texts.length > 0;
  }

  update(dt: number, wind: number, waterY: number): void {
    for (const p of this.items) {
      p.life -= dt;
      p.vy += p.gravity * dt;
      if (p.kind === 'smoke') p.vx += wind * 2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'ring') p.size += 260 * dt * (p.life / p.maxLife + 0.2);
      if (p.kind === 'smoke' || p.kind === 'fire') p.size += 6 * dt;
      if ((p.kind === 'debris' || p.kind === 'drop') && p.y > waterY) p.life = 0;
      if (p.kind === 'confetti') p.vx *= 1 - Math.min(1, dt * 1.5);
    }
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      if ((this.items[i]?.life ?? 0) <= 0) this.items.splice(i, 1);
    }
    for (const t of this.texts) {
      t.life -= dt;
      t.y -= 14 * dt;
    }
    for (let i = this.texts.length - 1; i >= 0; i -= 1) {
      if ((this.texts[i]?.life ?? 0) <= 0) this.texts.splice(i, 1);
    }
  }

  /** World-space pass. */
  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.items) {
      const k = Math.max(0, p.life / p.maxLife);
      switch (p.kind) {
        case 'ring':
          ctx.globalAlpha = k * 0.8;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.stroke();
          break;
        case 'flash':
          ctx.globalAlpha = k;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.2 - k * 0.2), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'fire':
        case 'smoke':
        case 'bubble':
          ctx.globalAlpha = p.kind === 'smoke' ? k * 0.55 : k;
          ctx.fillStyle = p.kind === 'fire' ? fireColor(k) : p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          if (p.kind === 'bubble') {
            ctx.strokeStyle = p.color;
            ctx.lineWidth = 0.6;
            ctx.stroke();
          } else ctx.fill();
          break;
        case 'confetti':
          ctx.globalAlpha = Math.min(1, k * 3);
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.life * 9 + p.x);
          ctx.fillRect(-p.size, -p.size / 3, p.size * 2, (p.size * 2) / 3);
          ctx.restore();
          break;
        default:
          ctx.globalAlpha = Math.min(1, k * 2);
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }
}

function fireColor(k: number): string {
  if (k > 0.7) return '#fff3b0';
  if (k > 0.45) return '#ffc23a';
  if (k > 0.25) return '#ff7a1a';
  return '#9a2a12';
}
