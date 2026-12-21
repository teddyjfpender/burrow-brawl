import { createMatch } from './match.js';
import { chooseCpuAction } from './ai.js';
import { cloneState } from './match.js';
import { resolveTurn, validateAction } from './turn.js';
import {
  Difficulty,
  MatchMode,
  MatchStatus,
  type GameState,
  type MatchConfig,
  type TurnAction,
} from './types.js';

/** A resolved turn, as recorded on chain (`TurnRecord`) or locally. */
export interface PlayedTurn {
  readonly turn: number;
  readonly team: number;
  readonly mole: number;
  readonly action: TurnAction;
}

export type MatchPhase = 'open' | 'active' | 'finished' | 'cancelled';

export interface Seat {
  /** Wallet address, `'cpu'`, or a local player label. */
  readonly player: string;
  readonly tokenId: string;
  readonly name: string;
  readonly isCpu: boolean;
}

export interface MatchSummary {
  readonly id: string;
  readonly mode: MatchMode;
  readonly phase: MatchPhase;
  readonly rulesetId: number;
  readonly seats: readonly [Seat, Seat | null];
  /** Team index, 2 for a draw, 255 while undecided. */
  readonly winner: number;
  readonly turn: number;
  readonly currentTeam: number;
  /** Unix seconds of the last action (for turn timers). */
  readonly lastActionAt: number;
}

export interface MatchView {
  readonly summary: MatchSummary;
  /** `null` while a duel is still open (no battlefield yet). */
  readonly state: GameState | null;
}

export interface Ruleset {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly molesPerTeam: number;
  readonly difficulty: Difficulty;
}

export interface SoloOptions {
  readonly rulesetId: number;
  readonly playerName: string;
}

export interface DuelOptions {
  readonly rulesetId: number;
  readonly playerName: string;
}

/**
 * Where matches live. The UI talks only to this interface, so the same game
 * client runs offline ({@link LocalBackend}) or against Starknet
 * (`StarknetBackend` in `@burrow-brawl/starknet`).
 */
export interface GameBackend {
  readonly kind: 'local' | 'starknet';
  /** Identifier of the local player (wallet address or local label). */
  readonly playerId: string;
  rulesets(): Promise<readonly Ruleset[]>;
  startSolo(options: SoloOptions): Promise<string>;
  createDuel(options: DuelOptions): Promise<string>;
  joinDuel(matchId: string, options: DuelOptions): Promise<void>;
  listOpenDuels(): Promise<readonly MatchSummary[]>;
  getMatch(matchId: string): Promise<MatchView>;
  /** Submits a turn; resolves with every turn it caused (yours first, then CPU replies). */
  playTurn(matchId: string, action: TurnAction): Promise<readonly PlayedTurn[]>;
  /** Turns with index `>= fromTurn` (polling for an opponent's moves). */
  getTurns(matchId: string, fromTurn: number): Promise<readonly PlayedTurn[]>;
  resign(matchId: string): Promise<void>;
  /** Seconds a player may idle before the opponent can claim the win (remote duels). */
  readonly turnTimeout?: number;
  /** Claims a win when the opponent exceeded {@link GameBackend.turnTimeout}. */
  claimTimeout?(matchId: string): Promise<void>;
  /** Teams the local player controls in this match. */
  controlledTeams(summary: MatchSummary): readonly number[];
}

/** True when `team` is played by the CPU (solo matches: team 1). */
export function isCpuTeam(state: GameState, team: number): boolean {
  return state.config.mode === MatchMode.Solo && team === 1;
}

/**
 * Readies `state` for a recorded turn. A CPU draws aiming noise from the
 * match RNG while choosing its move, so a replay must re-run that choice to
 * keep the RNG (and thus wind) in step with the chain. Returns the recomputed
 * CPU action, which should equal the recorded one, or `null` for players.
 */
export function prepareReplay(state: GameState, turn: PlayedTurn): TurnAction | null {
  return isCpuTeam(state, turn.team) ? chooseCpuAction(state) : null;
}

/** Applies a recorded turn exactly as the chain did. */
export function replayTurn(state: GameState, turn: PlayedTurn): GameState {
  prepareReplay(state, turn);
  return resolveTurn(state, turn.action);
}

export const DEFAULT_RULESETS: readonly Ruleset[] = [
  {
    id: 1,
    name: 'Skirmish',
    description: 'Three moles a side against a forgiving CPU.',
    molesPerTeam: 3,
    difficulty: Difficulty.Easy,
  },
  {
    id: 2,
    name: 'Brawl',
    description: 'Four moles a side against a capable CPU.',
    molesPerTeam: 4,
    difficulty: Difficulty.Normal,
  },
  {
    id: 3,
    name: 'Mayhem',
    description: 'Four moles a side against a deadly CPU.',
    molesPerTeam: 4,
    difficulty: Difficulty.Hard,
  },
  {
    id: 4,
    name: 'Showdown',
    description: 'One mole each. No second chances.',
    molesPerTeam: 1,
    difficulty: Difficulty.Normal,
  },
  {
    id: 5,
    name: 'Squad',
    description: 'Two moles a side.',
    molesPerTeam: 2,
    difficulty: Difficulty.Normal,
  },
];

interface LocalMatch {
  summary: MatchSummary;
  state: GameState | null;
  turns: PlayedTurn[];
}

/** Random u64 seed from the platform CSPRNG when available. */
interface CryptoLike {
  getRandomValues(array: Uint32Array): Uint32Array;
}

function randomSeed(): bigint {
  const buf = new Uint32Array(2);
  const crypto = (globalThis as { crypto?: CryptoLike }).crypto;
  if (crypto) {
    crypto.getRandomValues(buf);
  } else {
    buf[0] = Math.floor(Math.random() * 2 ** 32);
    buf[1] = Math.floor(Math.random() * 2 ** 32);
  }
  return (BigInt(buf[0] ?? 0) << 32n) | BigInt(buf[1] ?? 1) || 1n;
}

/**
 * Offline backend: practice against the CPU or hot-seat duels on one device.
 * Uses exactly the same engine as the chain, so behaviour is identical.
 */
export class LocalBackend implements GameBackend {
  readonly kind = 'local' as const;
  readonly playerId = 'local';
  private readonly matches = new Map<string, LocalMatch>();
  private nextId = 1;
  private readonly seedSource: () => bigint;

  constructor(seedSource: () => bigint = randomSeed) {
    this.seedSource = seedSource;
  }

  rulesets(): Promise<readonly Ruleset[]> {
    return Promise.resolve(DEFAULT_RULESETS);
  }

  private ruleset(id: number): Ruleset {
    const r = DEFAULT_RULESETS.find((x) => x.id === id);
    if (!r) throw new RangeError(`unknown ruleset ${id}`);
    return r;
  }

  private create(mode: MatchMode, options: SoloOptions, opponent: Seat): string {
    const r = this.ruleset(options.rulesetId);
    const config: MatchConfig = { mode, molesPerTeam: r.molesPerTeam, difficulty: r.difficulty };
    const id = `local-${this.nextId++}`;
    const state = createMatch(this.seedSource(), config);
    this.matches.set(id, {
      state,
      turns: [],
      summary: {
        id,
        mode,
        phase: 'active',
        rulesetId: r.id,
        seats: [
          { player: 'local', tokenId: '0', name: options.playerName, isCpu: false },
          opponent,
        ],
        winner: state.winner,
        turn: 0,
        currentTeam: 0,
        lastActionAt: Math.floor(Date.now() / 1000),
      },
    });
    return id;
  }

  startSolo(options: SoloOptions): Promise<string> {
    return Promise.resolve(
      this.create(MatchMode.Solo, options, {
        player: 'cpu',
        tokenId: '0',
        name: 'CPU',
        isCpu: true,
      }),
    );
  }

  /** Local duels are hot-seat: both teams are played on this device. */
  createDuel(options: DuelOptions): Promise<string> {
    return Promise.resolve(
      this.create(MatchMode.Duel, options, {
        player: 'local',
        tokenId: '0',
        name: `${options.playerName} II`,
        isCpu: false,
      }),
    );
  }

  joinDuel(): Promise<void> {
    return Promise.reject(new Error('local duels are hot-seat; nothing to join'));
  }

  listOpenDuels(): Promise<readonly MatchSummary[]> {
    return Promise.resolve([]);
  }

  private get(matchId: string): LocalMatch {
    const m = this.matches.get(matchId);
    if (!m) throw new RangeError(`unknown match ${matchId}`);
    return m;
  }

  getMatch(matchId: string): Promise<MatchView> {
    const m = this.get(matchId);
    return Promise.resolve({ summary: m.summary, state: m.state ? cloneState(m.state) : null });
  }

  playTurn(matchId: string, action: TurnAction): Promise<readonly PlayedTurn[]> {
    const m = this.get(matchId);
    const s = m.state;
    if (!s) return Promise.reject(new Error('match has no battlefield'));
    const reason = validateAction(s, action);
    if (reason) return Promise.reject(new Error(reason));
    const played: PlayedTurn[] = [];
    const record = (a: TurnAction): void => {
      played.push({ turn: s.turn, team: s.currentTeam, mole: s.activeMole, action: a });
      resolveTurn(s, a);
    };
    record(action);
    if (m.summary.mode === MatchMode.Solo) {
      while (s.status === MatchStatus.Active && s.currentTeam === 1) record(chooseCpuAction(s));
    }
    m.turns.push(...played);
    m.summary = {
      ...m.summary,
      phase: s.status === MatchStatus.Finished ? 'finished' : 'active',
      winner: s.winner,
      turn: s.turn,
      currentTeam: s.currentTeam,
      lastActionAt: Math.floor(Date.now() / 1000),
    };
    return Promise.resolve(played);
  }

  getTurns(matchId: string, fromTurn: number): Promise<readonly PlayedTurn[]> {
    return Promise.resolve(this.get(matchId).turns.filter((t) => t.turn >= fromTurn));
  }

  resign(matchId: string): Promise<void> {
    const m = this.get(matchId);
    const s = m.state;
    if (s?.status === MatchStatus.Active) {
      s.status = MatchStatus.Finished;
      s.winner = 1 - s.currentTeam;
      m.summary = { ...m.summary, phase: 'finished', winner: s.winner };
    }
    return Promise.resolve();
  }

  controlledTeams(summary: MatchSummary): readonly number[] {
    return summary.mode === MatchMode.Duel ? [0, 1] : [0];
  }
}
