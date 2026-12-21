import { WORLD_H, WORLD_W } from './units.js';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * 2D camera in world pixels. `x, y` is the world point at the screen centre.
 * Follows targets smoothly, supports drag-panning, zoom and screen shake.
 */
export class Camera {
  x = WORLD_W / 2;
  y = WORLD_H / 2;
  zoom = 2;
  minZoom = 0.75;
  maxZoom = 4;
  viewW = 800;
  viewH = 600;
  private target: Point | null = null;
  private shakeMag = 0;
  private shakeT = 0;
  /** While > 0 the camera ignores follow targets (the player is looking around). */
  private manualHold = 0;

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    // Never zoom out past the point where the world is narrower than the view.
    this.minZoom = Math.max(0.5, Math.min(w / (WORLD_W + 200), h / (WORLD_H + 300)));
    this.zoom = Math.max(this.minZoom, this.zoom);
    this.clamp();
  }

  follow(target: Point | null): void {
    this.target = target;
  }

  snapTo(p: Point): void {
    this.x = p.x;
    this.y = p.y;
    this.clamp();
  }

  pan(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.manualHold = 3;
    this.clamp();
  }

  zoomAt(factor: number, screen: Point): void {
    const before = this.toWorld(screen);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    const after = this.toWorld(screen);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clamp();
  }

  shake(magnitude: number): void {
    this.shakeMag = Math.min(14, Math.max(this.shakeMag, magnitude));
    this.shakeT = 0;
  }

  /** Releases manual panning so the camera follows the action again. */
  releaseManual(): void {
    this.manualHold = 0;
  }

  update(dt: number): void {
    if (this.manualHold > 0) this.manualHold -= dt;
    else if (this.target) {
      const k = 1 - Math.exp(-dt * 4);
      this.x += (this.target.x - this.x) * k;
      this.y += (this.target.y - this.y) * k;
    }
    this.shakeT += dt;
    this.shakeMag *= Math.exp(-dt * 6);
    if (this.shakeMag < 0.05) this.shakeMag = 0;
    this.clamp();
  }

  private clamp(): void {
    const halfW = this.viewW / (2 * this.zoom);
    const halfH = this.viewH / (2 * this.zoom);
    const minX = -120 + halfW;
    const maxX = WORLD_W + 120 - halfW;
    this.x = minX > maxX ? WORLD_W / 2 : Math.max(minX, Math.min(maxX, this.x));
    const minY = -260 + halfH;
    const maxY = WORLD_H + 40 - halfH;
    this.y = minY > maxY ? WORLD_H / 2 : Math.max(minY, Math.min(maxY, this.y));
  }

  private offset(): Point {
    if (this.shakeMag === 0) return { x: 0, y: 0 };
    return {
      x: Math.sin(this.shakeT * 71) * this.shakeMag,
      y: Math.cos(this.shakeT * 53) * this.shakeMag,
    };
  }

  /** Applies the world transform to `ctx`. */
  apply(ctx: CanvasRenderingContext2D, dpr: number): void {
    const o = this.offset();
    ctx.setTransform(
      this.zoom * dpr,
      0,
      0,
      this.zoom * dpr,
      (this.viewW / 2 - this.x * this.zoom + o.x) * dpr,
      (this.viewH / 2 - this.y * this.zoom + o.y) * dpr,
    );
  }

  toScreen(p: Point): Point {
    return {
      x: (p.x - this.x) * this.zoom + this.viewW / 2,
      y: (p.y - this.y) * this.zoom + this.viewH / 2,
    };
  }

  toWorld(p: Point): Point {
    return {
      x: (p.x - this.viewW / 2) / this.zoom + this.x,
      y: (p.y - this.viewH / 2) / this.zoom + this.y,
    };
  }

  /** Visible world rectangle. */
  bounds(): { x0: number; y0: number; x1: number; y1: number } {
    const halfW = this.viewW / (2 * this.zoom);
    const halfH = this.viewH / (2 * this.zoom);
    return { x0: this.x - halfW, y0: this.y - halfH, x1: this.x + halfW, y1: this.y + halfH };
  }
}
