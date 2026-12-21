/**
 * World constants. Normative values live in `docs/ENGINE_SPEC.md` §2 and are
 * mirrored by `contracts/src/engine/constants.cairo`.
 */

/** Terrain width in cells. */
export const W = 256;
/** Terrain height in cells. */
export const H = 128;
/** Sub-units per cell. Positions and velocities are expressed in sub-units. */
export const SUB = 16384;
/** Any body whose feet (or projectile) is at or below this row is in the water. */
export const WATER_ROW = 118;
/** Simulation ticks per second of game time. */
export const TICKS_PER_SECOND = 100;
export const GRAVITY = 60;
export const MAX_SPEED = 16384;
export const WIND_MAX = 20;

export const MOLE_HEIGHT = 4;
export const MOLE_HIT_HALF_WIDTH = 24576;
export const MOLE_MAX_HP = 100;
export const MAX_CLIMB = 3;
export const MAX_STEP_DOWN = 3;
export const JUMP_VX = 1150;
export const JUMP_VY = 3434;
export const BACKFLIP_VX = 500;
export const BACKFLIP_VY = 4800;
export const SLIDE_VX = 1024;
export const FALL_SAFE_SPEED = 4434;
export const FALL_DAMAGE_DIV = 200;

export const MAX_WALK_STEPS = 60;
export const MAX_JUMPS = 4;
export const MAX_MOVES = 15;

export const SETTLE_MAX_TICKS = 3000;
export const PROJECTILE_MAX_AGE = 1500;
export const OWNER_GRACE_TICKS = 10;
export const MAX_TURNS = 80;

export const MAX_MOLES_PER_TEAM = 4;
export const TEAM_COUNT = 2;

/** Number of u128 words used to encode the terrain bitmap on chain. */
export const TERRAIN_WORDS = H * 2;
