import { MoveKind, type Move, type TurnAction } from './types.js';
import { WeaponId } from './weapons.js';

/** Calldata-shaped turn action (all unsigned). Mirrors the Cairo `TurnAction`. */
export interface EncodedTurnAction {
  readonly moves: readonly { readonly kind: number; readonly count: number }[];
  readonly weapon: number;
  /** 0 = left, 1 = right */
  readonly facing: number;
  /** aim + 90, in [0, 180] */
  readonly aim: number;
  readonly power: number;
  readonly fuse: number;
  readonly targetX: number;
  readonly targetY: number;
}

export function encodeTurnAction(a: TurnAction): EncodedTurnAction {
  return {
    moves: a.moves.map((m) => ({ kind: m.kind, count: m.count })),
    weapon: a.weapon,
    facing: a.facing === 1 ? 1 : 0,
    aim: a.aim + 90,
    power: a.power,
    fuse: a.fuse,
    targetX: a.targetX,
    targetY: a.targetY,
  };
}

/** Validates a wire integer as a member of the numeric enum `values`. */
export function toEnum<E extends number>(
  values: Record<string, string | E>,
  v: number,
  what: string,
): E {
  for (const x of Object.values(values)) if (typeof x === 'number' && x === v) return x;
  throw new RangeError(`invalid ${what}: ${String(v)}`);
}

export function decodeTurnAction(e: EncodedTurnAction): TurnAction {
  return {
    moves: e.moves.map((m) => ({ kind: toEnum(MoveKind, m.kind, 'move kind'), count: m.count })),
    weapon: toEnum(WeaponId, e.weapon, 'weapon'),
    facing: e.facing === 1 ? 1 : -1,
    aim: e.aim - 90,
    power: e.power,
    fuse: e.fuse,
    targetX: e.targetX,
    targetY: e.targetY,
  };
}

/**
 * Merges consecutive walk steps in the same direction and drops facing
 * changes made redundant by a following walk. Produces the minimal move list
 * with identical simulation semantics.
 */
export function compressMoves(units: readonly MoveKind[]): Move[] {
  const out: Move[] = [];
  for (const kind of units) {
    const last = out[out.length - 1];
    const isWalk = kind === MoveKind.WalkLeft || kind === MoveKind.WalkRight;
    if (isWalk && last?.kind === kind) {
      out[out.length - 1] = { kind, count: last.count + 1 };
      continue;
    }
    const lastIsFace = last?.kind === MoveKind.FaceLeft || last?.kind === MoveKind.FaceRight;
    const isFace = kind === MoveKind.FaceLeft || kind === MoveKind.FaceRight;
    if (lastIsFace && (isWalk || isFace)) out.pop();
    out.push({ kind, count: 1 });
  }
  return out;
}
