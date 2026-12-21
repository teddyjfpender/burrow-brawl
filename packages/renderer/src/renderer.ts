import {
  MOLE_MAX_HP,
  WEAPONS,
  type GameState,
  type Projectile,
  type SimEvent,
  type WeaponId,
} from '@burrow-brawl/engine';
import { Sfx } from './audio.js';
import { Background, drawWater } from './background.js';
import { Camera, type Point } from './camera.js';
import { Effects } from './effects.js';
import {
  HUD_FONT,
  drawTeamBars,
  drawTimer,
  drawWind,
  outlinedText,
  tagBox,
  type TeamHud,
} from './hud.js';
import { drawGrave, drawMole, moleFeet, type MoleMood } from './mole-sprite.js';
import { SpeechBubbles } from './speech.js';
import {
  drawWeaponBar,
  hitTestWeaponBar,
  layoutWeaponBar,
  type WeaponBarView,
} from './weapon-bar.js';
import { Particles } from './particles.js';
import { drawProjectile } from './projectiles.js';
import { teamColor, type TeamStyle } from './teams.js';
import { TerrainLayer } from './terrain-layer.js';
import { themeForSeed, type Theme } from './theme.js';
import { CELL_PX, WATER_Y, WORLD_W, subToPx } from './units.js';
import {
  drawWeaponPanel,
  layoutWeaponPanel,
  type PanelLayout,
  type WeaponPanelView,
} from './weapon-panel.js';

/** Aim overlay for the active mole. */
export interface AimView {
  readonly weapon: WeaponId;
  readonly angle: number;
  readonly facing: 1 | -1;
  /** 0..1 while charging, otherwise null. */
  readonly charge: number | null;
  readonly fuse: number;
}

/** Everything the renderer needs for one frame. Pure data. */
export interface Scene {
  readonly state: GameState;
  readonly projectiles: readonly Projectile[];
  readonly teams: readonly TeamStyle[];
  readonly moleNames: readonly string[];
  /** Mole highlighted with the bouncing arrow, or null. */
  readonly activeMole: number | null;
  readonly showArrow: boolean;
  readonly moving: boolean;
  readonly aim: AimView | null;
  /** World-pixel marker for targeted weapons. */
  readonly target: Point | null;
  readonly timer: number | null;
  readonly status: string | null;
  readonly weaponPanel: WeaponPanelView | null;
  /** Always-visible weapon strip for the local player's turn. */
  readonly weaponBar?: WeaponBarView | null;
  /** Per-mole expression overrides (e.g. napping after passing). */
  readonly moods?: readonly (MoleMood | undefined)[];
  /** Team doing a victory dance, if any. */
  readonly celebrate?: number | null;
}

interface Banner {
  readonly text: string;
  readonly color: string;
  age: number;
}

/**
 * Composes the battlefield: parallax sky, textured destructible terrain,
 * moles, projectiles, particles, water and the classic HUD. Owns the camera,
 * particle system, effects and synthesised audio.
 */
const BOOMS = ['BOOM!', 'KA-POW!', 'THWUMP!', 'BLAM!', 'KRAKK!', 'FOOM!'];
const BIG_BOOMS = ['KA-BLAMMO!', 'MEGA-BOOM!', 'KRA-KOOOM!', 'WHOOMPH!'];

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly camera = new Camera();
  readonly particles = new Particles();
  readonly sfx: Sfx;
  readonly effects: Effects;
  private theme: Theme;
  private terrain: TerrainLayer;
  private background: Background;
  private time = 0;
  private dpr = 1;
  private banner: Banner | null = null;
  private commentary: Banner | null = null;
  private captions: {
    text: string;
    x: number;
    y: number;
    age: number;
    color: string;
    tilt: number;
  }[] = [];
  private panelLayout: PanelLayout = layoutWeaponPanel(800, 600);
  private barLayout = layoutWeaponBar(800, 600);
  readonly speech = new SpeechBubbles();
  /** Seconds left of a mole's hurt face. */
  private readonly hurt = new Map<number, number>();
  /** Time each mole died (gravestones drop in). */
  private readonly graves = new Map<number, number>();

  constructor(canvas: HTMLCanvasElement, sfx: Sfx = new Sfx()) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this.sfx = sfx;
    this.theme = themeForSeed(0n);
    this.terrain = new TerrainLayer(this.theme, 1);
    this.background = new Background(this.theme, 1);
    this.effects = new Effects(this.particles, this.camera, sfx, this.theme);
    this.resize();
  }

  get currentTheme(): Theme {
    return this.theme;
  }

  get weaponPanelLayout(): PanelLayout {
    return this.panelLayout;
  }

  /** Weapon id under a screen point on the weapon bar, if any. */
  weaponBarHit(x: number, y: number): WeaponId | null {
    return hitTestWeaponBar(this.barLayout, x, y);
  }

  /** Shows a speech bubble over a mole. */
  say(mole: number, text: string, color = '#000000', seconds = 2.6): void {
    this.speech.say(mole, text, color, seconds);
  }

  /** Confetti burst over the visible area. */
  celebrate(colors: readonly string[]): void {
    const b = this.camera.bounds();
    for (let i = 0; i < 160; i += 1) {
      this.particles.add({
        kind: 'confetti',
        x: b.x0 + Math.random() * (b.x1 - b.x0),
        y: b.y0 - Math.random() * 60,
        vx: (Math.random() - 0.5) * 60,
        vy: 20 + Math.random() * 40,
        life: 3 + Math.random() * 2,
        size: 1.5 + Math.random() * 1.5,
        color: colors[i % colors.length] ?? '#ffd24d',
        gravity: 30,
      });
    }
  }

  /** Prepares theme and textures for a new battlefield. */
  setMatch(seed: bigint): void {
    this.theme = themeForSeed(seed);
    const s = Number(seed & 0x7fffffffn);
    this.terrain = new TerrainLayer(this.theme, s);
    this.background = new Background(this.theme, s);
    this.effects.setTheme(this.theme);
    this.particles.items.length = 0;
    this.particles.texts.length = 0;
    this.speech.clear();
    this.captions = [];
    this.commentary = null;
    this.hurt.clear();
    this.graves.clear();
  }

  /** Matches the backing store to the element size and device pixel ratio. */
  resize(): void {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
    this.camera.setViewport(w, h);
    this.panelLayout = layoutWeaponPanel(w, h);
    this.barLayout = layoutWeaponBar(w, h);
  }

  /** Funny commentary line under the banner (one at a time). */
  comment(text: string, color = '#ffe28a'): void {
    this.commentary = { text, color, age: 0 };
  }

  /** Comic-book sound-effect word at a world-pixel point. */
  caption(text: string, x: number, y: number, color = '#ffd24d'): void {
    this.captions.push({ text, x, y, age: 0, color, tilt: (Math.random() - 0.5) * 0.5 });
    if (this.captions.length > 6) this.captions.shift();
  }

  announce(text: string, color = '#ffffff'): void {
    this.banner = { text, color, age: 0 };
  }

  /** Feeds an engine event to the cosmetic effects layer. */
  handleEvent(e: SimEvent, state: GameState): void {
    if (e.type === 'damage' && e.amount > 0) this.hurt.set(e.mole, 1.4);
    if (e.type === 'explosion' && e.radius >= 3) {
      const words = e.radius >= 8 ? BIG_BOOMS : BOOMS;
      const word = words[Math.floor(Math.random() * words.length)] ?? 'BOOM!';
      this.caption(word, subToPx(e.x), subToPx(e.y) - 10, e.radius >= 8 ? '#ff7a2a' : '#ffd24d');
    }
    if (e.type === 'whack') {
      const m = state.moles[e.mole];
      if (m) this.caption('BONK!', subToPx(m.x) + m.facing * 12, subToPx(m.y) - 14, '#7dff7d');
    }
    if (e.type === 'death') this.graves.set(e.mole, this.time);
    this.effects.handle(e, state);
  }

  /** Screen point → terrain cell (for targeted weapons). */
  screenToCell(p: Point): Point {
    const w = this.camera.toWorld(p);
    return { x: Math.floor(w.x / CELL_PX), y: Math.floor(w.y / CELL_PX) };
  }

  render(scene: Scene, dt: number): void {
    this.time += dt;
    const { ctx, camera } = this;
    const state = scene.state;
    this.resize();
    camera.update(dt);
    this.background.update(dt, state.wind);
    this.particles.update(dt, state.wind, WATER_Y);
    this.speech.update(dt);
    for (const [k, v] of this.hurt) {
      if (v - dt <= 0) this.hurt.delete(k);
      else this.hurt.set(k, v - dt);
    }
    this.terrain.update(state.terrain);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.background.draw(ctx, camera, state.wind);

    // ---- world space
    camera.apply(ctx, this.dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.terrain.canvas, 0, 0);
    ctx.imageSmoothingEnabled = true;
    this.drawMoles(scene);
    for (const p of scene.projectiles) if (p.alive) drawProjectile(ctx, p, this.time);
    if (scene.aim && scene.activeMole !== null) this.drawAim(scene, scene.activeMole, scene.aim);
    if (scene.target) this.drawTarget(scene.target, teamColor(state.currentTeam));
    this.particles.draw(ctx);

    // ---- screen space
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawWater(ctx, camera, this.theme, this.time);
    this.drawLabels(scene);
    this.drawCaptions(dt);
    this.speech.draw(ctx, camera, (i) => {
      const m = state.moles[i];
      return m ? { x: subToPx(m.x), y: subToPx(m.y) - 16 } : null;
    });
    this.drawHud(scene, dt);
  }

  private drawCaptions(dt: number): void {
    const { ctx, camera } = this;
    for (const c of this.captions) c.age += dt;
    this.captions = this.captions.filter((c) => c.age < 1.3);
    for (const c of this.captions) {
      const p = camera.toScreen({ x: c.x, y: c.y - c.age * 18 });
      const pop =
        c.age < 0.12
          ? 0.4 + (c.age / 0.12) * 0.9
          : c.age < 0.22
            ? 1.3 - ((c.age - 0.12) / 0.1) * 0.3
            : 1;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1.3 - c.age) * 3);
      ctx.translate(p.x, p.y);
      ctx.rotate(c.tilt);
      ctx.scale(pop, pop);
      ctx.font = `900 30px Impact, "Arial Black", ${HUD_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#1a0f05';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(c.text, -1.5, -2);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  private moodOf(scene: Scene, i: number): MoleMood {
    if (this.hurt.has(i)) return 'hurt';
    const override = scene.moods?.[i];
    if (override) return override;
    const m = scene.state.moles[i];
    if (!m) return 'normal';
    if (scene.celebrate === m.team) return 'happy';
    for (const p of scene.projectiles) {
      if (!p.alive || p.owner === i) continue;
      const dx = subToPx(p.x - m.x);
      const dy = subToPx(p.y - m.y);
      if (dx * dx + dy * dy < 50 * 50) return 'scared';
    }
    return 'normal';
  }

  private drawMoles(scene: Scene): void {
    const { ctx } = this;
    scene.state.moles.forEach((m, i) => {
      const p = moleFeet(m);
      const color = scene.teams[m.team]?.color ?? teamColor(m.team);
      if (!m.alive) {
        if (p.y < WATER_Y && p.x >= 0 && p.x <= WORLD_W) {
          // Gravestones drop from the sky with a bounce.
          const t = this.time - (this.graves.get(i) ?? -10);
          const fall =
            t < 0.5
              ? (1 - t / 0.5) ** 2 * -120
              : t < 0.7
                ? -Math.sin(((t - 0.5) / 0.2) * Math.PI) * 6
                : 0;
          drawGrave(ctx, p.x, p.y + fall, color, scene.teams[m.team]?.grave);
        }
        return;
      }
      const active = i === scene.activeMole;
      const aim = active ? scene.aim : null;
      const dancing = scene.celebrate === m.team;
      const hop = dancing ? -Math.abs(Math.sin(this.time * 6 + i * 1.3)) * 7 : 0;
      drawMole(ctx, p.x, p.y + hop, {
        aim: aim ? aim.angle : null,
        facing: dancing ? (Math.sin(this.time * 3 + i) > 0 ? 1 : -1) : aim ? aim.facing : m.facing,
        time: this.time,
        moving: active && (scene.moving || !m.grounded),
        heldWeapon: aim ? aim.weapon : null,
        teamColor: color,
        salt: i * 1.37,
        mood: this.moodOf(scene, i),
      });
    });
  }

  private drawAim(scene: Scene, mole: number, aim: AimView): void {
    const m = scene.state.moles[mole];
    const spec = WEAPONS[aim.weapon];
    if (!m || !spec || spec.aim === 'none' || spec.aim === 'target' || spec.aim === 'drop') return;
    const { ctx } = this;
    const cx = subToPx(m.x);
    const cy = subToPx(m.y) - 8;
    const a = (aim.angle * Math.PI) / 180;
    const dx = Math.cos(a) * aim.facing;
    const dy = -Math.sin(a);
    // Crosshair
    const r = 26;
    const hx = cx + dx * r;
    const hy = cy + dy * r;
    const color = scene.teams[m.team]?.color ?? teamColor(m.team);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
    ctx.moveTo(hx - 5.5, hy);
    ctx.lineTo(hx - 2, hy);
    ctx.moveTo(hx + 2, hy);
    ctx.lineTo(hx + 5.5, hy);
    ctx.moveTo(hx, hy - 5.5);
    ctx.lineTo(hx, hy - 2);
    ctx.moveTo(hx, hy + 2);
    ctx.lineTo(hx, hy + 5.5);
    ctx.stroke();
    // Charging power wedge.
    if (aim.charge !== null && spec.aim !== 'angle') {
      const steps = Math.ceil(aim.charge * 16);
      for (let k = 0; k < steps; k += 1) {
        const t = k / 16;
        const d = 7 + t * 34;
        const sz = 1 + t * 3.2;
        ctx.fillStyle = `hsl(${60 - t * 60}, 100%, ${55 - t * 10}%)`;
        ctx.beginPath();
        ctx.arc(cx + dx * d, cy + dy * d, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawTarget(t: Point, color: string): void {
    const { ctx } = this;
    const pulse = 1 + Math.sin(this.time * 8) * 0.15;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(pulse, pulse);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, -6);
    ctx.lineTo(6, 6);
    ctx.moveTo(6, -6);
    ctx.lineTo(-6, 6);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  private drawLabels(scene: Scene): void {
    const { ctx, camera } = this;
    const fs = Math.round(Math.max(9, Math.min(13, 5 * camera.zoom)));
    scene.state.moles.forEach((m, i) => {
      if (!m.alive) return;
      const color = scene.teams[m.team]?.color ?? teamColor(m.team);
      const feet = camera.toScreen(moleFeet(m));
      const top = feet.y - 17 * camera.zoom;
      const name = scene.moleNames[i] ?? `Mole ${i + 1}`;
      tagBox(ctx, String(m.hp), feet.x, top - fs * 0.6, color, fs);
      tagBox(ctx, name, feet.x, top - fs * 2.2, color, fs);
      if (i === scene.activeMole && scene.showArrow) {
        const bounce = Math.abs(Math.sin(this.time * 5)) * 8;
        const ay = top - fs * 3.6 - bounce;
        ctx.fillStyle = color;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(feet.x - 8, ay - 12);
        ctx.lineTo(feet.x + 8, ay - 12);
        ctx.lineTo(feet.x + 8, ay - 4);
        ctx.lineTo(feet.x + 13, ay - 4);
        ctx.lineTo(feet.x, ay + 8);
        ctx.lineTo(feet.x - 13, ay - 4);
        ctx.lineTo(feet.x - 8, ay - 4);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
    });
    for (const t of this.particles.texts) {
      const p = camera.toScreen(t);
      ctx.globalAlpha = Math.min(1, t.life);
      outlinedText(ctx, t.text, p.x, p.y, t.color, 15);
    }
    ctx.globalAlpha = 1;
  }

  private drawHud(scene: Scene, dt: number): void {
    const { ctx, camera } = this;
    const w = camera.viewW;
    const h = camera.viewH;
    const state = scene.state;
    const teams: TeamHud[] = scene.teams.map((t, team) => ({
      name: t.name,
      color: t.color,
      hp: state.moles.filter((m) => m.team === team && m.alive).reduce((s, m) => s + m.hp, 0),
      maxHp: state.config.molesPerTeam * MOLE_MAX_HP,
    }));
    drawTeamBars(ctx, w / 2, h - 10, teams);
    drawWind(ctx, w - 14, h - 16, state.wind, this.time);
    if (scene.timer !== null) {
      drawTimer(ctx, 14, h - 60, scene.timer, scene.teams[state.currentTeam]?.color ?? '#fff');
    }
    if (scene.aim) {
      const spec = WEAPONS[scene.aim.weapon];
      if (spec) {
        const fuse = spec.aim === 'angle-power-fuse' ? `  ·  ${scene.aim.fuse}s fuse` : '';
        outlinedText(ctx, `${spec.name}${fuse}`, 80, h - 37, '#ffffff', 13, 'left');
      }
    }
    if (scene.status) outlinedText(ctx, scene.status, w / 2, 22, '#ffe28a', 14);
    if (this.banner) {
      this.banner.age += dt;
      const b = this.banner;
      const alpha = b.age < 2.2 ? 1 : Math.max(0, 1 - (b.age - 2.2) / 0.6);
      if (alpha <= 0) this.banner = null;
      else {
        ctx.globalAlpha = alpha;
        const y = 64 + Math.max(0, 1 - b.age * 5) * -40;
        ctx.font = `bold 22px "Trebuchet MS", Verdana, sans-serif`;
        const bw = ctx.measureText(b.text).width + 40;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(w / 2 - bw / 2, y - 18, bw, 36);
        ctx.fillStyle = b.color;
        ctx.fillRect(w / 2 - bw / 2, y - 18, bw, 3);
        ctx.fillRect(w / 2 - bw / 2, y + 15, bw, 3);
        outlinedText(ctx, b.text, w / 2, y, b.color, 22);
        ctx.globalAlpha = 1;
      }
    }
    if (this.commentary) {
      this.commentary.age += dt;
      const c = this.commentary;
      const alpha = c.age < 3.2 ? Math.min(1, c.age * 4) : Math.max(0, 1 - (c.age - 3.2) / 0.6);
      if (alpha <= 0) this.commentary = null;
      else {
        ctx.globalAlpha = alpha;
        ctx.save();
        ctx.translate(w / 2, 108);
        ctx.rotate(-0.015);
        const s = 1 + Math.max(0, 0.25 - c.age) * 1.5;
        ctx.scale(s, s);
        ctx.font = `italic bold 18px ${HUD_FONT}`;
        const cw = ctx.measureText(c.text).width + 30;
        ctx.fillStyle = 'rgba(20,16,40,0.78)';
        ctx.fillRect(-cw / 2, -15, cw, 30);
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(-cw / 2, -15, cw, 30);
        outlinedText(ctx, c.text, 0, 0, c.color, 18);
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
    if (scene.weaponBar) drawWeaponBar(ctx, this.barLayout, scene.weaponBar, this.time);
    if (scene.weaponPanel) drawWeaponPanel(ctx, this.panelLayout, scene.weaponPanel);
  }
}
