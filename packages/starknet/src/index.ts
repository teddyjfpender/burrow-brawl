/**
 * @burrow-brawl/starknet — typed client, backend and deployment helpers for
 * the Burrow Brawl contracts (EGS game token, Arena P2E, Wager P2P).
 */
export * from './abi/index.js';
export { StarknetBackend } from './backend.js';
export {
  BurrowBrawlClient,
  NotConnectedError,
  type LeaderboardRow,
  type RulesetInfo,
  type SeasonInfo,
  type TxResult,
  type WagerView,
} from './client.js';
export {
  ChainMatchStatus,
  actionCalldata,
  actionFelts,
  decodeMatchInfo,
  decodeShortString,
  decodeTurnRecord,
  encodeShortString,
  packAmmo,
  packMoves,
  snapshotToState,
  toBig,
  toHex,
  toNum,
  unpackAmmo,
  unpackMoves,
  type MatchInfo,
  type RawMatchInfo,
  type RawMole,
  type RawSnapshot,
  type RawTeam,
  type RawTurnRecord,
} from './codec.js';
export {
  deployBurrowBrawl,
  selector,
  shortString,
  toByteArray,
  type Artifacts,
  type ContractArtifact,
  type DeployOptions,
} from './deploy.js';
export { parseDeployment, type Deployment } from './deployment.js';
