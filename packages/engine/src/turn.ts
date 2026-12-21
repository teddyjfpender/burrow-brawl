import {
  H,
  MAX_JUMPS,
  MAX_MOVES,
  MAX_WALK_STEPS,
  MOLE_HIT_HALF_WIDTH,
  SETTLE_MAX_TICKS,
  SUB,
  TICKS_PER_SECOND,
  W,
  WATER_ROW,
} from './constants.js';
import { endTurn } from './match.js';
import { aimDirection, cellOf, clamp, cosDeg, launchVelocity, sinDeg } from './math.js';
import {
  MatchStatus,
  MoveKind,
  type GameState,
  type Move,
  type SimEvent,
  type TurnAction,
} from './types.js';
import {
  AIRSTRIKE_MISSILES,
  AIRSTRIKE_VX,
  AIRSTRIKE_VY,
  BURROW_DAMAGE,
  BURROW_LENGTH,
  BURROW_PUSH_VX,
  BURROW_PUSH_VY,
  DYNAMITE_FUSE_SECONDS,
  DYNAMITE_VX,
  INFINITE_AMMO,
  SHOTGUN_RANGE,
  WEAPON_COUNT,
  WEAPONS,
  WHACK_DAMAGE,
  WHACK_FORCE,
  WeaponId,
} from './weapons.js';
import { compressMoves as compressMovesLocal } from './codec.js';
import { World } from './world.js';

export class InvalidActionError extends Error {
  override readonly name = 'InvalidActionError';
}

function isInt(v: number, lo: number, hi: number): boolean {
  return Number.isInteger(v) && v >= lo && v <= hi;
}

/** Returns `null` when the action is legal for the current state, else a reason. */
export function validateAction(state: GameState, action: TurnAction): string | null {
  if (state.status !== MatchStatus.Active) return 'match is not active';
  if (action.moves.length > MAX_MOVES) return `at most ${MAX_MOVES} moves`;
  let walk = 0;
  let jumps = 0;
  for (const m of action.moves) {
    if (!isInt(m.kind, 0, 5)) return 'bad move kind';
    if (m.kind === MoveKind.WalkLeft || m.kind === MoveKind.WalkRight) {
      if (!isInt(m.count, 1, MAX_WALK_STEPS)) return 'bad walk count';
      walk += m.count;
    } else if (m.kind === MoveKind.Jump || m.kind === MoveKind.Backflip) {
      jumps += 1;
    }
  }
  if (walk > MAX_WALK_STEPS) return `at most ${MAX_WALK_STEPS} walk steps`;
  if (jumps > MAX_JUMPS) return `at most ${MAX_JUMPS} jumps`;
  if (!isInt(action.weapon, 0, WEAPON_COUNT - 1)) return 'bad weapon';
  const ammo = state.teams[state.currentTeam]?.ammo[action.weapon] ?? 0;
  if (ammo === 0) return 'out of ammo';
  // Untrusted input: the type says ±1 but decoded data may not.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (action.facing !== 1 && action.facing !== -1) return 'bad facing';
  if (!isInt(action.aim, -90, 90)) return 'bad aim';
  if (!isInt(action.power, 0, 100)) return 'bad power';
  if (!isInt(action.fuse, 1, 5)) return 'bad fuse';
  if (!isInt(action.targetX, 0, W - 1) || !isInt(action.targetY, 0, H - 1)) return 'bad target';
  return null;
}

export type TurnPhase = 'move' | 'fire' | 'settle' | 'end' | 'done';

/** Expands moves into single-step units (walk counts unrolled). */
function unroll(moves: readonly Move[]): MoveKind[] {
  const out: MoveKind[] = [];
  for (const m of moves) {
    const n = m.kind === MoveKind.WalkLeft || m.kind === MoveKind.WalkRight ? m.count : 1;
    for (let i = 0; i < n; i += 1) out.push(m.kind);
  }
  return out;
}

/**
 * Applies a single movement unit to the active mole. Shared by the turn
 * runner and the interactive client so that live movement and on-chain
 * replay are identical. Returns `false` if the turn must end (mole died or
 * took fall damage).
 */
export function applyMoveUnit(world: World, kind: MoveKind, onTick?: () => void): boolean {
  const state = world.state;
  const i = state.activeMole;
  const m = world.mole(i);
  if (!m.alive) return false;
  world.creditTeam = -1;
  world.watchMole = i;
  switch (kind) {
    case MoveKind.WalkLeft:
    case MoveKind.WalkRight:
      world.walkStep(i, kind === MoveKind.WalkLeft ? -1 : 1);
      break;
    case MoveKind.Jump:
    case MoveKind.Backflip:
      world.jump(i, kind === MoveKind.Backflip);
      break;
    case MoveKind.FaceLeft:
      m.facing = -1;
      break;
    case MoveKind.FaceRight:
      m.facing = 1;
      break;
  }
  world.settleMole(i, SETTLE_MAX_TICKS, onTick);
  // settleMole may have killed the mole: re-read it.
  return world.mole(i).alive && !world.watchedFallDamage;
}

/**
 * Executes the weapon of `action` for the active mole (ENGINE_SPEC §7).
 * Projectiles are spawned into `world`; instant weapons resolve immediately.
 */
export function fireWeapon(world: World, action: TurnAction): void {
  const state = world.state;
  const i = state.activeMole;
  const m = world.mole(i);
  const team = state.teams[state.currentTeam];
  if (!team) throw new RangeError('bad current team');
  const f = action.facing;
  m.facing = f;
  world.creditTeam = state.currentTeam;
  world.watchMole = -1;
  const ammo = team.ammo[action.weapon] ?? 0;
  if (ammo !== INFINITE_AMMO) team.ammo[action.weapon] = ammo - 1;
  world.emit({ type: 'fire', weapon: action.weapon, mole: i });

  const dir = aimDirection(f, action.aim);
  const cx = m.x;
  const cy = m.y - 2 * SUB;
  switch (action.weapon) {
    case WeaponId.Bazooka:
    case WeaponId.Grenade:
    case WeaponId.Cluster: {
      const v = launchVelocity(f, action.aim, action.power);
      world.spawn({
        kind:
          action.weapon === WeaponId.Bazooka
            ? 'bazooka'
            : action.weapon === WeaponId.Grenade
              ? 'grenade'
              : 'cluster',
        x: cx + dir.x * 3,
        y: cy + dir.y * 3,
        vx: v.x,
        vy: v.y,
        fuse: action.weapon === WeaponId.Bazooka ? 0 : action.fuse * TICKS_PER_SECOND,
        owner: i,
      });
      break;
    }
    case WeaponId.Shotgun:
      shotgun(world, i, cx, cy, dir.x, dir.y);
      break;
    case WeaponId.Dynamite:
      world.spawn({
        kind: 'dynamite',
        x: m.x,
        y: m.y - SUB,
        vx: f * DYNAMITE_VX,
        vy: 0,
        fuse: DYNAMITE_FUSE_SECONDS * TICKS_PER_SECOND,
        owner: i,
      });
      break;
    case WeaponId.AirStrike:
      for (let k = 0; k < AIRSTRIKE_MISSILES; k += 1) {
        world.spawn({
          kind: 'missile',
          x: action.targetX * SUB + SUB / 2 + (k - 2) * 3 * SUB,
          y: -2 * SUB,
          vx: f * AIRSTRIKE_VX,
          vy: AIRSTRIKE_VY,
          fuse: 0,
          owner: -1,
        });
      }
      break;
    case WeaponId.Whack:
      whack(world, i, f, action.aim);
      break;
    case WeaponId.Burrow:
      burrow(world, i, f);
      break;
    case WeaponId.Teleport:
      teleport(world, i, action.targetX, action.targetY);
      break;
    case WeaponId.Skip:
      break;
  }
}

function shotgun(
  world: World,
  shooter: number,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
): void {
  const moles = world.state.moles;
  const blast = WEAPONS[WeaponId.Shotgun]?.blast;
  if (!blast) return;
  let ex = sx;
  let ey = sy;
  for (let k = 1; k <= SHOTGUN_RANGE; k += 1) {
    const px = sx + dx * k;
    const py = sy + dy * k;
    ex = px;
    ey = py;
    if (px < 0 || px >= W * SUB || py < 0 || cellOf(py) >= WATER_ROW) break;
    let hit = false;
    for (let j = 0; j < moles.length; j += 1) {
      const m = moles[j];
      if (!m?.alive || j === shooter) continue;
      if (Math.abs(px - m.x) <= MOLE_HIT_HALF_WIDTH && py >= m.y - 4 * SUB && py <= m.y) {
        hit = true;
        break;
      }
    }
    if (hit || world.state.terrain.solid(cellOf(px), cellOf(py))) {
      world.emit({ type: 'hitscan', x0: sx, y0: sy, x1: px, y1: py });
      world.explode(px, py, blast, false);
      return;
    }
  }
  world.emit({ type: 'hitscan', x0: sx, y0: sy, x1: ex, y1: ey });
}

function whack(world: World, attacker: number, f: 1 | -1, aim: number): void {
  const m = world.mole(attacker);
  const tx = m.x + f * 2 * SUB;
  const ty = m.y - 2 * SUB;
  const reach2 = ((5 * SUB) / 2) ** 2;
  const a = Math.abs(aim);
  const sgn = aim < 0 ? -1 : aim > 0 ? 1 : 0;
  const vx = f * Math.floor((cosDeg(a) * WHACK_FORCE) / SUB);
  const vy = -sgn * Math.floor((sinDeg(a) * WHACK_FORCE) / SUB);
  world.emit({ type: 'whack', mole: attacker });
  const moles = world.state.moles;
  for (let j = 0; j < moles.length; j += 1) {
    const o = moles[j];
    if (!o?.alive || j === attacker) continue;
    const dx = o.x - tx;
    const dy = o.y - 2 * SUB - ty;
    if (dx * dx + dy * dy <= reach2) {
      o.vx = vx;
      o.vy = vy;
      o.grounded = false;
      world.damageMole(j, WHACK_DAMAGE);
    }
  }
}

function burrow(world: World, digger: number, f: 1 | -1): void {
  const m = world.mole(digger);
  const cx = cellOf(m.x);
  const gy = cellOf(m.y);
  const x0 = f === 1 ? cx + 1 : cx - BURROW_LENGTH;
  const x1 = f === 1 ? cx + BURROW_LENGTH : cx - 1;
  world.state.terrain.carveRect({ x0, x1, y0: gy - 5, y1: gy - 1 });
  world.emit({ type: 'burrow', mole: digger, x0, x1 });
  const moles = world.state.moles;
  for (let j = 0; j < moles.length; j += 1) {
    const o = moles[j];
    if (!o?.alive || j === digger) continue;
    const oc = cellOf(o.x);
    const orow = cellOf(o.y - 2 * SUB);
    if (oc >= x0 && oc <= x1 && orow >= gy - 5 && orow <= gy - 1) {
      o.vx = f * BURROW_PUSH_VX;
      o.vy = -BURROW_PUSH_VY;
      o.grounded = false;
      world.damageMole(j, BURROW_DAMAGE);
    }
  }
  m.x = clamp(cx + f * BURROW_LENGTH, 0, W - 1) * SUB + SUB / 2;
  m.vx = 0;
  m.vy = 0;
  m.grounded = false;
}

function teleport(world: World, i: number, tx: number, ty: number): void {
  const m = world.mole(i);
  const ok = tx >= 0 && tx < W && ty >= 0 && ty < WATER_ROW && world.state.terrain.bodyFree(tx, ty);
  if (ok) {
    m.x = tx * SUB + SUB / 2;
    m.y = ty * SUB;
    m.vx = 0;
    m.vy = 0;
    m.grounded = false;
  }
  world.emit({ type: 'teleport', mole: i, ok });
}

export interface TurnRunnerOptions {
  readonly onEvent?: (e: SimEvent) => void;
}

/**
 * Resolves one turn incrementally so a renderer can animate each tick.
 * `step()` advances one unit (a walk step, a physics tick, or a phase change).
 */
export class TurnRunner {
  readonly world: World;
  readonly action: TurnAction;
  phase: TurnPhase = 'move';
  ticks = 0;
  private readonly units: MoveKind[];
  private unit = 0;
  private airborneTicks = 0;

  constructor(state: GameState, action: TurnAction, options: TurnRunnerOptions = {}) {
    const reason = validateAction(state, action);
    if (reason) throw new InvalidActionError(reason);
    this.world = new World(state, options.onEvent);
    this.action = action;
    this.units = unroll(action.moves);
  }

  get state(): GameState {
    return this.world.state;
  }

  get done(): boolean {
    return this.phase === 'done';
  }

  step(): void {
    switch (this.phase) {
      case 'move':
        this.stepMove();
        return;
      case 'fire':
        fireWeapon(this.world, this.action);
        this.phase = 'settle';
        return;
      case 'settle':
        this.world.tick();
        this.ticks += 1;
        if (this.world.settled() || this.ticks >= SETTLE_MAX_TICKS) {
          this.world.projectiles = [];
          this.phase = 'end';
        }
        return;
      case 'end':
        endTurn(this.state);
        this.phase = 'done';
        return;
      case 'done':
        return;
    }
  }

  private stepMove(): void {
    const w = this.world;
    const i = this.state.activeMole;
    const m = w.mole(i);
    if (m.alive && !m.grounded && this.airborneTicks < SETTLE_MAX_TICKS) {
      w.moleTick(i);
      this.airborneTicks += 1;
      return;
    }
    this.airborneTicks = 0;
    if (!m.alive || w.watchedFallDamage) {
      this.phase = 'end';
      return;
    }
    const kind = this.units[this.unit];
    if (kind === undefined) {
      this.phase = 'fire';
      return;
    }
    this.unit += 1;
    w.creditTeam = -1;
    w.watchMole = i;
    switch (kind) {
      case MoveKind.WalkLeft:
      case MoveKind.WalkRight:
        w.walkStep(i, kind === MoveKind.WalkLeft ? -1 : 1);
        break;
      case MoveKind.Jump:
      case MoveKind.Backflip:
        w.jump(i, kind === MoveKind.Backflip);
        break;
      case MoveKind.FaceLeft:
        m.facing = -1;
        break;
      case MoveKind.FaceRight:
        m.facing = 1;
        break;
    }
  }

  runToEnd(): GameState {
    while (!this.done) this.step();
    return this.state;
  }
}

/** Resolves a full turn synchronously, mutating `state`. */
export function resolveTurn(
  state: GameState,
  action: TurnAction,
  onEvent?: (e: SimEvent) => void,
): GameState {
  return new TurnRunner(state, action, onEvent ? { onEvent } : {}).runToEnd();
}

/**
 * Interactive movement for the local player. Mirrors {@link TurnRunner}'s
 * move phase exactly (one unit or one airborne tick per `step()`), so the
 * recorded {@link MovePlanner.moves} replay to the same state on chain.
 */
export class MovePlanner {
  readonly world: World;
  private readonly units: MoveKind[] = [];
  private readonly queue: MoveKind[] = [];
  private airborneTicks = 0;
  private ended = false;

  /** `state` is mutated; pass a clone of the authoritative state. */
  constructor(state: GameState, onEvent?: (e: SimEvent) => void) {
    this.world = new World(state, onEvent);
  }

  get state(): GameState {
    return this.world.state;
  }

  /** True once the mole died or took fall damage: the turn must end. */
  get turnLost(): boolean {
    return this.ended;
  }

  /** True while a queued unit or an airborne tick is pending. */
  get busy(): boolean {
    const m = this.world.mole(this.state.activeMole);
    return this.queue.length > 0 || (m.alive && !m.grounded);
  }

  get moves(): Move[] {
    return compressMovesLocal(this.units);
  }

  /** Whether `kind` may still be added within the per-turn limits. */
  canPush(kind: MoveKind): boolean {
    if (this.ended) return false;
    const probe: TurnAction = {
      moves: compressMovesLocal([...this.units, ...this.queue, kind]),
      weapon: WeaponId.Skip,
      facing: 1,
      aim: 0,
      power: 0,
      fuse: 3,
      targetX: 0,
      targetY: 0,
    };
    return validateAction(this.state, probe) === null;
  }

  push(kind: MoveKind): boolean {
    if (!this.canPush(kind)) return false;
    this.queue.push(kind);
    return true;
  }

  step(): void {
    if (this.ended) return;
    const w = this.world;
    const i = this.state.activeMole;
    const m = w.mole(i);
    if (m.alive && !m.grounded && this.airborneTicks < SETTLE_MAX_TICKS) {
      w.moleTick(i);
      this.airborneTicks += 1;
      return;
    }
    this.airborneTicks = 0;
    if (!m.alive || w.watchedFallDamage) {
      this.ended = true;
      this.queue.length = 0;
      return;
    }
    const kind = this.queue.shift();
    if (kind === undefined) return;
    this.units.push(kind);
    w.creditTeam = -1;
    w.watchMole = i;
    switch (kind) {
      case MoveKind.WalkLeft:
      case MoveKind.WalkRight:
        w.walkStep(i, kind === MoveKind.WalkLeft ? -1 : 1);
        break;
      case MoveKind.Jump:
      case MoveKind.Backflip:
        w.jump(i, kind === MoveKind.Backflip);
        break;
      case MoveKind.FaceLeft:
        m.facing = -1;
        break;
      case MoveKind.FaceRight:
        m.facing = 1;
        break;
    }
  }
}
