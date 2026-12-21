//! Burrow Brawl — a turn-based artillery game whose rules run on Starknet.
//!
//! * `engine`     — deterministic simulation (shared spec with the TS client).
//! * `interfaces` — public ABI of the contracts.
//! * `systems`    — Starknet contracts: the EGS game/token, the P2E arena,
//!                  the P2P wager escrow and supporting tokens.

pub mod engine;
pub mod interfaces;
pub mod systems;
