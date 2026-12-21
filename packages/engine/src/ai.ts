import {
  GRAVITY,
  MAX_SPEED,
  MOLE_HIT_HALF_WIDTH,
  OWNER_GRACE_TICKS,
  SUB,
  W,
  TICKS_PER_SECOND,
  WATER_ROW,
} from './constants.js';
import { aimDirection, cellOf, clamp, divTrunc, isqrt, launchVelocity } from './math.js';
import { Rng } from './rng.js';
import { Difficulty, type GameState, type TurnAction } from './types.js';
import {
  AIRSTRIKE_MISSILES,
  SHOTGUN_RANGE,
  WEAPONS,
  WHACK_DAMAGE,
  WeaponId,
  type Blast,
} from './weapons.js';

export const AI_ANGLES: readonly number[] = [10, 30, 50, 70];
export const AI_POWERS: readonly number[] = [40, 60, 80, 100];
export const AI_TRACE_TICKS = 500;

/** `[angleError, powerError]` per difficulty (ENGINE_SPEC §9). */
export const AI_NOISE: Readonly<Record<Difficulty, readonly [number, number]>> = {
  [Difficulty.Easy]: [10, 12],
  [Difficulty.Normal]: [5, 6],
  [Difficulty.Hard]: [1, 2],
};

export interface TraceResult {
  readonly hit: boolean;
  readonly x: number;
  readonly y: number;
}

/**
 * Traces a bazooka shot without mutating anything. Mirrors
 * `World.projectileTick` for impact projectiles.
 */
export function traceBazooka(
  state: GameState,
  shooter: number,
  facing: 1 | -1,
  aim: number,
  power: number,
): TraceResult {
  const m = state.moles[shooter];
  if (!m) return { hit: false, x: 0, y: 0 };
  const dir = aimDirection(facing, aim);
  const v = launchVelocity(facing, aim, power);
  let x = m.x + dir.x * 3;
  let y = m.y - 2 * SUB + dir.y * 3;
  let vx = v.x;
  let vy = v.y;
  for (let age = 0; age < AI_TRACE_TICKS; age += 1) {
    vx = clamp(vx + state.wind, -MAX_SPEED, MAX_SPEED);
    vy = clamp(vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
    const nx = x + vx;
    const ny = y + vy;
    if (nx < 0 || nx >= W * SUB || cellOf(ny) >= WATER_ROW) return { hit: false, x: nx, y: ny };
    for (let j = 0; j < state.moles.length; j += 1) {
      const o = state.moles[j];
      if (!o?.alive) continue;
      if (j === shooter && age < OWNER_GRACE_TICKS) continue;
      if (Math.abs(nx - o.x) <= MOLE_HIT_HALF_WIDTH && ny >= o.y - 4 * SUB && ny <= o.y) {
        return { hit: true, x: nx, y: ny };
      }
    }
    if (state.terrain.solid(cellOf(nx), cellOf(ny))) return { hit: true, x: nx, y: ny };
    x = nx;
    y = ny;
  }
  return { hit: false, x, y };
}

/** Extra choices beyond the bazooka grid (ENGINE_SPEC §9). */
export const AI_SHOTGUN_ANGLES: readonly number[] = [-20, -10, 0, 10, 20, 30, 45];
export const AI_WHACK_AIM = 30;
/** Value an air strike must beat by, so the CPU saves it for good targets. */
export const AI_AIRSTRIKE_COST = 60;
/** Lobbed throws (grenade, cluster bomb): angle × power grid and fuse. */
export const AI_LOB_ANGLES: readonly number[] = [20, 45, 70];
export const AI_LOB_POWERS: readonly number[] = [40, 70, 100];
export const AI_LOB_FUSE = 2;
/** Estimated footprint of a cluster bomb together with its bomblets. */
export const AI_CLUSTER_SPREAD: Blast = { radius: 6, damage: 35, force: 0 };
/** Each turn the CPU fancies one weapon (seeded draw) and favours it by this much. */
export const AI_WHIM_BONUS = 25;
export const AI_WHIMS: readonly WeaponId[] = [
  WeaponId.Bazooka,
  WeaponId.Grenade,
  WeaponId.Cluster,
  WeaponId.Shotgun,
];

/**
 * Where a lobbed (windless, bouncing) projectile is when its fuse runs out,
 * or null if it leaves the map or sinks. Same physics as `World.projectileTick`.
 */
export function traceLob(
  state: GameState,
  shooter: number,
  facing: 1 | -1,
  aim: number,
  power: number,
  ticks: number,
): { x: number; y: number } | null {
  const me = state.moles[shooter];
  if (!me) return null;
  const t = state.terrain;
  const dir = aimDirection(facing, aim);
  const v = launchVelocity(facing, aim, power);
  let x = me.x + dir.x * 3;
  let y = me.y - 2 * SUB + dir.y * 3;
  let vx = v.x;
  let vy = v.y;
  for (let k = 0; k < ticks; k += 1) {
    vy = clamp(vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
    vx = clamp(vx, -MAX_SPEED, MAX_SPEED);
    const nx = x + vx;
    const ny = y + vy;
    if (nx < 0 || nx >= W * SUB || cellOf(ny) >= WATER_ROW) return null;
    if (t.solid(cellOf(nx), cellOf(ny))) {
      let hx = t.solid(cellOf(nx), cellOf(y));
      let hy = t.solid(cellOf(x), cellOf(ny));
      if (!hx && !hy) {
        hx = true;
        hy = true;
      }
      if (hx) vx = -divTrunc(vx, 2);
      if (hy) {
        vy = -divTrunc(vy, 2);
        vx -= divTrunc(vx, 4);
      }
    } else {
      x = nx;
      y = ny;
    }
  }
  return { x, y };
}

/** Shotgun hits are weighted up: no wind and no arc make them more reliable. */
export const AI_SHOTGUN_WEIGHT = 5;

function predictedDamage(
  state: GameState,
  ex: number,
  ey: number,
  team: number,
  blast: Blast,
): [number, number] {
  const reach = (blast.radius + 2) * SUB;
  let enemy = 0;
  let friendly = 0;
  for (const m of state.moles) {
    if (!m.alive) continue;
    const dx = m.x - ex;
    const dy = m.y - 2 * SUB - ey;
    const d = isqrt(dx * dx + dy * dy);
    if (d >= reach) continue;
    const dmg = Math.min(m.hp, Math.floor((blast.damage * (reach - d)) / reach));
    if (m.team === team) friendly += dmg;
    else enemy += dmg;
  }
  return [enemy, friendly];
}

function blastOf(id: WeaponId): Blast {
  const b = WEAPONS[id]?.blast;
  if (!b) throw new RangeError(`weapon ${String(id)} has no blast`);
  return b;
}

/** First point a shotgun ray stops at, or null if it leaves the map. Mirrors `shotgun`. */
export function traceShotgun(
  state: GameState,
  shooter: number,
  facing: 1 | -1,
  aim: number,
): { x: number; y: number } | null {
  const me = state.moles[shooter];
  if (!me) return null;
  const dir = aimDirection(facing, aim);
  const sx = me.x;
  const sy = me.y - 2 * SUB;
  for (let k = 1; k <= SHOTGUN_RANGE; k += 1) {
    const px = sx + dir.x * k;
    const py = sy + dir.y * k;
    if (px < 0 || px >= W * SUB || py < 0 || cellOf(py) >= WATER_ROW) return null;
    for (let j = 0; j < state.moles.length; j += 1) {
      const o = state.moles[j];
      if (!o?.alive || j === shooter) continue;
      if (Math.abs(px - o.x) <= MOLE_HIT_HALF_WIDTH && py >= o.y - 4 * SUB && py <= o.y)
        return { x: px, y: py };
    }
    if (state.terrain.solid(cellOf(px), cellOf(py))) return { x: px, y: py };
  }
  return null;
}

/** Predicted value of a whack toward `facing` (same reach test as `whack`). */
function whackValue(state: GameState, attacker: number, facing: 1 | -1): number {
  const me = state.moles[attacker];
  if (!me) return 0;
  const tx = me.x + facing * 2 * SUB;
  const ty = me.y - 2 * SUB;
  const reach = (5 * SUB) / 2;
  let value = 0;
  for (let j = 0; j < state.moles.length; j += 1) {
    const o = state.moles[j];
    if (!o?.alive || j === attacker) continue;
    const dx = o.x - tx;
    const dy = o.y - 2 * SUB - ty;
    if (dx * dx + dy * dy > reach * reach) continue;
    const dmg = Math.min(o.hp, WHACK_DAMAGE);
    value += o.team === me.team ? -6 * dmg : 3 * dmg;
  }
  return value;
}

/** Predicted value of an air strike on column `tx`: missiles assumed to fall straight. */
function airStrikeValue(state: GameState, tx: number, team: number): number {
  const blast = blastOf(WeaponId.AirStrike);
  let value = 0;
  for (let k = 0; k < AIRSTRIKE_MISSILES; k += 1) {
    const x = tx * SUB + SUB / 2 + (k - 2) * 3 * SUB;
    if (x < 0 || x >= W * SUB) continue;
    const col = cellOf(x);
    let impact = -1;
    for (let r = 0; r < WATER_ROW; r += 1) {
      if (state.terrain.solid(col, r)) {
        impact = r * SUB;
        break;
      }
    }
    for (const m of state.moles) {
      if (!m.alive || Math.abs(x - m.x) > MOLE_HIT_HALF_WIDTH) continue;
      const top = m.y - 4 * SUB;
      if (impact < 0 || top < impact) impact = top;
    }
    if (impact < 0) continue;
    const [enemy, friendly] = predictedDamage(state, x, impact, team, blast);
    value += 3 * enemy - 6 * friendly;
  }
  return value;
}

/**
 * Deterministic CPU opponent (ENGINE_SPEC §9). Weighs a bazooka grid, shotgun
 * rays, a whack and (with ammo) an air strike, then adds aiming noise from
 * `state.rngState`, exactly like the Cairo implementation.
 */
export function chooseCpuAction(state: GameState): TurnAction {
  const me = state.moles[state.activeMole];
  const skip: TurnAction = {
    moves: [],
    weapon: WeaponId.Skip,
    facing: 1,
    aim: 0,
    power: 0,
    fuse: 3,
    targetX: 0,
    targetY: 0,
  };
  if (!me) return skip;
  let target = -1;
  let best = Number.MAX_SAFE_INTEGER;
  for (let j = 0; j < state.moles.length; j += 1) {
    const o = state.moles[j];
    if (!o?.alive || o.team === me.team) continue;
    const d = Math.abs(o.x - me.x);
    if (d < best) {
      best = d;
      target = j;
    }
  }
  const t = state.moles[target];
  if (!t) return skip;
  const facing: 1 | -1 = t.x >= me.x ? 1 : -1;
  const rng = new Rng(state.rngState);
  const ammo = state.teams[me.team]?.ammo ?? [];
  const fancied = AI_WHIMS[rng.range(AI_WHIMS.length)] ?? WeaponId.Bazooka;
  // Out of the fancied weapon? Settle for a grenade.
  const whim = (ammo[fancied] ?? 0) > 0 ? fancied : WeaponId.Grenade;
  const bonus = (id: WeaponId, value: number): number =>
    id === whim && value >= 0 ? value + AI_WHIM_BONUS : value;

  // 1. Bazooka grid.
  const bazooka = blastOf(WeaponId.Bazooka);
  let bestValue = Number.MIN_SAFE_INTEGER;
  let bestDist = Number.MAX_SAFE_INTEGER;
  let bestAim = AI_ANGLES[0] ?? 45;
  let bestPower = AI_POWERS[0] ?? 50;
  for (const aim of AI_ANGLES) {
    for (const power of AI_POWERS) {
      const r = traceBazooka(state, state.activeMole, facing, aim, power);
      let value = 0;
      if (r.hit) {
        const [enemy, friendly] = predictedDamage(state, r.x, r.y, me.team, bazooka);
        value = 3 * enemy - 6 * friendly;
      }
      const dx = r.x - t.x;
      const dy = r.y - (t.y - 2 * SUB);
      const dist = isqrt(dx * dx + dy * dy);
      if (value > bestValue || (value === bestValue && dist < bestDist)) {
        bestValue = value;
        bestDist = dist;
        bestAim = aim;
        bestPower = power;
      }
    }
  }
  bestValue = bonus(WeaponId.Bazooka, bestValue);
  let weapon = WeaponId.Bazooka;

  // 2. Lobbed grenades and cluster bombs (no wind; they bounce until the fuse).
  // Each keeps its own best throw (value, then closeness to the target).
  const grenadeBlast = blastOf(WeaponId.Grenade);
  const hasCluster = (ammo[WeaponId.Cluster] ?? 0) > 0;
  const lob = [
    { id: WeaponId.Grenade, blast: grenadeBlast, value: Number.MIN_SAFE_INTEGER, dist: 0, aim: 0, power: 0 },
    { id: WeaponId.Cluster, blast: AI_CLUSTER_SPREAD, value: Number.MIN_SAFE_INTEGER, dist: 0, aim: 0, power: 0 },
  ];
  for (const aim of AI_LOB_ANGLES) {
    for (const power of AI_LOB_POWERS) {
      const at = traceLob(state, state.activeMole, facing, aim, power, AI_LOB_FUSE * TICKS_PER_SECOND);
      if (!at) continue;
      const dx = at.x - t.x;
      const dy = at.y - (t.y - 2 * SUB);
      const dist = isqrt(dx * dx + dy * dy);
      for (const c of lob) {
        const [enemy, friendly] = predictedDamage(state, at.x, at.y, me.team, c.blast);
        const value = 3 * enemy - 6 * friendly;
        if (value > c.value || (value === c.value && dist < c.dist)) {
          c.value = value;
          c.dist = dist;
          c.aim = aim;
          c.power = power;
        }
      }
    }
  }
  for (const c of lob) {
    if (c.id === WeaponId.Cluster && !hasCluster) continue;
    if (c.value === Number.MIN_SAFE_INTEGER) continue;
    const value = bonus(c.id, c.value);
    if (value > bestValue) {
      bestValue = value;
      bestAim = c.aim;
      bestPower = c.power;
      weapon = c.id;
    }
  }

  // 3. Shotgun rays (no wind, no arc).
  const shotgunBlast = blastOf(WeaponId.Shotgun);
  for (const aim of AI_SHOTGUN_ANGLES) {
    const hit = traceShotgun(state, state.activeMole, facing, aim);
    if (!hit) continue;
    const [enemy, friendly] = predictedDamage(state, hit.x, hit.y, me.team, shotgunBlast);
    const raw = AI_SHOTGUN_WEIGHT * enemy - 6 * friendly;
    const value = raw > 0 ? bonus(WeaponId.Shotgun, raw) : raw;
    if (value > bestValue) {
      bestValue = value;
      bestAim = aim;
      weapon = WeaponId.Shotgun;
    }
  }

  // 4. Whack an adjacent enemy.
  const whack = whackValue(state, state.activeMole, facing);
  if (whack > bestValue) {
    bestValue = whack;
    weapon = WeaponId.Whack;
  }

  // 5. Air strike on the target's column, when it is worth the ammo.
  const tx = cellOf(t.x);
  if ((ammo[WeaponId.AirStrike] ?? 0) > 0) {
    const strike = airStrikeValue(state, tx, me.team) - AI_AIRSTRIKE_COST;
    if (strike > bestValue) {
      bestValue = strike;
      weapon = WeaponId.AirStrike;
    }
  }

  const [ea, ep] = AI_NOISE[state.config.difficulty];
  const aimNoise = rng.range(2 * ea + 1) - ea;
  const powerNoise = rng.range(2 * ep + 1) - ep;
  state.rngState = rng.state;
  switch (weapon) {
    case WeaponId.Shotgun:
      return { ...skip, weapon, facing, aim: clamp(bestAim + aimNoise, -90, 90), power: 100 };
    case WeaponId.Grenade:
    case WeaponId.Cluster:
      return {
        ...skip,
        weapon,
        facing,
        aim: clamp(bestAim + aimNoise, -90, 90),
        power: clamp(bestPower + powerNoise, 10, 100),
        fuse: AI_LOB_FUSE,
      };
    case WeaponId.Whack:
      return { ...skip, weapon, facing, aim: AI_WHACK_AIM, power: 100 };
    case WeaponId.AirStrike:
      return { ...skip, weapon, facing, power: 100, targetX: clamp(tx + powerNoise, 0, W - 1) };
    default:
      return {
        ...skip,
        weapon: WeaponId.Bazooka,
        facing,
        aim: clamp(bestAim + aimNoise, -90, 90),
        power: clamp(bestPower + powerNoise, 10, 100),
      };
  }
}
