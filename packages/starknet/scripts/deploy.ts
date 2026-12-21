/**
 * Deploys the full stack and writes `deployments/<network>.json` plus
 * `apps/web/public/deployment.json`.
 *
 *   STARKNET_RPC=http://127.0.0.1:5050/rpc \
 *   DEPLOYER_ADDRESS=0x... DEPLOYER_PRIVATE_KEY=0x... \
 *   NETWORK=devnet pnpm --filter @burrow-brawl/starknet deploy
 *
 * With no deployer configured it uses starknet-devnet's first predeployed
 * account (`--seed 0`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Account, RpcProvider } from 'starknet';
import { deployBurrowBrawl } from '../src/deploy.js';
import { loadArtifacts } from './artifacts.js';

const DEVNET_SEED0_ADDRESS = '0x064b48806902a367c8598f4f95c305e8c1a1acba5f082d294a43793113115691';
const DEVNET_SEED0_KEY = '0x0000000000000000000000000000000071d7bb07b9a64f6f78ac4c816aff4da9';

const here = dirname(fileURLToPath(import.meta.url));
const network = process.env.NETWORK ?? 'devnet';
const rpcUrl = process.env.STARKNET_RPC ?? 'http://127.0.0.1:5050/rpc';
const address = process.env.DEPLOYER_ADDRESS ?? DEVNET_SEED0_ADDRESS;
const privateKey = process.env.DEPLOYER_PRIVATE_KEY ?? DEVNET_SEED0_KEY;
if (network !== 'devnet' && (!process.env.DEPLOYER_ADDRESS || !process.env.DEPLOYER_PRIVATE_KEY)) {
  throw new Error('DEPLOYER_ADDRESS and DEPLOYER_PRIVATE_KEY are required outside devnet');
}

const provider = new RpcProvider({ nodeUrl: rpcUrl });
const account = new Account({ provider, address, signer: privateKey });
const chainId = await provider.getChainId();
const deployment = await deployBurrowBrawl(account, loadArtifacts(), {
  network,
  rpcUrl: process.env.PUBLIC_RPC ?? rpcUrl,
  chainId,
  baseUri: process.env.BASE_URI ?? 'https://burrow-brawl.invalid/token/',
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173/',
  log: (m) => process.stdout.write(`${m}\n`),
});

const json = `${JSON.stringify(deployment, null, 2)}\n`;
const outDir = resolve(here, '../../../deployments');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, `${network}.json`), json);
const webPublic = resolve(here, '../../../apps/web/public');
mkdirSync(webPublic, { recursive: true });
writeFileSync(resolve(webPublic, 'deployment.json'), json);
process.stdout.write(
  `deployment written to deployments/${network}.json and apps/web/public/deployment.json\n`,
);
