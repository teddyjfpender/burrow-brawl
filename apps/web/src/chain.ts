import {
  BurrowBrawlClient,
  StarknetBackend,
  parseDeployment,
  type Deployment,
} from '@burrow-brawl/starknet';
import { Account, RpcProvider, WalletAccount, type AccountInterface } from 'starknet';

/** starknet-devnet `--seed 0` predeployed accounts (public test keys). */
const DEVNET_ACCOUNTS = [
  {
    address: '0x064b48806902a367c8598f4f95c305e8c1a1acba5f082d294a43793113115691',
    key: '0x71d7bb07b9a64f6f78ac4c816aff4da9',
  },
  {
    address: '0x078662e7352d062084b0010068b99288486c2d8b914f6e2a55ce945f8792c8b1',
    key: '0xe1406455b7d66b1690803be066cbe5e',
  },
] as const;

export interface InjectedWallet {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly provider: unknown;
}

/** Finds browser-extension wallets exposing a `window.starknet*` object. */
export function detectWallets(): InjectedWallet[] {
  const w = window as unknown as Record<string, unknown>;
  const out: InjectedWallet[] = [];
  const seen = new Set<unknown>();
  for (const key of Object.keys(w)) {
    if (!key.startsWith('starknet')) continue;
    const obj = w[key];
    if (!obj || typeof obj !== 'object' || seen.has(obj)) continue;
    const o = obj as { id?: unknown; name?: unknown; icon?: unknown; request?: unknown };
    if (typeof o.request !== 'function') continue;
    seen.add(obj);
    out.push({
      id: typeof o.id === 'string' ? o.id : key,
      name: typeof o.name === 'string' ? o.name : key,
      icon: typeof o.icon === 'string' ? o.icon : '',
      provider: obj,
    });
  }
  return out;
}

/**
 * Chain connectivity for the app: the deployment, an RPC provider, the typed
 * client and the {@link StarknetBackend}. Wallet connection is optional; reads
 * work without one.
 */
export class ChainService {
  readonly deployment: Deployment;
  readonly provider: RpcProvider;
  readonly client: BurrowBrawlClient;
  readonly backend: StarknetBackend;
  private readonly listeners = new Set<() => void>();

  private constructor(deployment: Deployment) {
    this.deployment = deployment;
    this.provider = new RpcProvider({ nodeUrl: deployment.rpcUrl });
    this.client = new BurrowBrawlClient(deployment, this.provider);
    this.backend = new StarknetBackend(this.client);
  }

  /** Loads `/deployment.json`; resolves `null` when the app runs offline-only. */
  static async load(): Promise<ChainService | null> {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}deployment.json`, { cache: 'no-store' });
      if (!res.ok) return null;
      return new ChainService(parseDeployment(await res.json()));
    } catch {
      return null;
    }
  }

  get isDevnet(): boolean {
    return this.deployment.network === 'devnet';
  }

  get address(): string | undefined {
    return this.client.address;
  }

  devAccounts(): readonly { address: string }[] {
    return this.isDevnet ? DEVNET_ACCOUNTS : [];
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(account: AccountInterface | undefined): void {
    this.client.connect(account);
    for (const fn of this.listeners) fn();
  }

  async connectWallet(wallet: InjectedWallet): Promise<void> {
    // Injected extensions expose the v4/v5 window object; WalletAccountV6 needs get-starknet v6.
    /* eslint-disable @typescript-eslint/no-deprecated */
    type WalletProvider = Parameters<typeof WalletAccount.connect>[1];
    const account = await WalletAccount.connect(this.provider, wallet.provider as WalletProvider);
    /* eslint-enable @typescript-eslint/no-deprecated */
    this.set(account);
  }

  connectDevAccount(index: number): void {
    const a = DEVNET_ACCOUNTS[index];
    if (!a || !this.isDevnet) throw new Error('dev accounts exist only on devnet');
    this.set(new Account({ provider: this.provider, address: a.address, signer: a.key }));
  }

  disconnect(): void {
    this.set(undefined);
  }
}

export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function formatToken(v: bigint, decimals = 18, digits = 2): string {
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = ((abs % base) * 10n ** BigInt(digits)) / base;
  return `${neg ? '-' : ''}${whole.toString()}${digits > 0 ? `.${frac.toString().padStart(digits, '0')}` : ''}`;
}

export function parseToken(text: string, decimals = 18): bigint {
  const [w = '0', f = ''] = text.trim().split('.');
  if (!/^\d*$/.test(w) || !/^\d*$/.test(f)) throw new Error('invalid amount');
  return (
    BigInt(w || '0') * 10n ** BigInt(decimals) +
    BigInt((f + '0'.repeat(decimals)).slice(0, decimals) || '0')
  );
}
