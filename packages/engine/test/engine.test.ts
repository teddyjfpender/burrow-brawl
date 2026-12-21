import { describe, expect, it } from 'vitest';
import {
  Difficulty,
  H,
  MatchMode,
  MatchStatus,
  MoveKind,
  Rng,
  SUB,
  Terrain,
  W,
  WATER_ROW,
  WeaponId,
  World,
  chooseCpuAction,
  cloneState,
  compressMoves,
  computeScore,
  createMatch,
  decodeTurnAction,
  divTrunc,
  encodeTurnAction,
  generateTerrain,
  isqrt,
  resolveTurn,
  stateDigest,
  validateAction,
  type GameState,
  type TurnAction,
} from '../src/index.js';

const SOLO = { mode: MatchMode.Solo, molesPerTeam: 4, difficulty: Difficulty.Normal } as const;

function action(partial: Partial<TurnAction>): TurnAction {
  return {
    moves: [],
    weapon: WeaponId.Skip,
    facing: 1,
    aim: 0,
    power: 50,
    fuse: 3,
    targetX: 0,
    targetY: 0,
    ...partial,
  };
}

function flatState(): GameState {
  const state = createMatch(1n, { ...SOLO, molesPerTeam: 1 });
  const t = new Terrain();
  for (let x = 0; x < W; x += 1) for (let y = 80; y < H; y += 1) t.set(x, y, true);
  state.terrain = t;
  const [a, b] = state.moles;
  if (!a || !b) throw new Error('moles');
  Object.assign(a, { x: 60 * SUB + SUB / 2, y: 80 * SUB, grounded: true, facing: 1 });
  Object.assign(b, { x: 100 * SUB + SUB / 2, y: 80 * SUB, grounded: true, facing: -1 });
  state.wind = 0;
  state.activeMole = 0;
  state.currentTeam = 0;
  return state;
}

describe('math', () => {
  it('divTrunc truncates toward zero', () => {
    expect(divTrunc(7, 2)).toBe(3);
    expect(divTrunc(-7, 2)).toBe(-3);
    expect(Object.is(divTrunc(-1, 3), 0)).toBe(true);
  });
  it('isqrt is exact', () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 99, 100, 2 ** 40 - 1, 2 ** 40, 9e15]) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
  });
});

describe('rng', () => {
  it('matches the reference LCG sequence', () => {
    const r = new Rng(42n);
    const seq = [r.next(), r.next(), r.next()];
    // s1 = 42·A + C mod 2^64 ...
    const A = 6364136223846793005n;
    const C = 1442695040888963407n;
    let s = 42n;
    const expected: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      s = (s * A + C) % 2n ** 64n;
      expected.push(Number(s >> 32n));
    }
    expect(seq).toEqual(expected);
  });
});

describe('terrain', () => {
  it('round-trips through on-chain words', () => {
    const { terrain } = generateTerrain(new Rng(7n));
    const back = Terrain.fromWords(terrain.toWords());
    expect(back.cells).toEqual(terrain.cells);
  });
  it('generates an island with water margins', () => {
    const { terrain, heights } = generateTerrain(new Rng(123n));
    expect(heights).toHaveLength(W);
    expect(terrain.count()).toBeGreaterThan(W * 20);
    // Edge columns are tapered under the waterline.
    expect(heights[0]).toBeGreaterThanOrEqual(WATER_ROW);
  });
  it('carves circles', () => {
    const t = new Terrain();
    for (let i = 0; i < W * H; i += 1) t.cells[i] = 1;
    t.carveCircle(50, 50, 3);
    expect(t.solid(50, 50)).toBe(false);
    expect(t.solid(53, 50)).toBe(false);
    expect(t.solid(54, 50)).toBe(true);
    expect(t.solid(53, 53)).toBe(true);
  });
});

describe('match setup', () => {
  it('is deterministic', () => {
    expect(stateDigest(createMatch(99n, SOLO))).toEqual(stateDigest(createMatch(99n, SOLO)));
  });
  it('places every mole on valid ground', () => {
    for (let seed = 1n; seed < 40n; seed += 1n) {
      const s = createMatch(seed, SOLO);
      expect(s.moles).toHaveLength(8);
      for (const m of s.moles) {
        const cx = Math.floor(m.x / SUB);
        const gy = m.y / SUB;
        expect(Number.isInteger(gy)).toBe(true);
        expect(s.terrain.solid(cx, gy)).toBe(true);
        expect(s.terrain.bodyFree(cx, gy)).toBe(true);
        expect(gy).toBeLessThan(WATER_ROW);
      }
      expect(Math.abs(s.wind)).toBeLessThanOrEqual(20);
    }
  });
});

describe('movement', () => {
  it('walks along flat ground and climbs small steps', () => {
    const s = flatState();
    const w = new World(s);
    expect(w.walkStep(0, 1)).toBe('moved');
    expect(Math.floor((s.moles[0]?.x ?? 0) / SUB)).toBe(61);
    s.terrain.set(62, 79, true);
    s.terrain.set(62, 78, true);
    expect(w.walkStep(0, 1)).toBe('moved');
    expect((s.moles[0]?.y ?? 0) / SUB).toBe(78);
  });
  it('is blocked by walls', () => {
    const s = flatState();
    for (let y = 60; y < 80; y += 1) s.terrain.set(61, y, true);
    const w = new World(s);
    expect(w.walkStep(0, 1)).toBe('blocked');
  });
  it('jumps and lands', () => {
    const s = flatState();
    const w = new World(s);
    expect(w.jump(0, false)).toBe(true);
    w.settleMole(0, 3000);
    const m = s.moles[0];
    expect(m?.grounded).toBe(true);
    expect(Math.floor((m?.x ?? 0) / SUB)).toBeGreaterThan(60);
    expect(m?.hp).toBe(100);
  });
  it('drowns when knocked into the sea', () => {
    const s = flatState();
    const m = s.moles[0];
    if (!m) throw new Error();
    s.terrain = new Terrain();
    m.grounded = false;
    const w = new World(s);
    w.settleMole(0, 3000);
    expect(m.alive).toBe(false);
  });
});

describe('weapons', () => {
  it('bazooka fired level hits the enemy and damages it', () => {
    const s = flatState();
    resolveTurn(s, action({ weapon: WeaponId.Bazooka, aim: 0, power: 100 }));
    const enemy = s.moles[1];
    expect(enemy?.hp).toBeLessThan(100);
    expect(s.teams[0]?.damageDealt).toBeGreaterThan(0);
    expect(s.turn).toBe(1);
    expect(s.currentTeam).toBe(1);
  });
  it('grenade bounces and explodes on its fuse', () => {
    const s = flatState();
    const before = s.terrain.count();
    resolveTurn(s, action({ weapon: WeaponId.Grenade, aim: 45, power: 30, fuse: 5 }));
    expect(s.terrain.count()).toBeLessThan(before);
  });
  it('cluster spawns bomblets that carve more terrain than one blast', () => {
    const a = flatState();
    const b = flatState();
    resolveTurn(a, action({ weapon: WeaponId.Cluster, aim: 45, power: 50, fuse: 2 }));
    resolveTurn(b, action({ weapon: WeaponId.Grenade, aim: 45, power: 50, fuse: 2 }));
    expect(a.terrain.count()).not.toBe(b.terrain.count());
    expect(a.teams[0]?.ammo[WeaponId.Cluster]).toBe(2);
  });
  it('shotgun hits in a straight line', () => {
    const s = flatState();
    resolveTurn(s, action({ weapon: WeaponId.Shotgun, aim: 0 }));
    expect(s.moles[1]?.hp).toBeLessThan(100);
  });
  it('whack hits adjacent enemies', () => {
    const s = flatState();
    const b = s.moles[1];
    if (!b) throw new Error();
    b.x = 62 * SUB + SUB / 2;
    resolveTurn(s, action({ weapon: WeaponId.Whack, aim: 45 }));
    expect(b.hp).toBeLessThanOrEqual(70);
    expect(Math.floor(b.x / SUB)).toBeGreaterThan(62);
  });
  it('burrow digs a tunnel and moves the digger', () => {
    const s = flatState();
    for (let x = 61; x < 90; x += 1) for (let y = 70; y < 80; y += 1) s.terrain.set(x, y, true);
    resolveTurn(s, action({ weapon: WeaponId.Burrow }));
    expect(Math.floor((s.moles[0]?.x ?? 0) / SUB)).toBe(74);
    expect(s.terrain.solid(70, 77)).toBe(false);
  });
  it('teleport moves the mole to an open target', () => {
    const s = flatState();
    resolveTurn(s, action({ weapon: WeaponId.Teleport, targetX: 150, targetY: 60 }));
    const m = s.moles[0];
    expect(Math.floor((m?.x ?? 0) / SUB)).toBe(150);
    expect((m?.y ?? 0) / SUB).toBe(80);
    expect(m?.grounded).toBe(true);
  });
  it('air strike rains on the target column', () => {
    const s = flatState();
    resolveTurn(s, action({ weapon: WeaponId.AirStrike, targetX: 100 }));
    expect(s.moles[1]?.hp).toBeLessThan(100);
  });
  it('dynamite blows a big hole where it is dropped', () => {
    const s = flatState();
    const before = s.terrain.count();
    resolveTurn(s, action({ weapon: WeaponId.Dynamite }));
    expect(before - s.terrain.count()).toBeGreaterThan(100);
  });
});

describe('validation', () => {
  it('rejects illegal actions', () => {
    const s = flatState();
    expect(validateAction(s, action({ aim: 91 }))).toMatch(/aim/);
    expect(validateAction(s, action({ power: 101 }))).toMatch(/power/);
    expect(validateAction(s, action({ moves: [{ kind: MoveKind.WalkLeft, count: 61 }] }))).toMatch(
      /walk/,
    );
    const t = s.teams[0];
    if (t) t.ammo[WeaponId.AirStrike] = 0;
    expect(validateAction(s, action({ weapon: WeaponId.AirStrike }))).toMatch(/ammo/);
    expect(validateAction(s, action({}))).toBeNull();
  });
});

describe('codec', () => {
  it('round-trips actions', () => {
    const a = action({ weapon: WeaponId.Grenade, aim: -30, facing: -1, fuse: 4 });
    expect(decodeTurnAction(encodeTurnAction(a))).toEqual(a);
  });
  it('compresses moves', () => {
    expect(
      compressMoves([
        MoveKind.FaceLeft,
        MoveKind.WalkRight,
        MoveKind.WalkRight,
        MoveKind.Jump,
        MoveKind.FaceLeft,
        MoveKind.FaceRight,
      ]),
    ).toEqual([
      { kind: MoveKind.WalkRight, count: 2 },
      { kind: MoveKind.Jump, count: 1 },
      { kind: MoveKind.FaceRight, count: 1 },
    ]);
  });
});

describe('full matches', () => {
  it('CPU vs CPU terminates deterministically with a winner', () => {
    const play = (seed: bigint): GameState => {
      const s = createMatch(seed, SOLO);
      while (s.status === MatchStatus.Active) resolveTurn(s, chooseCpuAction(s));
      return s;
    };
    for (const seed of [1n, 2n, 3n, 4n, 5n]) {
      const a = play(seed);
      const b = play(seed);
      expect(stateDigest(a)).toEqual(stateDigest(b));
      expect(a.status).toBe(MatchStatus.Finished);
      expect(computeScore(a, a.winner === 2 ? 0 : a.winner)).toBeGreaterThanOrEqual(0);
    }
  });
  it('replaying a cloned state gives the same digest', () => {
    const s = createMatch(77n, SOLO);
    const c = cloneState(s);
    const act = chooseCpuAction(s);
    chooseCpuAction(c);
    resolveTurn(s, act);
    resolveTurn(c, act);
    expect(stateDigest(s)).toEqual(stateDigest(c));
  });
});

describe('MovePlanner', () => {
  it('records moves that replay identically through TurnRunner', async () => {
    const {
      MovePlanner,
      TurnRunner,
      MoveKind: MK,
      cloneState: clone,
      createMatch: create,
      resolveTurn: resolve,
      stateDigest,
      WeaponId: Wid,
    } = await import('../src/index.js');
    for (const seed of [3n, 77n, 901n]) {
      const base = create(seed, {
        mode: MatchMode.Solo,
        molesPerTeam: 2,
        difficulty: Difficulty.Normal,
      });
      const planner = new MovePlanner(clone(base));
      const script = [
        MK.WalkRight,
        MK.WalkRight,
        MK.Jump,
        MK.WalkLeft,
        MK.Backflip,
        MK.WalkRight,
        MK.WalkRight,
        MK.FaceLeft,
      ];
      for (const k of script) {
        planner.push(k);
        for (let n = 0; n < 4000 && planner.busy; n += 1) planner.step();
      }
      const action = {
        moves: planner.moves,
        weapon: Wid.Bazooka,
        facing: -1 as const,
        aim: 20,
        power: 55,
        fuse: 3,
        targetX: 0,
        targetY: 0,
      };
      const runner = new TurnRunner(clone(base), action);
      while (runner.phase === 'move') runner.step();
      expect(stateDigest(runner.state)).toEqual(stateDigest(planner.state));
      expect(planner.moves.length).toBeGreaterThan(0);
      expect(stateDigest(runner.runToEnd())).toEqual(stateDigest(resolve(clone(base), action)));
    }
  });
});

describe('CPU weapon choice', () => {
  it('uses more than one weapon across matches', () => {
    const used = new Set<number>();
    for (let seed = 1n; seed <= 6n; seed += 1n) {
      const st = createMatch(seed * 7919n, {
        mode: MatchMode.Solo,
        molesPerTeam: 4,
        difficulty: Difficulty.Hard,
      });
      while (st.status === MatchStatus.Active && st.turn < 60) {
        const a = chooseCpuAction(st);
        used.add(a.weapon);
        resolveTurn(st, a);
      }
    }
    expect(used.size).toBeGreaterThanOrEqual(3);
  });
});
