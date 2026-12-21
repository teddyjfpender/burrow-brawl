//! World constants. Mirrors `packages/engine/src/constants.ts` (ENGINE_SPEC §2).

pub const W: i64 = 256;
pub const H: i64 = 128;
pub const SUB: i64 = 16384;
pub const WATER_ROW: i64 = 118;
pub const TICKS_PER_SECOND: i64 = 100;
pub const GRAVITY: i64 = 60;
pub const MAX_SPEED: i64 = 16384;
pub const WIND_MAX: i64 = 20;

pub const MOLE_HEIGHT: i64 = 4;
pub const MOLE_HIT_HALF_WIDTH: i64 = 24576;
pub const MOLE_MAX_HP: u32 = 100;
pub const MAX_CLIMB: i64 = 3;
pub const MAX_STEP_DOWN: i64 = 3;
pub const JUMP_VX: i64 = 1150;
pub const JUMP_VY: i64 = 3434;
pub const BACKFLIP_VX: i64 = 500;
pub const BACKFLIP_VY: i64 = 4800;
pub const SLIDE_VX: i64 = 1024;
pub const FALL_SAFE_SPEED: i64 = 4434;
pub const FALL_DAMAGE_DIV: i64 = 200;

pub const MAX_WALK_STEPS: u32 = 60;
pub const MAX_JUMPS: u32 = 4;
pub const MAX_MOVES: u32 = 15;

pub const SETTLE_MAX_TICKS: u32 = 3000;
pub const PROJECTILE_MAX_AGE: u32 = 1500;
pub const OWNER_GRACE_TICKS: u32 = 10;
pub const MAX_TURNS: u32 = 80;

pub const MAX_MOLES_PER_TEAM: u8 = 4;
pub const TERRAIN_WORDS: u32 = 256;

/// Sentinel for "no team" (damage credit) and "no winner yet".
pub const NO_TEAM: u8 = 255;
pub const NO_WINNER: u8 = 255;
pub const DRAW: u8 = 2;
pub const STATUS_ACTIVE: u8 = 1;
pub const STATUS_FINISHED: u8 = 2;
pub const MODE_SOLO: u8 = 0;
pub const MODE_DUEL: u8 = 1;
