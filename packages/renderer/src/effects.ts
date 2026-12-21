import { WEAPONS, WeaponId, type GameState, type SimEvent } from '@burrow-brawl/engine';
import type { Sfx } from './audio.js';
import type { Camera } from './camera.js';
import type { Particles } from './particles.js';
import { teamColor } from './teams.js';
import type { Theme } from './theme.js';
import { CELL_PX, WATER_Y, subToPx } from './units.js';

/**
 * Turns engine {@link SimEvent}s into particles, sounds, floating damage
 * numbers and camera shake. Stateless apart from the sinks it writes to.
 */
export class Effects {
  constructor(
    private readonly particles: Particles,
    private readonly camera: Camera,
    private readonly sfx: Sfx,
    private theme: Theme,
  ) {}

  setTheme(theme: Theme): void {
    this.theme = theme;
  }

  handle(e: SimEvent, state: GameState): void {
    const P = this.particles;
    switch (e.type) {
      case 'fire': {
        const w = WEAPONS[e.weapon];
        if (e.weapon === WeaponId.Shotgun) this.sfx.play('shotgun');
        else if (w && (w.kind === 'impact' || w.kind === 'bouncer')) this.sfx.play('launch');
        return;
      }
      case 'explosion': {
        const x = subToPx(e.x);
        const y = subToPx(e.y);
        const r = e.radius * CELL_PX;
        P.add({
          kind: 'flash',
          x,
          y,
          vx: 0,
          vy: 0,
          life: 0.18,
          size: r * 1.3,
          color: '#fff7d0',
          gravity: 0,
        });
        P.add({
          kind: 'ring',
          x,
          y,
          vx: 0,
          vy: 0,
          life: 0.35,
          size: r * 0.5,
          color: '#ffffff',
          gravity: 0,
        });
        const n = 10 + e.radius * 4;
        for (let i = 0; i < n; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const s = 20 + Math.random() * 60;
          P.add({
            kind: 'fire',
            x,
            y,
            vx: Math.cos(a) * s,
            vy: Math.sin(a) * s,
            life: 0.3 + Math.random() * 0.35,
            size: 1.5 + Math.random() * r * 0.25,
            color: '#fff',
            gravity: -40,
          });
        }
        for (let i = 0; i < n * 0.6; i += 1) {
          const a = Math.random() * Math.PI * 2;
          P.add({
            kind: 'smoke',
            x: x + Math.cos(a) * r * 0.5,
            y: y + Math.sin(a) * r * 0.5,
            vx: Math.cos(a) * 10,
            vy: -10 - Math.random() * 20,
            life: 0.9 + Math.random() * 0.9,
            size: 2 + Math.random() * 3,
            color: '#6b6b72',
            gravity: -8,
          });
        }
        const soil = this.theme.soilLight;
        const soilCss = `rgb(${soil[0]},${soil[1]},${soil[2]})`;
        for (let i = 0; i < n; i += 1) {
          const a = -Math.PI * Math.random();
          const s = 40 + Math.random() * 110;
          P.add({
            kind: 'debris',
            x,
            y,
            vx: Math.cos(a) * s,
            vy: Math.sin(a) * s,
            life: 1 + Math.random(),
            size: 1 + Math.random() * 1.5,
            color: Math.random() < 0.3 ? '#2a1a0c' : soilCss,
            gravity: 260,
          });
        }
        this.camera.shake(Math.min(12, e.radius * 1.4));
        this.sfx.play(e.radius >= 8 ? 'bigExplosion' : 'explosion');
        return;
      }
      case 'damage': {
        const m = state.moles[e.mole];
        if (!m || e.amount <= 0) return;
        P.text(subToPx(m.x), subToPx(m.y) - 26, `-${e.amount}`, teamColor(m.team));
        this.sfx.play('ouch');
        return;
      }
      case 'death': {
        const m = state.moles[e.mole];
        if (m) P.text(subToPx(m.x), subToPx(m.y) - 34, 'R.I.P.', '#ffffff');
        this.sfx.play('death');
        return;
      }
      case 'drown': {
        const m = state.moles[e.mole];
        if (m) {
          for (let i = 0; i < 14; i += 1) {
            P.add({
              kind: 'bubble',
              x: subToPx(m.x) + (Math.random() - 0.5) * 8,
              y: WATER_Y + Math.random() * 10,
              vx: 0,
              vy: -10 - Math.random() * 12,
              life: 1 + Math.random(),
              size: 0.8 + Math.random() * 1.4,
              color: '#e8f4ff',
              gravity: 0,
            });
          }
        }
        this.sfx.play('splash');
        return;
      }
      case 'splash': {
        const x = subToPx(e.x);
        for (let i = 0; i < 18; i += 1) {
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.2;
          const s = 60 + Math.random() * 90;
          P.add({
            kind: 'drop',
            x,
            y: WATER_Y,
            vx: Math.cos(a) * s,
            vy: Math.sin(a) * s,
            life: 0.9,
            size: 1.2,
            color: this.theme.foam,
            gravity: 300,
          });
        }
        this.sfx.play('splash');
        return;
      }
      case 'bounce':
        this.sfx.play('bounce');
        return;
      case 'land':
        if (e.fallDamage > 0) this.camera.shake(2);
        return;
      case 'jump':
        this.sfx.play('jump');
        return;
      case 'hitscan': {
        const x0 = subToPx(e.x0);
        const y0 = subToPx(e.y0);
        const x1 = subToPx(e.x1);
        const y1 = subToPx(e.y1);
        const steps = Math.max(4, Math.hypot(x1 - x0, y1 - y0) / 4);
        for (let i = 0; i <= steps; i += 1) {
          const t = i / steps;
          P.add({
            kind: 'spark',
            x: x0 + (x1 - x0) * t,
            y: y0 + (y1 - y0) * t,
            vx: 0,
            vy: 0,
            life: 0.25 + t * 0.1,
            size: 1,
            color: '#fff3a0',
            gravity: 0,
          });
        }
        return;
      }
      case 'whack':
        this.sfx.play('whack');
        this.camera.shake(4);
        return;
      case 'teleport': {
        const m = state.moles[e.mole];
        if (m) {
          for (let i = 0; i < 24; i += 1) {
            const a = (i / 24) * Math.PI * 2;
            P.add({
              kind: 'spark',
              x: subToPx(m.x),
              y: subToPx(m.y) - 8,
              vx: Math.cos(a) * 50,
              vy: Math.sin(a) * 50,
              life: 0.5,
              size: 1.2,
              color: e.ok ? '#d2b4ff' : '#888',
              gravity: 0,
            });
          }
        }
        this.sfx.play('teleport');
        return;
      }
      case 'burrow': {
        const m = state.moles[e.mole];
        const y = m ? subToPx(m.y) - 8 : 0;
        for (let i = 0; i < 30; i += 1) {
          const x = (e.x0 + (e.x1 - e.x0) * Math.random()) * CELL_PX;
          P.add({
            kind: 'debris',
            x,
            y,
            vx: (Math.random() - 0.5) * 60,
            vy: -40 - Math.random() * 60,
            life: 0.9,
            size: 1.3,
            color: '#5b3a1e',
            gravity: 260,
          });
        }
        this.sfx.play('dig');
        return;
      }
    }
  }
}
