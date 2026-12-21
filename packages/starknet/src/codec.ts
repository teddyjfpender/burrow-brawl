import {
  Difficulty,
  MatchMode,
  MatchStatus,
  MoveKind,
  Terrain,
  WEAPON_COUNT,
  WeaponId,
  encodeTurnAction,
  toEnum,
  type GameState,
  type Mole,
  type PlayedTurn,
  type TeamState,
  type TurnAction,
} from '@burrow-brawl/engine';

/** Values as returned by starknet.js' ABI parser (numbers arrive as bigint). */
type Num = bigint | number | string;

export function toBig(v: unknown): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return BigInt(v);
  if (typeof v === 'string') return BigInt(v);
  if (typeof v === 'boolean') return v ? 1n : 0n;
  throw new TypeError(`expected a number, got ${typeof v}`);
}

export function toNum(v: unknown): number {
  const b = toBig(v);
  if (b > BigInt(Number.MAX_SAFE_INTEGER) || b < -BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`value ${b} exceeds the safe integer range`);
  }
  return Number(b);
}

export function toHex(v: unknown): string {
  return `0x${toBig(v).toString(16)}`;
}

export function toBool(v: unknown): boolean {
  return typeof v === 'boolean' ? v : toBig(v) !== 0n;
}

/** Decodes a felt252 short string (Cairo `'text'` literal). */
export function decodeShortString(v: unknown): string {
  let n = toBig(v);
  let out = '';
  while (n > 0n) {
    out = String.fromCharCode(Number(n & 0xffn)) + out;
    n >>= 8n;
  }
  return out;
}

/** Encodes text (≤ 31 ASCII chars) as a felt252 short string. */
export function encodeShortString(text: string): bigint {
  const clean = text.replace(/[^\x20-\x7e]/g, '').slice(0, 31);
  let n = 0n;
  for (const ch of clean) n = (n << 8n) | BigInt(ch.charCodeAt(0));
  return n;
}

// ---------------------------------------------------------------- ABI shapes

export interface RawMatchInfo {
  readonly mode: Num;
  readonly status: Num;
  readonly winner: Num;
  readonly settings_id: Num;
  readonly moles_per_team: Num;
  readonly difficulty: Num;
  readonly turn: Num;
  readonly current_team: Num;
  readonly active_mole: Num;
  readonly wind_offset: Num;
  readonly seed: Num;
  readonly rng: Num;
  readonly token0: Num;
  readonly token1: Num;
  readonly player0: Num;
  readonly player1: Num;
  readonly escrow: Num;
  readonly created_at: Num;
  readonly last_action_at: Num;
}

export interface RawTeam {
  readonly ammo: Num;
  readonly next_mole: Num;
  readonly damage_dealt: Num;
}

export interface RawMole {
  readonly team: Num;
  readonly x: Num;
  readonly y: Num;
  readonly vx: Num;
  readonly vy: Num;
  readonly hp: Num;
  readonly alive: boolean | Num;
  readonly grounded: boolean | Num;
  readonly facing: Num;
}

export interface RawSnapshot {
  readonly info: RawMatchInfo;
  readonly team0: RawTeam;
  readonly team1: RawTeam;
  readonly moles: readonly RawMole[];
  readonly terrain: readonly Num[];
}

export interface RawTurnRecord {
  readonly team: Num;
  readonly mole: Num;
  readonly weapon: Num;
  readonly facing: Num;
  readonly aim: Num;
  readonly power: Num;
  readonly fuse: Num;
  readonly target_x: Num;
  readonly target_y: Num;
  readonly move_count: Num;
  readonly moves_packed: Num;
}

/** Contract-level match status (superset of the engine status). */
export enum ChainMatchStatus {
  Open = 0,
  Active = 1,
  Finished = 2,
  Cancelled = 3,
}

export interface MatchInfo {
  readonly mode: MatchMode;
  readonly status: ChainMatchStatus;
  readonly winner: number;
  readonly settingsId: number;
  readonly molesPerTeam: number;
  readonly difficulty: Difficulty;
  readonly turn: number;
  readonly currentTeam: number;
  readonly activeMole: number;
  readonly wind: number;
  readonly seed: bigint;
  readonly rng: bigint;
  readonly token0: string;
  readonly token1: string;
  readonly player0: string;
  readonly player1: string;
  readonly escrow: string;
  readonly createdAt: number;
  readonly lastActionAt: number;
}

export function decodeMatchInfo(r: RawMatchInfo): MatchInfo {
  return {
    mode: toEnum(MatchMode, toNum(r.mode), 'mode'),
    status: toEnum(ChainMatchStatus, toNum(r.status), 'status'),
    winner: toNum(r.winner),
    settingsId: toNum(r.settings_id),
    molesPerTeam: toNum(r.moles_per_team),
    difficulty: toEnum(Difficulty, toNum(r.difficulty), 'difficulty'),
    turn: toNum(r.turn),
    currentTeam: toNum(r.current_team),
    activeMole: toNum(r.active_mole),
    wind: toNum(r.wind_offset) - 20,
    seed: toBig(r.seed),
    rng: toBig(r.rng),
    token0: toHex(r.token0),
    token1: toHex(r.token1),
    player0: toHex(r.player0),
    player1: toHex(r.player1),
    escrow: toHex(r.escrow),
    createdAt: toNum(r.created_at),
    lastActionAt: toNum(r.last_action_at),
  };
}

/** Unpacks the per-weapon ammo bytes (byte `w` = weapon `w`). */
export function unpackAmmo(packed: Num): number[] {
  let v = toBig(packed);
  const out: number[] = [];
  for (let w = 0; w < WEAPON_COUNT; w += 1) {
    out.push(Number(v & 0xffn));
    v >>= 8n;
  }
  return out;
}

export function packAmmo(ammo: readonly number[]): bigint {
  let v = 0n;
  for (let w = ammo.length - 1; w >= 0; w -= 1) v = (v << 8n) | BigInt(ammo[w] ?? 0);
  return v;
}

function decodeTeam(r: RawTeam): TeamState {
  return {
    ammo: unpackAmmo(r.ammo),
    nextMole: toNum(r.next_mole),
    damageDealt: toNum(r.damage_dealt),
  };
}

function decodeMole(r: RawMole, id: number): Mole {
  return {
    id,
    team: toNum(r.team),
    x: toNum(r.x),
    y: toNum(r.y),
    vx: toNum(r.vx),
    vy: toNum(r.vy),
    hp: toNum(r.hp),
    alive: toBool(r.alive),
    grounded: toBool(r.grounded),
    facing: toNum(r.facing) >= 0 ? 1 : -1,
  };
}

/**
 * Rebuilds the full engine state from an on-chain snapshot. Returns `null`
 * for an open duel (no battlefield yet).
 */
export function snapshotToState(s: RawSnapshot): GameState | null {
  const info = decodeMatchInfo(s.info);
  if (s.terrain.length === 0) return null;
  return {
    config: { mode: info.mode, molesPerTeam: info.molesPerTeam, difficulty: info.difficulty },
    terrain: Terrain.fromWords(s.terrain.map(toBig)),
    moles: s.moles.map(decodeMole),
    teams: [decodeTeam(s.team0), decodeTeam(s.team1)],
    turn: info.turn,
    currentTeam: info.currentTeam,
    activeMole: info.activeMole,
    wind: info.wind,
    rngState: info.rng,
    status: info.status === ChainMatchStatus.Active ? MatchStatus.Active : MatchStatus.Finished,
    winner: info.winner,
  };
}

/** Unpacks moves stored 16 bits each (`kind | count << 8`), first move lowest. */
export function unpackMoves(packed: Num, count: number): { kind: MoveKind; count: number }[] {
  let v = toBig(packed);
  const out: { kind: MoveKind; count: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const chunk = Number(v & 0xffffn);
    out.push({ kind: toEnum(MoveKind, chunk & 0xff, 'move kind'), count: chunk >> 8 });
    v >>= 16n;
  }
  return out;
}

export function packMoves(moves: readonly { kind: number; count: number }[]): bigint {
  let v = 0n;
  for (let i = moves.length - 1; i >= 0; i -= 1) {
    const m = moves[i];
    if (m) v = (v << 16n) | BigInt(m.kind + 256 * m.count);
  }
  return v;
}

export function decodeTurnRecord(turn: number, r: RawTurnRecord): PlayedTurn {
  const action: TurnAction = {
    moves: unpackMoves(r.moves_packed, toNum(r.move_count)),
    weapon: toEnum(WeaponId, toNum(r.weapon), 'weapon'),
    facing: toNum(r.facing) === 1 ? 1 : -1,
    aim: toNum(r.aim) - 90,
    power: toNum(r.power),
    fuse: toNum(r.fuse),
    targetX: toNum(r.target_x),
    targetY: toNum(r.target_y),
  };
  return { turn, team: toNum(r.team), mole: toNum(r.mole), action };
}

/** Calldata object for `play_turn(match_id, action)` as the ABI expects it. */
export function actionCalldata(action: TurnAction): Record<string, unknown> {
  const e = encodeTurnAction(action);
  return {
    moves: e.moves.map((m) => ({ kind: m.kind, count: m.count })),
    weapon: e.weapon,
    facing: e.facing,
    aim: e.aim,
    power: e.power,
    fuse: e.fuse,
    target_x: e.targetX,
    target_y: e.targetY,
  };
}

/** Flat felt calldata for a `TurnAction` (Cairo Serde order). */
export function actionFelts(action: TurnAction): bigint[] {
  const e = encodeTurnAction(action);
  const out: bigint[] = [BigInt(e.moves.length)];
  for (const m of e.moves) out.push(BigInt(m.kind), BigInt(m.count));
  out.push(
    BigInt(e.weapon),
    BigInt(e.facing),
    BigInt(e.aim),
    BigInt(e.power),
    BigInt(e.fuse),
    BigInt(e.targetX),
    BigInt(e.targetY),
  );
  return out;
}

export { MatchMode };
