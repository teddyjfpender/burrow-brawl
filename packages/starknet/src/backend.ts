import {
  DEFAULT_RULESETS,
  MatchMode,
  type DuelOptions,
  type GameBackend,
  type MatchPhase,
  type MatchSummary,
  type MatchView,
  type PlayedTurn,
  type Ruleset,
  type Seat,
  type SoloOptions,
  type TurnAction,
} from '@burrow-brawl/engine';
import type { BurrowBrawlClient } from './client.js';
import { ChainMatchStatus, snapshotToState, toBig, type MatchInfo } from './codec.js';

const PHASES: Record<ChainMatchStatus, MatchPhase> = {
  [ChainMatchStatus.Open]: 'open',
  [ChainMatchStatus.Active]: 'active',
  [ChainMatchStatus.Finished]: 'finished',
  [ChainMatchStatus.Cancelled]: 'cancelled',
};

function sameAddress(a: string, b: string): boolean {
  return toBig(a) === toBig(b);
}

/**
 * {@link GameBackend} over the Burrow Brawl contracts. Every turn is a
 * Starknet transaction; the client re-simulates turns locally with the same
 * engine for animation and verification.
 */
export class StarknetBackend implements GameBackend {
  readonly kind = 'starknet' as const;
  readonly client: BurrowBrawlClient;
  private rulesetCache: readonly Ruleset[] | undefined;

  constructor(client: BurrowBrawlClient) {
    this.client = client;
  }

  get playerId(): string {
    return this.client.address ?? '0x0';
  }

  async rulesets(): Promise<readonly Ruleset[]> {
    if (!this.rulesetCache) {
      try {
        const rs = await this.client.rulesets();
        this.rulesetCache = rs.map((r) => ({ ...r, difficulty: r.difficulty }));
      } catch {
        this.rulesetCache = DEFAULT_RULESETS;
      }
    }
    return this.rulesetCache;
  }

  async startSolo(options: SoloOptions): Promise<string> {
    return (await this.client.mintAndStartSolo(options.playerName, options.rulesetId)).toString();
  }

  async createDuel(options: DuelOptions): Promise<string> {
    return (await this.client.mintAndCreateDuel(options.playerName, options.rulesetId)).toString();
  }

  async joinDuel(matchId: string, options: DuelOptions): Promise<void> {
    await this.client.mintAndJoinDuel(BigInt(matchId), options.playerName);
  }

  async listOpenDuels(): Promise<readonly MatchSummary[]> {
    const ids = await this.client.openDuels();
    return Promise.all(ids.map(async (id) => this.summary(id, await this.client.getMatch(id))));
  }

  private async seat(player: string, token: string, isCpu: boolean): Promise<Seat | null> {
    if (isCpu) return { player: 'cpu', tokenId: '0x0', name: 'CPU', isCpu: true };
    if (toBig(token) === 0n) return null;
    const name = await this.client.playerName(token).catch(() => '');
    return {
      player,
      tokenId: token,
      name: name || `${player.slice(0, 6)}…${player.slice(-4)}`,
      isCpu: false,
    };
  }

  private async summary(id: bigint, info: MatchInfo): Promise<MatchSummary> {
    const solo = info.mode === MatchMode.Solo;
    const s0 = await this.seat(info.player0, info.token0, false);
    const s1 = await this.seat(info.player1, info.token1, solo);
    if (!s0) throw new Error(`match ${id} has no host`);
    return {
      id: id.toString(),
      mode: info.mode,
      phase: PHASES[info.status],
      rulesetId: info.settingsId,
      seats: [s0, s1],
      winner: info.winner,
      turn: info.turn,
      currentTeam: info.currentTeam,
      lastActionAt: info.lastActionAt,
    };
  }

  async getMatch(matchId: string): Promise<MatchView> {
    const id = BigInt(matchId);
    const snapshot = await this.client.getSnapshot(id);
    const info = await this.client.getMatch(id);
    return { summary: await this.summary(id, info), state: snapshotToState(snapshot) };
  }

  async playTurn(matchId: string, action: TurnAction): Promise<readonly PlayedTurn[]> {
    const id = BigInt(matchId);
    const before = (await this.client.getMatch(id)).turn;
    await this.client.playTurn(id, action);
    const after = (await this.client.getMatch(id)).turn;
    return this.client.getTurns(id, before, after);
  }

  async getTurns(matchId: string, fromTurn: number): Promise<readonly PlayedTurn[]> {
    const id = BigInt(matchId);
    const info = await this.client.getMatch(id);
    return this.client.getTurns(id, fromTurn, info.turn);
  }

  async resign(matchId: string): Promise<void> {
    await this.client.resign(BigInt(matchId));
  }

  /** Matches the contract's `TURN_TIMEOUT`. */
  readonly turnTimeout = 600;

  async claimTimeout(matchId: string): Promise<void> {
    await this.client.claimTimeout(BigInt(matchId));
  }

  controlledTeams(summary: MatchSummary): readonly number[] {
    const me = this.client.address;
    if (!me) return [];
    const teams: number[] = [];
    summary.seats.forEach((seat, team) => {
      if (seat && !seat.isCpu && sameAddress(seat.player, me)) teams.push(team);
    });
    return teams;
  }
}
