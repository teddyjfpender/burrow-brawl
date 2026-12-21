import { hash, type Account, type CompiledSierra, type CompiledSierraCasm } from 'starknet';
import { encodeShortString } from './codec.js';
import type { Deployment } from './deployment.js';

/** Sierra + CASM of one contract, as produced by `scarb build`. */
export interface ContractArtifact {
  readonly sierra: CompiledSierra;
  readonly casm: CompiledSierraCasm;
}

export interface Artifacts {
  readonly Engine: ContractArtifact;
  readonly BurrowBrawl: ContractArtifact;
  readonly Arena: ContractArtifact;
  readonly Wager: ContractArtifact;
  readonly RewardToken: ContractArtifact;
  readonly FaucetToken: ContractArtifact;
}

export interface DeployOptions {
  readonly network: string;
  readonly rpcUrl: string;
  readonly chainId: string;
  readonly baseUri: string;
  readonly clientUrl: string;
  /** Use this ERC20 for fees/stakes instead of deploying a faucet token. */
  readonly entryToken?: { readonly address: string; readonly symbol: string };
  /** Wager rake in basis points (default 250). */
  readonly rakeBps?: number;
  /** GRUB minted per score point, 18 decimals (default 0.01 GRUB). */
  readonly rewardPerPoint?: bigint;
  /** Create an opening Arena season (default true). */
  readonly openingSeason?: {
    readonly entryFee: bigint;
    readonly settingsId: number;
    readonly durationSeconds: number;
    readonly submissionPeriodSeconds: number;
    readonly prizeSharesBps: readonly number[];
  } | null;
  readonly log?: (msg: string) => void;
}

const u256 = (v: bigint): string[] => [
  (v & ((1n << 128n) - 1n)).toString(),
  (v >> 128n).toString(),
];

async function declare(
  account: Account,
  name: string,
  a: ContractArtifact,
  log: (m: string) => void,
): Promise<string> {
  const res = await account.declareIfNot({ contract: a.sierra, casm: a.casm });
  if (res.transaction_hash) await account.provider.waitForTransaction(res.transaction_hash);
  log(`declared ${name}: ${res.class_hash}`);
  return res.class_hash;
}

async function deploy(
  account: Account,
  name: string,
  classHash: string,
  calldata: (string | bigint | number)[],
  log: (m: string) => void,
): Promise<string> {
  const res = await account.deployContract({
    classHash,
    constructorCalldata: calldata.map((c) => (typeof c === 'string' ? c : c.toString())),
  });
  await account.provider.waitForTransaction(res.transaction_hash);
  const address = res.contract_address;
  log(`deployed ${name}: ${address}`);
  return address;
}

/**
 * Declares and deploys the full Burrow Brawl stack and wires permissions:
 * Engine (declared only), BurrowBrawl, RewardToken, Arena, Wager and — when no
 * entry token is supplied — a FaucetToken for devnets/testnets.
 */
export async function deployBurrowBrawl(
  account: Account,
  artifacts: Artifacts,
  options: DeployOptions,
): Promise<Deployment> {
  const log = options.log ?? (() => undefined);
  const owner = account.address;
  const engineClassHash = await declare(account, 'Engine', artifacts.Engine, log);
  const gameClass = await declare(account, 'BurrowBrawl', artifacts.BurrowBrawl, log);
  const arenaClass = await declare(account, 'Arena', artifacts.Arena, log);
  const wagerClass = await declare(account, 'Wager', artifacts.Wager, log);
  const rewardClass = await declare(account, 'RewardToken', artifacts.RewardToken, log);

  const game = await deploy(
    account,
    'BurrowBrawl',
    gameClass,
    [
      owner,
      owner,
      ...toByteArray(options.baseUri),
      ...toByteArray(options.clientUrl),
      engineClassHash,
    ],
    log,
  );

  let entryToken = options.entryToken?.address;
  let entryTokenSymbol = options.entryToken?.symbol ?? 'tUSD';
  if (!entryToken) {
    const faucetClass = await declare(account, 'FaucetToken', artifacts.FaucetToken, log);
    entryToken = await deploy(
      account,
      'FaucetToken',
      faucetClass,
      [...toByteArray('Test USD'), ...toByteArray('tUSD')],
      log,
    );
    entryTokenSymbol = 'tUSD';
  }

  const rewardToken = await deploy(account, 'RewardToken', rewardClass, [owner], log);
  const perPoint = options.rewardPerPoint ?? 10n ** 16n;
  const arena = await deploy(
    account,
    'Arena',
    arenaClass,
    [owner, game, rewardToken, ...u256(perPoint)],
    log,
  );
  const wager = await deploy(
    account,
    'Wager',
    wagerClass,
    [owner, game, owner, options.rakeBps ?? 250],
    log,
  );

  const setMinter = await account.execute([
    { contractAddress: rewardToken, entrypoint: 'set_minter', calldata: [arena, '1'] },
  ]);
  await account.provider.waitForTransaction(setMinter.transaction_hash);
  log('arena authorised to mint GRUB');

  const season =
    options.openingSeason === undefined
      ? {
          entryFee: 10n * 10n ** 18n,
          settingsId: 2,
          durationSeconds: 30 * 24 * 3600,
          submissionPeriodSeconds: 24 * 3600,
          prizeSharesBps: [5000, 3000, 2000],
        }
      : options.openingSeason;
  if (season) {
    const block = await account.provider.getBlock('latest');
    const start = block.timestamp;
    const tx = await account.execute([
      {
        contractAddress: arena,
        entrypoint: 'create_season',
        calldata: [
          entryToken,
          ...u256(season.entryFee),
          season.settingsId.toString(),
          start.toString(),
          (start + season.durationSeconds).toString(),
          season.submissionPeriodSeconds.toString(),
          season.prizeSharesBps.length.toString(),
          ...season.prizeSharesBps.map(String),
        ],
      },
    ]);
    await account.provider.waitForTransaction(tx.transaction_hash);
    log('opening arena season created');
  }

  return {
    network: options.network,
    chainId: options.chainId,
    rpcUrl: options.rpcUrl,
    game,
    arena,
    wager,
    entryToken,
    entryTokenSymbol,
    rewardToken,
    engineClassHash,
  };
}

/** Cairo `ByteArray` Serde: `[n_full_words, ...words(31 bytes), pending_word, pending_len]`. */
export function toByteArray(text: string): string[] {
  const bytes = new TextEncoder().encode(text);
  const full = Math.floor(bytes.length / 31);
  const out: string[] = [full.toString()];
  const word = (slice: Uint8Array): string => {
    let v = 0n;
    for (const b of slice) v = (v << 8n) | BigInt(b);
    return v.toString();
  };
  for (let i = 0; i < full; i += 1) out.push(word(bytes.slice(i * 31, i * 31 + 31)));
  const rest = bytes.slice(full * 31);
  out.push(word(rest), rest.length.toString());
  return out;
}

/** Felt for a short string (re-exported for scripts). */
export const shortString = (s: string): string => encodeShortString(s).toString();
export const selector = (name: string): string => hash.getSelectorFromName(name);
