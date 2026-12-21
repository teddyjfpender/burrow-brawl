import type { GameState } from './types.js';

/** Compact fingerprint of a state, used by the cross-implementation vectors. */
export interface StateDigest {
  readonly terrainChecksum: bigint;
  readonly moles: readonly (readonly [x: number, y: number, hp: number, alive: boolean])[];
  readonly wind: number;
  readonly rngState: bigint;
  readonly turn: number;
  readonly currentTeam: number;
  readonly activeMole: number;
  readonly damage: readonly number[];
  readonly status: number;
  readonly winner: number;
}

const CHECKSUM_MOD = 1000003n;

/** `Σ (i + 1) · (word_i mod 1000003)` over the 256 terrain words. */
export function terrainChecksum(words: readonly bigint[]): bigint {
  let acc = 0n;
  words.forEach((w, i) => {
    acc += BigInt(i + 1) * (w % CHECKSUM_MOD);
  });
  return acc;
}

export function stateDigest(state: GameState): StateDigest {
  return {
    terrainChecksum: terrainChecksum(state.terrain.toWords()),
    moles: state.moles.map((m) => [m.x, m.y, m.hp, m.alive] as const),
    wind: state.wind,
    rngState: state.rngState,
    turn: state.turn,
    currentTeam: state.currentTeam,
    activeMole: state.activeMole,
    damage: state.teams.map((t) => t.damageDealt),
    status: state.status,
    winner: state.winner,
  };
}
