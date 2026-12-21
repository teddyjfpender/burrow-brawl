/**
 * End-to-end against a running starknet-devnet:
 *
 * Requires starknet-devnet >= 0.10 (Sierra 1.10 / Cairo 2.22 support).
 *
 *   starknet-devnet --seed 0 --port 5050 &
 *   (cd contracts && scarb build) && pnpm --filter @burrow-brawl/starknet test:e2e
 */
import {
  MatchStatus,
  WeaponId,
  chooseCpuAction,
  cloneState,
  createMatch,
  replayTurn,
  stateDigest,
  type GameState,
  type TurnAction,
} from '@burrow-brawl/engine';
import { Account, RpcProvider } from 'starknet';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadArtifacts } from '../../scripts/artifacts.js';
import { StarknetBackend } from '../../src/backend.js';
import { BurrowBrawlClient } from '../../src/client.js';
import { snapshotToState } from '../../src/codec.js';
import { deployBurrowBrawl } from '../../src/deploy.js';
import type { Deployment } from '../../src/deployment.js';

const RPC = process.env.STARKNET_RPC ?? 'http://127.0.0.1:5050/rpc';
const ACCOUNTS = [
  [
    '0x064b48806902a367c8598f4f95c305e8c1a1acba5f082d294a43793113115691',
    '0x71d7bb07b9a64f6f78ac4c816aff4da9',
  ],
  [
    '0x078662e7352d062084b0010068b99288486c2d8b914f6e2a55ce945f8792c8b1',
    '0xe1406455b7d66b1690803be066cbe5e',
  ],
] as const;
const ONE = 10n ** 18n;

const provider = new RpcProvider({ nodeUrl: RPC });
const accounts = ACCOUNTS.map(([address, signer]) => new Account({ provider, address, signer }));
let deployment: Deployment;
const clientFor = (i: number): BurrowBrawlClient =>
  new BurrowBrawlClient(deployment, provider, accounts[i]);

const shot = (s: GameState): TurnAction => {
  // Let the CPU brain aim for us too: a strong, deterministic player-0 action.
  const a = chooseCpuAction(cloneState(s)); // on a copy: the AI advances the RNG
  return a.weapon === WeaponId.Skip ? { ...a, weapon: WeaponId.Bazooka, aim: 30, power: 60 } : a;
};

const enabled = process.env.E2E === '1';

beforeAll(async () => {
  if (!enabled) return;
  deployment = await deployBurrowBrawl(accounts[0]!, loadArtifacts(), {
    network: 'devnet',
    rpcUrl: RPC,
    chainId: await provider.getChainId(),
    baseUri: 'https://example.invalid/',
    clientUrl: 'http://localhost:5173/',
    openingSeason: {
      entryFee: 5n * ONE,
      settingsId: 4,
      durationSeconds: 3600,
      submissionPeriodSeconds: 60,
      prizeSharesBps: [10000],
    },
  });
});

describe.skipIf(!enabled)('devnet', () => {
  it('plays a solo match on chain bit-identically to the TS engine', async () => {
    const c = clientFor(0);
    const backend = new StarknetBackend(c);
    const id = await backend.startSolo({ rulesetId: 4, playerName: 'Digger' });
    const info = await c.getMatch(BigInt(id));
    const local = createMatch(info.seed, {
      mode: info.mode,
      molesPerTeam: info.molesPerTeam,
      difficulty: info.difficulty,
    });

    let view = await backend.getMatch(id);
    expect(stateDigest(view.state!)).toEqual(stateDigest(local));

    for (let i = 0; i < 3 && local.status === MatchStatus.Active; i += 1) {
      const action = shot(local);
      const played = await backend.playTurn(id, action);
      for (const p of played) {
        expect(p.team).toBe(local.currentTeam);
        replayTurn(local, p);
      }
      view = await backend.getMatch(id);
      expect(stateDigest(view.state!)).toEqual(stateDigest(local));
      expect(snapshotToState(await c.getSnapshot(BigInt(id)))?.terrain.toWords()).toEqual(
        local.terrain.toWords(),
      );
    }
  });

  it('runs a wagered P2P duel and settles the stake', async () => {
    const [host, guest] = [clientFor(0), clientFor(1)];
    await host.faucet(100n * ONE);
    await guest.faucet(100n * ONE);
    const id = await host.createWager('Host', 4, 20n * ONE);
    expect(
      (await new StarknetBackend(guest).listOpenDuels()).some((m) => m.id === id.toString()),
    ).toBe(true);
    await guest.acceptWager(id, 'Guest');
    const m = await host.getMatch(id);
    expect(m.status).toBe(1);
    const before = await guest.balanceOf(deployment.entryToken, guest.address!);
    const loser = m.currentTeam === 0 ? host : guest;
    const winner = loser === host ? guest : host;
    await loser.resign(id);
    await winner.settleWager(id);
    const w = await host.wager(id);
    expect(w.status).toBe(3);
    const after = await guest.balanceOf(deployment.entryToken, guest.address!);
    expect(after - before).toBe(winner === guest ? 39n * ONE : 0n);
  });

  it('enters the Arena (P2E), finishes a run and claims GRUB', async () => {
    const c = clientFor(1);
    await c.faucet(10n * ONE);
    const tokenId = await c.enterArena(1, 'Runner');
    const id = await c.startSolo(tokenId);
    await c.resign(id);
    expect(await c.gameOver(tokenId)).toBe(true);
    await c.submitScore(tokenId);
    const board = await c.leaderboard(1, 5);
    expect(board.some((r) => BigInt(r.tokenId) === BigInt(tokenId))).toBe(true);
    const score = await c.score(tokenId);
    if (score > 0) {
      await c.claimReward(tokenId);
      expect(await c.balanceOf(deployment.rewardToken, c.address!)).toBe(
        BigInt(score) * (await c.rewardPerPoint()),
      );
    }
  });
});
