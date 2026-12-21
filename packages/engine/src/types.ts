import type { Terrain } from './terrain.js';
import type { WeaponId } from './weapons.js';

export type Facing = 1 | -1;

/** Movement command kinds. Numeric values are part of the on-chain ABI. */
export enum MoveKind {
  WalkLeft = 0,
  WalkRight = 1,
  Jump = 2,
  Backflip = 3,
  FaceLeft = 4,
  FaceRight = 5,
}

export interface Move {
  readonly kind: MoveKind;
  /** Steps for walk moves; ignored otherwise (use 1). */
  readonly count: number;
}

/** One player's turn. Serialized verbatim into calldata. */
export interface TurnAction {
  readonly moves: readonly Move[];
  readonly weapon: WeaponId;
  readonly facing: Facing;
  /** Degrees in [-90, 90], positive is up. */
  readonly aim: number;
  /** 0..100 */
  readonly power: number;
  /** Fuse seconds 1..5 (grenade / cluster). */
  readonly fuse: number;
  /** Target cell for air strike / teleport. */
  readonly targetX: number;
  readonly targetY: number;
}

export interface Mole {
  readonly id: number;
  readonly team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  alive: boolean;
  grounded: boolean;
  facing: Facing;
}

export type ProjectileKind = 'bazooka' | 'grenade' | 'cluster' | 'bomblet' | 'dynamite' | 'missile';

export interface Projectile {
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Remaining fuse ticks; 0 = no fuse. */
  fuse: number;
  age: number;
  /** Shooter mole index or -1. */
  owner: number;
  alive: boolean;
}

export interface TeamState {
  /** Ammo per weapon; 255 = unlimited. */
  ammo: number[];
  /** Local index of the next mole to try when this team's turn begins. */
  nextMole: number;
  /** Damage dealt to the other team (score input). */
  damageDealt: number;
}

export enum MatchMode {
  Solo = 0,
  Duel = 1,
}

export enum Difficulty {
  Easy = 0,
  Normal = 1,
  Hard = 2,
}

export interface MatchConfig {
  readonly mode: MatchMode;
  readonly molesPerTeam: number;
  readonly difficulty: Difficulty;
}

export enum MatchStatus {
  Active = 1,
  Finished = 2,
}

/** `winner`: team index, or `DRAW`, or `NO_WINNER` while active. */
export const NO_WINNER = 255;
export const DRAW = 2;

export interface GameState {
  readonly config: MatchConfig;
  terrain: Terrain;
  moles: Mole[];
  teams: TeamState[];
  turn: number;
  currentTeam: number;
  activeMole: number;
  wind: number;
  rngState: bigint;
  status: MatchStatus;
  winner: number;
}

/** Things a renderer or audio layer may want to react to. Pure data. */
export type SimEvent =
  | { readonly type: 'fire'; readonly weapon: WeaponId; readonly mole: number }
  | {
      readonly type: 'explosion';
      readonly x: number;
      readonly y: number;
      readonly radius: number;
    }
  | { readonly type: 'damage'; readonly mole: number; readonly amount: number }
  | { readonly type: 'death'; readonly mole: number }
  | { readonly type: 'drown'; readonly mole: number }
  | { readonly type: 'splash'; readonly x: number }
  | { readonly type: 'bounce'; readonly x: number; readonly y: number }
  | { readonly type: 'land'; readonly mole: number; readonly fallDamage: number }
  | { readonly type: 'jump'; readonly mole: number }
  | {
      readonly type: 'hitscan';
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
    }
  | { readonly type: 'whack'; readonly mole: number }
  | { readonly type: 'teleport'; readonly mole: number; readonly ok: boolean }
  | { readonly type: 'burrow'; readonly mole: number; readonly x0: number; readonly x1: number };
