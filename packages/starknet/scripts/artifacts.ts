import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Artifacts, ContractArtifact } from '../src/deploy.js';

const here = dirname(fileURLToPath(import.meta.url));
export const TARGET_DIR = resolve(here, '../../../contracts/target/dev');

function load(name: string): ContractArtifact {
  const read = (suffix: string): unknown =>
    JSON.parse(readFileSync(resolve(TARGET_DIR, `burrow_brawl_${name}.${suffix}.json`), 'utf8'));
  return {
    sierra: read('contract_class') as ContractArtifact['sierra'],
    casm: read('compiled_contract_class') as ContractArtifact['casm'],
  };
}

/** Loads Sierra + CASM for every contract from `contracts/target/dev`. */
export function loadArtifacts(): Artifacts {
  return {
    Engine: load('Engine'),
    BurrowBrawl: load('BurrowBrawl'),
    Arena: load('Arena'),
    Wager: load('Wager'),
    RewardToken: load('RewardToken'),
    FaucetToken: load('FaucetToken'),
  };
}
