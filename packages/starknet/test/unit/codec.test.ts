import { MoveKind, WeaponId, createMatch, Difficulty, MatchMode } from '@burrow-brawl/engine';
import { describe, expect, it } from 'vitest';
import {
  actionFelts,
  decodeShortString,
  decodeTurnRecord,
  encodeShortString,
  packAmmo,
  packMoves,
  snapshotToState,
  unpackAmmo,
  unpackMoves,
  type RawSnapshot,
} from '../../src/codec.js';
import { toByteArray } from '../../src/deploy.js';
import { parseDeployment } from '../../src/deployment.js';

describe('codec', () => {
  it('round-trips short strings', () => {
    expect(decodeShortString(encodeShortString('Digger'))).toBe('Digger');
    expect(encodeShortString('a'.repeat(40)).toString(16).length).toBe(62);
  });

  it('round-trips ammo and moves', () => {
    const ammo = [255, 255, 3, 255, 2, 1, 255, 3, 2, 255];
    expect(unpackAmmo(packAmmo(ammo))).toEqual(ammo);
    const moves = [
      { kind: MoveKind.WalkRight, count: 12 },
      { kind: MoveKind.Jump, count: 1 },
      { kind: MoveKind.FaceLeft, count: 1 },
    ];
    expect(unpackMoves(packMoves(moves), moves.length)).toEqual(moves);
  });

  it('serialises a TurnAction in Cairo Serde order', () => {
    const felts = actionFelts({
      moves: [{ kind: MoveKind.WalkLeft, count: 3 }],
      weapon: WeaponId.Grenade,
      facing: -1,
      aim: 45,
      power: 70,
      fuse: 3,
      targetX: 0,
      targetY: 0,
    });
    expect(felts).toEqual([1n, 0n, 3n, 1n, 0n, 135n, 70n, 3n, 0n, 0n]);
  });

  it('decodes a turn record', () => {
    const t = decodeTurnRecord(4, {
      team: 1,
      mole: 2,
      weapon: 0,
      facing: 1,
      aim: 120,
      power: 80,
      fuse: 0,
      target_x: 0,
      target_y: 0,
      move_count: 1,
      moves_packed: 1 + 256 * 5,
    });
    expect(t).toEqual({
      turn: 4,
      team: 1,
      mole: 2,
      action: {
        moves: [{ kind: 1, count: 5 }],
        weapon: 0,
        facing: 1,
        aim: 30,
        power: 80,
        fuse: 0,
        targetX: 0,
        targetY: 0,
      },
    });
  });

  it('rebuilds engine state from a snapshot', () => {
    const s = createMatch(42n, {
      mode: MatchMode.Solo,
      molesPerTeam: 2,
      difficulty: Difficulty.Normal,
    });
    const team = (i: number) => ({
      ammo: packAmmo(s.teams[i]!.ammo),
      next_mole: s.teams[i]!.nextMole,
      damage_dealt: 0,
    });
    const raw: RawSnapshot = {
      info: {
        mode: 0,
        status: 1,
        winner: 255,
        settings_id: 5,
        moles_per_team: 2,
        difficulty: 1,
        turn: s.turn,
        current_team: s.currentTeam,
        active_mole: s.activeMole,
        wind_offset: s.wind + 20,
        seed: 42,
        rng: s.rngState,
        token0: 1,
        token1: 0,
        player0: 7,
        player1: 0,
        escrow: 0,
        created_at: 0,
        last_action_at: 0,
      },
      team0: team(0),
      team1: team(1),
      moles: s.moles.map((m) => ({ ...m, alive: m.alive, grounded: m.grounded })),
      terrain: s.terrain.toWords(),
    };
    const back = snapshotToState(raw);
    expect(back?.terrain.toWords()).toEqual(s.terrain.toWords());
    expect(back?.moles).toEqual(s.moles);
    expect(back?.wind).toBe(s.wind);
    expect(back?.rngState).toBe(s.rngState);
  });

  it('encodes ByteArray calldata', () => {
    expect(toByteArray('')).toEqual(['0', '0', '0']);
    expect(toByteArray('hi')).toEqual(['0', String(0x6869), '2']);
    expect(toByteArray('x'.repeat(31))[0]).toBe('1');
  });

  it('validates deployment files', () => {
    expect(() => parseDeployment({ network: 'devnet' })).toThrow(/chainId/);
  });
});
