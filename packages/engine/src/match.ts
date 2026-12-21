import {
  MAX_MOLES_PER_TEAM,
  MAX_TURNS,
  MOLE_MAX_HP,
  SUB,
  TEAM_COUNT,
  W,
  WATER_ROW,
  WIND_MAX,
} from './constants.js';
import { cellOf } from './math.js';
import { Rng } from './rng.js';
import type { Terrain } from './terrain.js';
import { generateTerrain } from './terrain.js';
import {
  DRAW,
  MatchMode,
  MatchStatus,
  NO_WINNER,
  type GameState,
  type MatchConfig,
  type Mole,
  type TeamState,
} from './types.js';
import { defaultAmmo } from './weapons.js';

const PLACEMENT_ATTEMPTS = 64;
const MIN_SPACING = 6;

function groundRow(terrain: Terrain, col: number): number {
  for (let r = 4; r < WATER_ROW; r += 1) {
    if (terrain.solid(col, r)) return r;
  }
  return -1;
}

function validGround(terrain: Terrain, col: number): number {
  const g = groundRow(terrain, col);
  if (g < 0 || !terrain.bodyFree(col, g)) return -1;
  return g;
}

export function rollWind(rng: Rng): number {
  return rng.range(2 * WIND_MAX + 1) - WIND_MAX;
}

export function assertConfig(config: MatchConfig): void {
  if (
    !Number.isInteger(config.molesPerTeam) ||
    config.molesPerTeam < 1 ||
    config.molesPerTeam > MAX_MOLES_PER_TEAM
  ) {
    throw new RangeError(`molesPerTeam must be in 1..${MAX_MOLES_PER_TEAM}`);
  }
  const difficulty: number = config.difficulty;
  if (difficulty < 0 || difficulty > 2) throw new RangeError('bad difficulty');
}

/** Builds a fresh match from a u64 seed (ENGINE_SPEC §5). */
export function createMatch(seed: bigint, config: MatchConfig): GameState {
  assertConfig(config);
  const rng = new Rng(seed);
  const { terrain } = generateTerrain(rng);
  const n = config.molesPerTeam;
  const moles: Mole[] = [];
  const cols: number[] = [];
  for (let k = 0; k < TEAM_COUNT * n; k += 1) {
    let col = -1;
    let ground = -1;
    for (let attempt = 0; attempt < PLACEMENT_ATTEMPTS; attempt += 1) {
      const c = 8 + rng.range(240);
      const g = validGround(terrain, c);
      if (g < 0) continue;
      if (cols.some((o) => Math.abs(o - c) < MIN_SPACING)) continue;
      col = c;
      ground = g;
      break;
    }
    if (col < 0) {
      for (let c = 8; c < W - 8; c += 1) {
        const g = validGround(terrain, c);
        if (g >= 0) {
          col = c;
          ground = g;
          break;
        }
      }
    }
    if (col < 0) throw new Error('no valid mole placement');
    cols.push(col);
    moles.push({
      id: k,
      team: Math.floor(k / n),
      x: col * SUB + SUB / 2,
      y: ground * SUB,
      vx: 0,
      vy: 0,
      hp: MOLE_MAX_HP,
      alive: true,
      grounded: true,
      facing: col < 128 ? 1 : -1,
    });
  }
  const teams: TeamState[] = [];
  for (let t = 0; t < TEAM_COUNT; t += 1) {
    teams.push({ ammo: defaultAmmo(), nextMole: 0, damageDealt: 0 });
  }
  const wind = rollWind(rng);
  const state: GameState = {
    config,
    terrain,
    moles,
    teams,
    turn: 0,
    currentTeam: 0,
    activeMole: 0,
    wind,
    rngState: rng.state,
    status: MatchStatus.Active,
    winner: NO_WINNER,
  };
  beginTurn(state, 0);
  return state;
}

/** Selects the active mole for team `t` (ENGINE_SPEC §5). */
export function beginTurn(state: GameState, t: number): void {
  const n = state.config.molesPerTeam;
  const team = state.teams[t];
  if (!team) throw new RangeError(`no team ${t}`);
  state.currentTeam = t;
  for (let k = 0; k < n; k += 1) {
    const local = (team.nextMole + k) % n;
    const idx = t * n + local;
    if (state.moles[idx]?.alive) {
      state.activeMole = idx;
      team.nextMole = (local + 1) % n;
      return;
    }
  }
}

export function aliveCount(state: GameState, team: number): number {
  return state.moles.filter((m) => m.team === team && m.alive).length;
}

export function teamHp(state: GameState, team: number): number {
  return state.moles.reduce((acc, m) => (m.team === team && m.alive ? acc + m.hp : acc), 0);
}

/** End-of-turn bookkeeping (ENGINE_SPEC §8 step 3). */
export function endTurn(state: GameState): void {
  const a0 = aliveCount(state, 0);
  const a1 = aliveCount(state, 1);
  state.turn += 1;
  if (a0 === 0 || a1 === 0) {
    state.status = MatchStatus.Finished;
    state.winner = a0 === 0 && a1 === 0 ? DRAW : a0 === 0 ? 1 : 0;
    return;
  }
  if (state.turn >= MAX_TURNS) {
    const h0 = teamHp(state, 0);
    const h1 = teamHp(state, 1);
    state.status = MatchStatus.Finished;
    state.winner = h0 === h1 ? DRAW : h0 > h1 ? 0 : 1;
    return;
  }
  const rng = new Rng(state.rngState);
  state.wind = rollWind(rng);
  state.rngState = rng.state;
  beginTurn(state, 1 - state.currentTeam);
}

/** Forfeit (e.g. P2P turn timeout): the given team loses immediately. */
export function forfeit(state: GameState, loser: number): void {
  state.status = MatchStatus.Finished;
  state.winner = 1 - loser;
}

/** EGS score for a team (ENGINE_SPEC §10). */
export function computeScore(state: GameState, team: number): number {
  const t = state.teams[team];
  if (!t) return 0;
  let score = t.damageDealt * 10;
  if (state.status === MatchStatus.Finished && state.winner === team) {
    score += 1000 + 100 * aliveCount(state, team);
  }
  if (state.config.mode === MatchMode.Solo) score *= state.config.difficulty + 1;
  return score;
}

export function cloneState(state: GameState): GameState {
  return {
    config: { ...state.config },
    terrain: state.terrain.clone(),
    moles: state.moles.map((m) => ({ ...m })),
    teams: state.teams.map((t) => ({ ...t, ammo: [...t.ammo] })),
    turn: state.turn,
    currentTeam: state.currentTeam,
    activeMole: state.activeMole,
    wind: state.wind,
    rngState: state.rngState,
    status: state.status,
    winner: state.winner,
  };
}

/** Cell column of a mole (helper for UIs). */
export function moleColumn(m: Mole): number {
  return cellOf(m.x);
}
