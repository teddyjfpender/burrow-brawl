/** Addresses of a Burrow Brawl deployment. Serialized as `deployment.json`. */
export interface Deployment {
  readonly network: string;
  readonly chainId: string;
  readonly rpcUrl: string;
  /** BurrowBrawl game contract (also the EGS game token). */
  readonly game: string;
  /** Arena metagame (P2E seasons). */
  readonly arena: string;
  /** Wager escrow (P2P stakes). */
  readonly wager: string;
  /** ERC20 used for Arena entry fees and wager stakes. */
  readonly entryToken: string;
  readonly entryTokenSymbol: string;
  /** GRUB reward token. */
  readonly rewardToken: string;
  readonly engineClassHash: string;
}

function isString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

/** Validates an untrusted JSON value as a {@link Deployment}. */
export function parseDeployment(value: unknown): Deployment {
  if (typeof value !== 'object' || value === null)
    throw new TypeError('deployment must be an object');
  const v = value as Record<string, unknown>;
  const keys = [
    'network',
    'chainId',
    'rpcUrl',
    'game',
    'arena',
    'wager',
    'entryToken',
    'entryTokenSymbol',
    'rewardToken',
    'engineClassHash',
  ] as const;
  for (const k of keys) {
    if (!isString(v[k])) throw new TypeError(`deployment.${k} must be a non-empty string`);
  }
  return v as unknown as Deployment;
}
