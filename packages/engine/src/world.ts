import {
  BACKFLIP_VX,
  BACKFLIP_VY,
  FALL_DAMAGE_DIV,
  FALL_SAFE_SPEED,
  GRAVITY,
  JUMP_VX,
  JUMP_VY,
  MAX_CLIMB,
  MAX_SPEED,
  MAX_STEP_DOWN,
  MOLE_HEIGHT,
  MOLE_HIT_HALF_WIDTH,
  OWNER_GRACE_TICKS,
  PROJECTILE_MAX_AGE,
  SLIDE_VX,
  SUB,
  W,
  WATER_ROW,
} from './constants.js';
import { cellOf, clamp, divTrunc, isqrt } from './math.js';
import type { GameState, Mole, Projectile, ProjectileKind, SimEvent } from './types.js';
import { BOMBLET_BLAST, BOMBLET_VX, WEAPONS, WeaponId, type Blast } from './weapons.js';

export type WalkResult = 'moved' | 'blocked' | 'airborne' | 'drowned';

const NO_CREDIT = -1;

function blastFor(kind: ProjectileKind): Blast {
  switch (kind) {
    case 'bazooka':
      return WEAPONS[WeaponId.Bazooka]?.blast ?? BOMBLET_BLAST;
    case 'grenade':
      return WEAPONS[WeaponId.Grenade]?.blast ?? BOMBLET_BLAST;
    case 'cluster':
      return WEAPONS[WeaponId.Cluster]?.blast ?? BOMBLET_BLAST;
    case 'dynamite':
      return WEAPONS[WeaponId.Dynamite]?.blast ?? BOMBLET_BLAST;
    case 'missile':
      return WEAPONS[WeaponId.AirStrike]?.blast ?? BOMBLET_BLAST;
    case 'bomblet':
      return BOMBLET_BLAST;
  }
}

export function isImpact(kind: ProjectileKind): boolean {
  return kind === 'bazooka' || kind === 'bomblet' || kind === 'missile';
}

/**
 * Mutable physics world wrapping a {@link GameState}. All mutation of moles,
 * terrain and projectiles goes through here so that the order of operations
 * matches ENGINE_SPEC §6 exactly.
 */
export class World {
  readonly state: GameState;
  projectiles: Projectile[] = [];
  /** Team credited with damage to enemies, or -1. */
  creditTeam = NO_CREDIT;
  /** Set when the mole tracked by {@link watchMole} takes fall damage. */
  watchedFallDamage = false;
  watchMole = -1;
  private readonly sink: ((e: SimEvent) => void) | undefined;

  constructor(state: GameState, sink?: (e: SimEvent) => void) {
    this.state = state;
    this.sink = sink;
  }

  emit(e: SimEvent): void {
    this.sink?.(e);
  }

  mole(i: number): Mole {
    const m = this.state.moles[i];
    if (!m) throw new RangeError(`no mole ${i}`);
    return m;
  }

  // ---------------------------------------------------------------- damage

  damageMole(i: number, amount: number): void {
    const m = this.mole(i);
    if (!m.alive || amount <= 0) return;
    const actual = Math.min(m.hp, amount);
    m.hp -= actual;
    this.credit(m, actual);
    this.emit({ type: 'damage', mole: i, amount: actual });
    if (m.hp === 0) {
      m.alive = false;
      this.emit({ type: 'death', mole: i });
    }
  }

  drown(i: number): void {
    const m = this.mole(i);
    if (!m.alive) return;
    this.credit(m, m.hp);
    m.hp = 0;
    m.alive = false;
    m.vx = 0;
    m.vy = 0;
    this.emit({ type: 'drown', mole: i });
  }

  private credit(m: Mole, amount: number): void {
    if (this.creditTeam === NO_CREDIT || m.team === this.creditTeam) return;
    const team = this.state.teams[this.creditTeam];
    if (team) team.damageDealt += amount;
  }

  // ---------------------------------------------------------------- moles

  private land(i: number, cx: number, row: number): void {
    const m = this.mole(i);
    const impact = m.vy;
    m.x = cx * SUB + SUB / 2;
    m.y = row * SUB;
    m.vx = 0;
    m.vy = 0;
    m.grounded = true;
    let fall = 0;
    if (impact > FALL_SAFE_SPEED) fall = Math.floor((impact - FALL_SAFE_SPEED) / FALL_DAMAGE_DIV);
    this.emit({ type: 'land', mole: i, fallDamage: fall });
    if (fall > 0) {
      if (i === this.watchMole) this.watchedFallDamage = true;
      this.damageMole(i, fall);
    }
    if (row >= WATER_ROW) this.drown(i);
  }

  /** One physics tick for an airborne mole (ENGINE_SPEC §6.1). */
  moleTick(i: number): void {
    const m = this.mole(i);
    const t = this.state.terrain;
    m.vy = clamp(m.vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
    m.vx = clamp(m.vx, -MAX_SPEED, MAX_SPEED);
    let cx = cellOf(m.x);
    const fr = cellOf(m.y);
    if (m.vx !== 0) {
      const nx = m.x + m.vx;
      if (nx < 0 || nx >= W * SUB) {
        this.drown(i);
        return;
      }
      const ncx = cellOf(nx);
      if (ncx !== cx && t.bodyBlocked(ncx, fr)) {
        m.vx = -divTrunc(m.vx, 3);
      } else {
        m.x = nx;
        cx = ncx;
      }
    }
    const ny = m.y + m.vy;
    if (m.vy >= 0) {
      const last = cellOf(ny);
      for (let r = fr; r <= last; r += 1) {
        if (t.solid(cx, r)) {
          this.land(i, cx, r);
          return;
        }
      }
      m.y = ny;
    } else if (t.solid(cx, cellOf(ny) - MOLE_HEIGHT)) {
      m.vy = 0;
    } else {
      m.y = ny;
    }
    if (cellOf(m.y) >= WATER_ROW) this.drown(i);
  }

  /** Grounded mole loses support → airborne (ENGINE_SPEC §6.1). */
  checkSupport(i: number): void {
    const m = this.mole(i);
    if (m.grounded && !this.state.terrain.solid(cellOf(m.x), cellOf(m.y))) {
      m.grounded = false;
      m.vx = 0;
      m.vy = 0;
    }
  }

  /** One walking step (ENGINE_SPEC §6.2). */
  walkStep(i: number, dir: 1 | -1): WalkResult {
    const m = this.mole(i);
    const t = this.state.terrain;
    m.facing = dir;
    if (!m.grounded || !m.alive) return 'blocked';
    const cx = cellOf(m.x);
    const gy = cellOf(m.y);
    const nx = cx + dir;
    if (nx < 0 || nx >= W) return 'blocked';
    let g = 0;
    let found = false;
    for (let c = 0; c <= MAX_CLIMB; c += 1) {
      if (t.bodyFree(nx, gy - c)) {
        g = gy - c;
        found = true;
        break;
      }
    }
    if (!found) return 'blocked';
    let stand = -1;
    if (t.solid(nx, g)) {
      stand = g;
    } else {
      for (let d = 1; d <= MAX_STEP_DOWN; d += 1) {
        if (t.solid(nx, g + d)) {
          stand = g + d;
          break;
        }
      }
    }
    if (stand < 0) {
      m.x = nx * SUB + SUB / 2;
      m.y = g * SUB;
      m.vx = dir * SLIDE_VX;
      m.vy = 0;
      m.grounded = false;
      return 'airborne';
    }
    m.x = nx * SUB + SUB / 2;
    m.y = stand * SUB;
    if (stand >= WATER_ROW) {
      this.drown(i);
      return 'drowned';
    }
    return 'moved';
  }

  jump(i: number, backflip: boolean): boolean {
    const m = this.mole(i);
    if (!m.grounded || !m.alive) return false;
    m.grounded = false;
    if (backflip) {
      m.vx = -m.facing * BACKFLIP_VX;
      m.vy = -BACKFLIP_VY;
    } else {
      m.vx = m.facing * JUMP_VX;
      m.vy = -JUMP_VY;
    }
    this.emit({ type: 'jump', mole: i });
    return true;
  }

  // ---------------------------------------------------------------- projectiles

  spawn(p: Omit<Projectile, 'age' | 'alive'>): void {
    this.projectiles.push({ ...p, age: 0, alive: true });
  }

  /** Explosion (ENGINE_SPEC §6.4). */
  explode(ex: number, ey: number, blast: Blast, cluster: boolean): void {
    const { radius, damage, force } = blast;
    this.state.terrain.carveCircle(cellOf(ex), cellOf(ey), radius);
    this.emit({ type: 'explosion', x: ex, y: ey, radius });
    const reach = (radius + 2) * SUB;
    const moles = this.state.moles;
    for (let j = 0; j < moles.length; j += 1) {
      const m = moles[j];
      if (!m?.alive) continue;
      const dx = m.x - ex;
      const dy = m.y - 2 * SUB - ey;
      const d = isqrt(dx * dx + dy * dy);
      if (d >= reach) continue;
      const f = reach - d;
      const dmg = Math.floor((damage * f) / reach);
      const s = Math.floor((force * f) / reach);
      if (d === 0) {
        m.vx = 0;
        m.vy = -s;
      } else {
        m.vx = divTrunc(dx * s, d);
        m.vy = divTrunc(dy * s, d) - Math.floor(s / 4);
      }
      m.grounded = false;
      this.damageMole(j, dmg);
    }
    if (cluster) {
      for (let k = 0; k < BOMBLET_VX.length; k += 1) {
        this.spawn({
          kind: 'bomblet',
          x: ex,
          y: ey - SUB,
          vx: BOMBLET_VX[k] ?? 0,
          vy: -6000 - (k % 2) * 1500,
          fuse: 0,
          owner: -1,
        });
      }
    }
  }

  private detonate(p: Projectile, x: number, y: number): void {
    p.alive = false;
    this.explode(x, y, blastFor(p.kind), p.kind === 'cluster');
  }

  /** One projectile tick (ENGINE_SPEC §6.3). */
  projectileTick(p: Projectile): void {
    const t = this.state.terrain;
    if (p.kind === 'bazooka') p.vx += this.state.wind;
    p.vy = clamp(p.vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
    p.vx = clamp(p.vx, -MAX_SPEED, MAX_SPEED);
    const nx = p.x + p.vx;
    const ny = p.y + p.vy;
    if (nx < 0 || nx >= W * SUB) {
      p.alive = false;
      return;
    }
    if (cellOf(ny) >= WATER_ROW) {
      p.alive = false;
      this.emit({ type: 'splash', x: nx });
      return;
    }
    if (isImpact(p.kind)) {
      const moles = this.state.moles;
      for (let j = 0; j < moles.length; j += 1) {
        const m = moles[j];
        if (!m?.alive) continue;
        if (j === p.owner && p.age < OWNER_GRACE_TICKS) continue;
        if (Math.abs(nx - m.x) <= MOLE_HIT_HALF_WIDTH && ny >= m.y - 4 * SUB && ny <= m.y) {
          this.detonate(p, nx, ny);
          return;
        }
      }
    }
    if (t.solid(cellOf(nx), cellOf(ny))) {
      if (isImpact(p.kind)) {
        this.detonate(p, nx, ny);
        return;
      }
      let hx = t.solid(cellOf(nx), cellOf(p.y));
      let hy = t.solid(cellOf(p.x), cellOf(ny));
      if (!hx && !hy) {
        hx = true;
        hy = true;
      }
      if (hx) p.vx = -divTrunc(p.vx, 2);
      if (hy) {
        p.vy = -divTrunc(p.vy, 2);
        p.vx -= divTrunc(p.vx, 4);
      }
      this.emit({ type: 'bounce', x: p.x, y: p.y });
    } else {
      p.x = nx;
      p.y = ny;
    }
    if (p.fuse > 0) {
      p.fuse -= 1;
      if (p.fuse === 0) {
        this.detonate(p, p.x, p.y);
        return;
      }
    }
    p.age += 1;
    if (p.age > PROJECTILE_MAX_AGE) p.alive = false;
  }

  // ---------------------------------------------------------------- world tick

  /** Projectiles (index order), then moles (index order). ENGINE_SPEC §8. */
  tick(): void {
    const count = this.projectiles.length;
    for (let k = 0; k < count; k += 1) {
      const p = this.projectiles[k];
      if (p?.alive) this.projectileTick(p);
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
    const moles = this.state.moles;
    for (let j = 0; j < moles.length; j += 1) {
      const m = moles[j];
      if (!m?.alive) continue;
      this.checkSupport(j);
      if (!m.grounded) this.moleTick(j);
    }
  }

  settled(): boolean {
    if (this.projectiles.length > 0) return false;
    return this.state.moles.every((m) => !m.alive || m.grounded);
  }

  /** Tick a single airborne mole until grounded or dead (movement phase). */
  settleMole(i: number, maxTicks: number, onTick?: () => void): void {
    const m = this.mole(i);
    let n = 0;
    while (m.alive && !m.grounded && n < maxTicks) {
      this.moleTick(i);
      onTick?.();
      n += 1;
    }
  }
}
