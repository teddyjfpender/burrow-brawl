/**
 * @burrow-brawl/engine — deterministic artillery engine.
 *
 * Every function here is pure integer arithmetic and bit-identical to the
 * Cairo implementation in `contracts/src/engine`. See `docs/ENGINE_SPEC.md`.
 */
export * from './constants.js';
export * from './math.js';
export { Rng } from './rng.js';
export { Terrain, generateTerrain, type CellRect, type GeneratedTerrain } from './terrain.js';
export * from './weapons.js';
export * from './types.js';
export { World, isImpact, type WalkResult } from './world.js';
export {
  aliveCount,
  assertConfig,
  beginTurn,
  cloneState,
  computeScore,
  createMatch,
  endTurn,
  forfeit,
  moleColumn,
  rollWind,
  teamHp,
} from './match.js';
export {
  InvalidActionError,
  MovePlanner,
  TurnRunner,
  applyMoveUnit,
  fireWeapon,
  resolveTurn,
  validateAction,
  type TurnPhase,
  type TurnRunnerOptions,
} from './turn.js';
export {
  AI_ANGLES,
  AI_NOISE,
  AI_POWERS,
  AI_TRACE_TICKS,
  chooseCpuAction,
  traceBazooka,
  type TraceResult,
} from './ai.js';
export {
  compressMoves,
  encodeTurnAction,
  decodeTurnAction,
  toEnum,
  type EncodedTurnAction,
} from './codec.js';
export { stateDigest, terrainChecksum, type StateDigest } from './digest.js';
export {
  DEFAULT_RULESETS,
  LocalBackend,
  isCpuTeam,
  prepareReplay,
  replayTurn,
  type DuelOptions,
  type GameBackend,
  type MatchPhase,
  type MatchSummary,
  type MatchView,
  type PlayedTurn,
  type Ruleset,
  type Seat,
  type SoloOptions,
} from './backend.js';
