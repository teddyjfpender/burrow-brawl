//! Deterministic artillery engine (ENGINE_SPEC). Pure Cairo, no storage access.
//! Bit-identical to `packages/engine` (TypeScript).

pub mod ai;
pub mod constants;
pub mod match_logic;
pub mod math;
pub mod rng;
pub mod tables;
pub mod terrain;
pub mod turn;
pub mod types;
pub mod weapons;
pub mod world;
