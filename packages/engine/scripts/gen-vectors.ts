/**
 * Generates cross-implementation conformance vectors.
 *
 *   pnpm --filter @burrow-brawl/engine vectors
 *
 * Writes `test/vectors.json` (checked by the TS test-suite) and
 * `contracts/tests/test_vectors.cairo` (checked by snforge). Both engines must
 * reproduce every digest exactly.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Difficulty,
  MatchMode,
  MatchStatus,
  MoveKind,
  Rng,
  WeaponId,
  chooseCpuAction,
  createMatch,
  encodeTurnAction,
  resolveTurn,
  stateDigest,
  type EncodedTurnAction,
  type GameState,
  type MatchConfig,
  type TurnAction,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));

interface Step {
  readonly cpu: boolean;
  readonly action: EncodedTurnAction;
  readonly digest: ReturnType<typeof serialDigest>;
}

interface Case {
  readonly name: string;
  readonly seed: string;
  readonly config: MatchConfig;
  readonly initial: ReturnType<typeof serialDigest>;
  readonly steps: Step[];
}

function serialDigest(s: GameState) {
  const d = stateDigest(s);
  return {
    terrainChecksum: d.terrainChecksum.toString(),
    solidCount: s.terrain.count(),
    moles: d.moles.map(([x, y, hp, alive]) => ({ x, y, hp, alive })),
    wind: d.wind,
    rngState: d.rngState.toString(),
    turn: d.turn,
    currentTeam: d.currentTeam,
    activeMole: d.activeMole,
    damage: d.damage,
    status: d.status,
    winner: d.winner,
    ammo: s.teams.map((t) => [...t.ammo]),
  };
}

function base(partial: Partial<TurnAction>): TurnAction {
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

const SCRIPT: TurnAction[] = [
  base({
    moves: [
      { kind: MoveKind.WalkRight, count: 5 },
      { kind: MoveKind.Jump, count: 1 },
    ],
    weapon: WeaponId.Bazooka,
    aim: 30,
    power: 70,
  }),
  base({
    moves: [{ kind: MoveKind.Backflip, count: 1 }],
    weapon: WeaponId.Grenade,
    facing: -1,
    aim: 45,
    power: 50,
  }),
  base({ weapon: WeaponId.Cluster, aim: 60, power: 60, fuse: 2 }),
  base({ weapon: WeaponId.Shotgun, facing: -1, aim: 10 }),
  base({ moves: [{ kind: MoveKind.WalkLeft, count: 3 }], weapon: WeaponId.Dynamite }),
  base({ weapon: WeaponId.AirStrike, targetX: 128, facing: -1 }),
  base({
    moves: [{ kind: MoveKind.FaceLeft, count: 1 }],
    weapon: WeaponId.Whack,
    facing: -1,
    aim: 30,
  }),
  base({ weapon: WeaponId.Burrow }),
  base({ weapon: WeaponId.Teleport, targetX: 100, targetY: 40 }),
  base({ weapon: WeaponId.Skip }),
];

function runCase(
  name: string,
  seed: bigint,
  config: MatchConfig,
  scripted: TurnAction[],
  aiTurns: number,
): Case {
  const s = createMatch(seed, config);
  const initial = serialDigest(s);
  const steps: Step[] = [];
  for (const action of scripted) {
    if (s.status !== MatchStatus.Active) break;
    resolveTurn(s, action);
    steps.push({ cpu: false, action: encodeTurnAction(action), digest: serialDigest(s) });
  }
  for (let i = 0; i < aiTurns && s.status === MatchStatus.Active; i += 1) {
    const action = chooseCpuAction(s);
    resolveTurn(s, action);
    steps.push({ cpu: true, action: encodeTurnAction(action), digest: serialDigest(s) });
  }
  return { name, seed: seed.toString(), config, initial, steps };
}

const rng = new Rng(42n);
const rngVector = { seed: '42', outputs: [rng.next(), rng.next(), rng.next(), rng.next()] };

const cases: Case[] = [
  runCase(
    'scripted_duel',
    777n,
    { mode: MatchMode.Duel, molesPerTeam: 2, difficulty: Difficulty.Normal },
    SCRIPT,
    6,
  ),
  runCase(
    'cpu_solo_normal',
    12345n,
    { mode: MatchMode.Solo, molesPerTeam: 4, difficulty: Difficulty.Normal },
    [],
    12,
  ),
  runCase(
    'cpu_solo_hard',
    2026n,
    { mode: MatchMode.Solo, molesPerTeam: 3, difficulty: Difficulty.Hard },
    [],
    200,
  ),
  runCase(
    'cpu_solo_easy_1v1',
    9n,
    { mode: MatchMode.Solo, molesPerTeam: 1, difficulty: Difficulty.Easy },
    [],
    200,
  ),
];

const json = { rng: rngVector, cases };
writeFileSync(resolve(here, '../test/vectors.json'), `${JSON.stringify(json, null, 2)}\n`);

// ---------------------------------------------------------------- Cairo output

function cairoBool(b: boolean): string {
  return b ? 'true' : 'false';
}

function cairoAction(a: EncodedTurnAction): string {
  const moves = a.moves.map((m) => `Move { kind: ${m.kind}, count: ${m.count} }`).join(', ');
  return `TurnAction { moves: array![${moves}].span(), weapon: ${a.weapon}, facing: ${a.facing}, aim: ${a.aim}, power: ${a.power}, fuse: ${a.fuse}, target_x: ${a.targetX}, target_y: ${a.targetY} }`;
}

function cairoDigestCheck(d: ReturnType<typeof serialDigest>, label: string): string {
  const lines: string[] = [];
  lines.push(`    assert_digest(ref state, Expected {`);
  lines.push(`        terrain_checksum: ${d.terrainChecksum},`);
  lines.push(`        solid_count: ${d.solidCount},`);
  lines.push(`        wind: ${d.wind},`);
  lines.push(`        rng: ${d.rngState},`);
  lines.push(`        turn: ${d.turn},`);
  lines.push(`        current_team: ${d.currentTeam},`);
  lines.push(`        active_mole: ${d.activeMole},`);
  lines.push(`        damage0: ${d.damage[0] ?? 0},`);
  lines.push(`        damage1: ${d.damage[1] ?? 0},`);
  lines.push(`        status: ${d.status},`);
  lines.push(`        winner: ${d.winner},`);
  lines.push(
    `        moles: array![${d.moles.map((m) => `(${m.x}, ${m.y}, ${m.hp}, ${cairoBool(m.alive)})`).join(', ')}].span(),`,
  );
  lines.push(`    }, '${label}');`);
  return lines.join('\n');
}

const out: string[] = [];
out.push('// GENERATED by packages/engine/scripts/gen-vectors.ts — do not edit.');
out.push('// Cross-implementation conformance: the Cairo engine must reproduce the');
out.push('// TypeScript reference digests exactly.');
out.push('use burrow_brawl::engine::ai::choose_cpu_action;');
out.push('use burrow_brawl::engine::match_logic::create_match;');
out.push('use burrow_brawl::engine::rng::RngTrait;');
out.push('use burrow_brawl::engine::turn::resolve_turn;');
out.push('use burrow_brawl::engine::types::{MatchConfig, Move, TurnAction};');
out.push('use super::common::{Expected, assert_digest};');
out.push('');
out.push('#[test]');
out.push('fn test_rng_vector() {');
out.push(`    let mut rng = RngTrait::new(${rngVector.seed});`);
for (const o of rngVector.outputs) out.push(`    assert_eq!(rng.next(), ${o});`);
out.push('}');
for (const c of cases) {
  out.push('');
  out.push('#[test]');
  out.push(`fn test_vector_${c.name}() {`);
  out.push(
    `    let mut state = create_match(${c.seed}, MatchConfig { mode: ${c.config.mode}, moles_per_team: ${c.config.molesPerTeam}, difficulty: ${c.config.difficulty} });`,
  );
  out.push(cairoDigestCheck(c.initial, 'initial'));
  c.steps.forEach((step, i) => {
    if (step.cpu) {
      out.push(`    let action = choose_cpu_action(ref state);`);
      out.push(`    assert(action == ${cairoAction(step.action)}, 'cpu action ${i}');`);
    } else {
      out.push(`    let action = ${cairoAction(step.action)};`);
    }
    out.push(`    resolve_turn(ref state, @action);`);
    out.push(cairoDigestCheck(step.digest, `step ${i}`));
  });
  out.push('}');
}
writeFileSync(resolve(here, '../../../contracts/tests/test_vectors.cairo'), `${out.join('\n')}\n`);

const summary = cases.map((c) => `${c.name}: ${c.steps.length} turns`).join(', ');
process.stdout.write(`vectors written (${summary})\n`);
