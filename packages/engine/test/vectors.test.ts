/**
 * Regression guard: the TS engine must keep reproducing the conformance
 * vectors that the Cairo engine is tested against (contracts/tests/test_vectors.cairo).
 * Regenerate both with `pnpm --filter @burrow-brawl/engine vectors` only for
 * intentional, spec-level changes.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Rng,
  chooseCpuAction,
  createMatch,
  decodeTurnAction,
  encodeTurnAction,
  resolveTurn,
  stateDigest,
  type EncodedTurnAction,
  type GameState,
  type MatchConfig,
} from '../src/index.js';

interface Step {
  readonly cpu: boolean;
  readonly action: EncodedTurnAction;
  readonly digest: unknown;
}
interface Case {
  readonly name: string;
  readonly seed: string;
  readonly config: MatchConfig;
  readonly initial: unknown;
  readonly steps: readonly Step[];
}
interface Vectors {
  readonly rng: { readonly seed: string; readonly outputs: readonly number[] };
  readonly cases: readonly Case[];
}

const here = dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(resolve(here, 'vectors.json'), 'utf8')) as Vectors;

function serial(s: GameState): unknown {
  const d = stateDigest(s);
  return JSON.parse(
    JSON.stringify({
      ...d,
      terrainChecksum: d.terrainChecksum.toString(),
      solidCount: s.terrain.count(),
      moles: d.moles.map(([x, y, hp, alive]) => ({ x, y, hp, alive })),
      rngState: d.rngState.toString(),
      ammo: s.teams.map((t) => t.ammo),
    }),
  ) as unknown;
}

describe('conformance vectors', () => {
  it('reproduces the RNG stream', () => {
    const rng = new Rng(BigInt(vectors.rng.seed));
    expect(vectors.rng.outputs.map(() => rng.next())).toEqual(vectors.rng.outputs);
  });

  for (const c of vectors.cases) {
    it(`replays ${c.name} (${String(c.steps.length)} turns)`, () => {
      const s = createMatch(BigInt(c.seed), c.config);
      expect(serial(s)).toMatchObject(c.initial as object);
      for (const step of c.steps) {
        if (step.cpu) expect(encodeTurnAction(chooseCpuAction(s))).toEqual(step.action);
        resolveTurn(s, decodeTurnAction(step.action));
        expect(serial(s)).toMatchObject(step.digest as object);
      }
    });
  }
});
