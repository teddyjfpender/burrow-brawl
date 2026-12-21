import type { PlayedTurn, TurnAction } from '@burrow-brawl/engine';
import {
  Contract,
  hash,
  num,
  type AccountInterface,
  type Call,
  type GetTransactionReceiptResponse,
  type ProviderInterface,
} from 'starknet';
import { ARENA_ABI, FAUCET_TOKEN_ABI, GAME_ABI, WAGER_ABI } from './abi/index.js';
import {
  actionFelts,
  decodeMatchInfo,
  decodeShortString,
  decodeTurnRecord,
  encodeShortString,
  toBig,
  toBool,
  toHex,
  toNum,
  type MatchInfo,
  type RawMatchInfo,
  type RawSnapshot,
  type RawTurnRecord,
} from './codec.js';
import type { Deployment } from './deployment.js';

export interface TxResult {
  readonly transactionHash: string;
  readonly receipt: GetTransactionReceiptResponse;
}

export interface RulesetInfo {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly molesPerTeam: number;
  readonly difficulty: number;
}

export interface SeasonInfo {
  readonly id: number;
  readonly entryToken: string;
  readonly entryFee: bigint;
  readonly settingsId: number;
  readonly start: number;
  readonly end: number;
  readonly submissionPeriod: number;
  readonly prizePool: bigint;
  readonly entries: number;
  readonly paidPlaces: number;
}

export interface LeaderboardRow {
  readonly position: number;
  readonly tokenId: string;
  readonly score: number;
}

export interface WagerView {
  readonly status: number;
  readonly token: string;
  readonly stake: bigint;
  readonly host: string;
  readonly guest: string;
}

export class NotConnectedError extends Error {
  override readonly name = 'NotConnectedError';
  constructor() {
    super('a connected account is required for this action');
  }
}

const SEL_MATCH_CREATED = hash.getSelectorFromName('MatchCreated');
const SEL_ENTERED = hash.getSelectorFromName('Entered');

const u256 = (v: bigint): bigint[] => [v & ((1n << 128n) - 1n), v >> 128n];

/**
 * Typed client for the Burrow Brawl contracts. Reads go through ABI-parsed
 * contract calls; writes are compiled to explicit felt calldata so that the
 * encoding is unambiguous and multicalls can be composed freely.
 */
export class BurrowBrawlClient {
  readonly deployment: Deployment;
  readonly provider: ProviderInterface;
  private account: AccountInterface | undefined;
  private readonly gameContract: Contract;
  private readonly arenaContract: Contract;
  private readonly wagerContract: Contract;

  constructor(deployment: Deployment, provider: ProviderInterface, account?: AccountInterface) {
    this.deployment = deployment;
    this.provider = provider;
    this.account = account;
    this.gameContract = new Contract({
      abi: GAME_ABI,
      address: deployment.game,
      providerOrAccount: provider,
    });
    this.arenaContract = new Contract({
      abi: ARENA_ABI,
      address: deployment.arena,
      providerOrAccount: provider,
    });
    this.wagerContract = new Contract({
      abi: WAGER_ABI,
      address: deployment.wager,
      providerOrAccount: provider,
    });
  }

  connect(account: AccountInterface | undefined): void {
    this.account = account;
  }

  get address(): string | undefined {
    return this.account?.address;
  }

  private requireAccount(): AccountInterface {
    if (!this.account) throw new NotConnectedError();
    return this.account;
  }

  private async call<T>(contract: Contract, method: string, args: unknown[] = []): Promise<T> {
    return (await contract.call(method, args as never)) as T;
  }

  /** Sends a multicall and waits for acceptance; throws on revert. */
  async execute(calls: Call[]): Promise<TxResult> {
    const account = this.requireAccount();
    const { transaction_hash } = await account.execute(calls);
    const receipt = await this.provider.waitForTransaction(transaction_hash);
    if (!receipt.isSuccess()) {
      const reason = receipt.isReverted() ? receipt.value.revert_reason : receipt.statusReceipt;
      throw new Error(`transaction ${transaction_hash} failed: ${reason}`);
    }
    return { transactionHash: transaction_hash, receipt };
  }

  private gameCall(entrypoint: string, calldata: (bigint | number | string)[]): Call {
    return {
      contractAddress: this.deployment.game,
      entrypoint,
      calldata: calldata.map((c) => num.toHex(c)),
    };
  }

  private static eventsOf(
    receipt: GetTransactionReceiptResponse,
  ): { from_address: string; keys: string[]; data: string[] }[] {
    const value = receipt.value as {
      events?: { from_address: string; keys: string[]; data: string[] }[];
    };
    return value.events ?? [];
  }

  private findMatchCreated(receipt: GetTransactionReceiptResponse): bigint {
    for (const e of BurrowBrawlClient.eventsOf(receipt)) {
      if (
        toBig(e.from_address) === toBig(this.deployment.game) &&
        toBig(e.keys[0]) === toBig(SEL_MATCH_CREATED)
      ) {
        return toBig(e.keys[1]);
      }
    }
    throw new Error('MatchCreated event not found');
  }

  // ------------------------------------------------------------------ game reads

  async matchCount(): Promise<number> {
    return toNum(await this.call(this.gameContract, 'match_count'));
  }

  async getMatch(matchId: bigint): Promise<MatchInfo> {
    return decodeMatchInfo(
      await this.call<RawMatchInfo>(this.gameContract, 'get_match', [matchId]),
    );
  }

  async getSnapshot(matchId: bigint): Promise<RawSnapshot> {
    return this.call<RawSnapshot>(this.gameContract, 'get_snapshot', [matchId]);
  }

  async getTurn(matchId: bigint, turn: number): Promise<PlayedTurn> {
    const raw = await this.call<RawTurnRecord>(this.gameContract, 'get_turn', [matchId, turn]);
    return decodeTurnRecord(turn, raw);
  }

  async getTurns(matchId: bigint, from: number, to: number): Promise<PlayedTurn[]> {
    const out: PlayedTurn[] = [];
    for (let t = from; t < to; t += 1) out.push(await this.getTurn(matchId, t));
    return out;
  }

  async openDuels(): Promise<bigint[]> {
    const raw = await this.call<unknown[]>(this.gameContract, 'open_duels');
    return raw.map(toBig);
  }

  async matchOfToken(tokenId: string): Promise<bigint> {
    return toBig(await this.call(this.gameContract, 'match_of_token', [tokenId]));
  }

  async playerName(tokenId: string): Promise<string> {
    if (toBig(tokenId) === 0n) return '';
    return decodeShortString(await this.call(this.gameContract, 'player_name', [tokenId]));
  }

  async score(tokenId: string): Promise<number> {
    return toNum(await this.call(this.gameContract, 'score', [tokenId]));
  }

  async gameOver(tokenId: string): Promise<boolean> {
    return toBool(await this.call(this.gameContract, 'game_over', [tokenId]));
  }

  async ownerOf(tokenId: string): Promise<string> {
    return toHex(await this.call(this.gameContract, 'owner_of', [toBig(tokenId)]));
  }

  async turnTimeout(): Promise<number> {
    return toNum(await this.call(this.gameContract, 'turn_timeout'));
  }

  async rulesets(): Promise<RulesetInfo[]> {
    const count = toNum(await this.call(this.gameContract, 'settings_count'));
    const out: RulesetInfo[] = [];
    for (let id = 1; id <= count; id += 1) {
      const d = await this.call<{
        name: string;
        description: string;
        settings: { name: unknown; value: unknown }[];
      }>(this.gameContract, 'settings_details', [id]);
      out.push({
        id,
        name: d.name,
        description: d.description,
        molesPerTeam: toNum(d.settings[0]?.value ?? 1),
        difficulty: toNum(d.settings[1]?.value ?? 1),
      });
    }
    return out;
  }

  // ------------------------------------------------------------------ game writes

  /** Mints a game token and starts a solo match against the CPU. One transaction. */
  async mintAndStartSolo(playerName: string, rulesetId: number): Promise<bigint> {
    const { receipt } = await this.execute([
      this.gameCall('mint_and_start_solo', [encodeShortString(playerName), rulesetId]),
    ]);
    return this.findMatchCreated(receipt);
  }

  /** Starts a solo match with an existing token (e.g. one minted by the Arena). */
  async startSolo(tokenId: string): Promise<bigint> {
    const { receipt } = await this.execute([this.gameCall('start_solo', [tokenId])]);
    return this.findMatchCreated(receipt);
  }

  async mintAndCreateDuel(playerName: string, rulesetId: number): Promise<bigint> {
    const { receipt } = await this.execute([
      this.gameCall('mint_and_create_duel', [encodeShortString(playerName), rulesetId]),
    ]);
    return this.findMatchCreated(receipt);
  }

  async mintAndJoinDuel(matchId: bigint, playerName: string): Promise<TxResult> {
    return this.execute([
      this.gameCall('mint_and_join_duel', [matchId, encodeShortString(playerName)]),
    ]);
  }

  async playTurn(matchId: bigint, action: TurnAction): Promise<TxResult> {
    return this.execute([this.gameCall('play_turn', [matchId, ...actionFelts(action)])]);
  }

  async resign(matchId: bigint): Promise<TxResult> {
    return this.execute([this.gameCall('resign', [matchId])]);
  }

  async claimTimeout(matchId: bigint): Promise<TxResult> {
    return this.execute([this.gameCall('claim_timeout', [matchId])]);
  }

  async cancelDuel(matchId: bigint): Promise<TxResult> {
    return this.execute([this.gameCall('cancel_duel', [matchId])]);
  }

  // ------------------------------------------------------------------ ERC20 helpers

  async balanceOf(token: string, owner: string): Promise<bigint> {
    const erc20 = new Contract({
      abi: FAUCET_TOKEN_ABI,
      address: token,
      providerOrAccount: this.provider,
    });
    return toBig(await this.call(erc20, 'balance_of', [owner]));
  }

  approveCall(token: string, spender: string, amount: bigint): Call {
    return {
      contractAddress: token,
      entrypoint: 'approve',
      calldata: [spender, ...u256(amount)].map((c) => num.toHex(c)),
    };
  }

  /** Devnet/testnet only: drips entry-token from the open faucet. */
  async faucet(amount: bigint): Promise<TxResult> {
    return this.execute([
      {
        contractAddress: this.deployment.entryToken,
        entrypoint: 'faucet',
        calldata: u256(amount).map((c) => num.toHex(c)),
      },
    ]);
  }

  // ------------------------------------------------------------------ Arena (P2E)

  async seasonCount(): Promise<number> {
    return toNum(await this.call(this.arenaContract, 'season_count'));
  }

  async season(id: number): Promise<SeasonInfo> {
    const s = await this.call<Record<string, unknown>>(this.arenaContract, 'season', [id]);
    return {
      id,
      entryToken: toHex(s.entry_token),
      entryFee: toBig(s.entry_fee),
      settingsId: toNum(s.settings_id),
      start: toNum(s.start),
      end: toNum(s.end),
      submissionPeriod: toNum(s.submission_period),
      prizePool: toBig(s.prize_pool),
      entries: toNum(s.entries),
      paidPlaces: toNum(s.paid_places),
    };
  }

  async prizeShare(seasonId: number, position: number): Promise<number> {
    return toNum(await this.call(this.arenaContract, 'prize_share', [seasonId, position]));
  }

  async leaderboard(seasonId: number, count = 10): Promise<LeaderboardRow[]> {
    const rows = await this.call<{ id: unknown; score: unknown }[]>(
      this.arenaContract,
      'get_top_leaderboard_entries',
      [seasonId, count],
    );
    return rows.map((r, i) => ({ position: i + 1, tokenId: toHex(r.id), score: toNum(r.score) }));
  }

  async seasonOfToken(tokenId: string): Promise<number> {
    return toNum(await this.call(this.arenaContract, 'season_of_token', [tokenId]));
  }

  async rewardClaimed(tokenId: string): Promise<boolean> {
    return toBool(await this.call(this.arenaContract, 'reward_claimed', [tokenId]));
  }

  async rewardPerPoint(): Promise<bigint> {
    return toBig(await this.call(this.arenaContract, 'reward_per_point'));
  }

  /** Approves the entry fee and enters the season; returns the minted game token id. */
  async enterArena(seasonId: number, playerName: string): Promise<string> {
    const s = await this.season(seasonId);
    const calls: Call[] = [];
    if (s.entryFee > 0n)
      calls.push(this.approveCall(s.entryToken, this.deployment.arena, s.entryFee));
    calls.push({
      contractAddress: this.deployment.arena,
      entrypoint: 'enter',
      calldata: [num.toHex(seasonId), num.toHex(encodeShortString(playerName))],
    });
    const { receipt } = await this.execute(calls);
    for (const e of BurrowBrawlClient.eventsOf(receipt)) {
      if (
        toBig(e.from_address) === toBig(this.deployment.arena) &&
        toBig(e.keys[0]) === toBig(SEL_ENTERED)
      ) {
        return toHex(e.data[0]);
      }
    }
    throw new Error('Entered event not found');
  }

  async submitScore(tokenId: string): Promise<TxResult> {
    return this.execute([
      { contractAddress: this.deployment.arena, entrypoint: 'submit_score', calldata: [tokenId] },
    ]);
  }

  async claimReward(tokenId: string): Promise<TxResult> {
    return this.execute([
      { contractAddress: this.deployment.arena, entrypoint: 'claim_reward', calldata: [tokenId] },
    ]);
  }

  async claimPrize(seasonId: number, position: number): Promise<TxResult> {
    return this.execute([
      {
        contractAddress: this.deployment.arena,
        entrypoint: 'claim_prize',
        calldata: [num.toHex(seasonId), num.toHex(position)],
      },
    ]);
  }

  // ------------------------------------------------------------------ Wager (P2P)

  async wager(matchId: bigint): Promise<WagerView> {
    const w = await this.call<Record<string, unknown>>(this.wagerContract, 'wager', [matchId]);
    return {
      status: toNum(w.status),
      token: toHex(w.token),
      stake: toBig(w.stake),
      host: toHex(w.host),
      guest: toHex(w.guest),
    };
  }

  async rakeBps(): Promise<number> {
    return toNum(await this.call(this.wagerContract, 'rake_bps'));
  }

  /** Approves and escrows `stake`, mints the host token and opens the duel. One transaction. */
  async createWager(playerName: string, rulesetId: number, stake: bigint): Promise<bigint> {
    const { receipt } = await this.execute([
      this.approveCall(this.deployment.entryToken, this.deployment.wager, stake),
      {
        contractAddress: this.deployment.wager,
        entrypoint: 'create',
        calldata: [
          encodeShortString(playerName),
          BigInt(rulesetId),
          toBig(this.deployment.entryToken),
          ...u256(stake),
        ].map((c) => num.toHex(c)),
      },
    ]);
    return this.findMatchCreated(receipt);
  }

  async acceptWager(matchId: bigint, playerName: string): Promise<TxResult> {
    const w = await this.wager(matchId);
    return this.execute([
      this.approveCall(w.token, this.deployment.wager, w.stake),
      {
        contractAddress: this.deployment.wager,
        entrypoint: 'accept',
        calldata: [num.toHex(matchId), num.toHex(encodeShortString(playerName))],
      },
    ]);
  }

  async settleWager(matchId: bigint): Promise<TxResult> {
    return this.execute([
      {
        contractAddress: this.deployment.wager,
        entrypoint: 'settle',
        calldata: [num.toHex(matchId)],
      },
    ]);
  }

  async cancelWager(matchId: bigint): Promise<TxResult> {
    return this.execute([
      {
        contractAddress: this.deployment.wager,
        entrypoint: 'cancel',
        calldata: [num.toHex(matchId)],
      },
    ]);
  }
}
