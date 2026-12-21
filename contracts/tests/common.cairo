//! Shared test helpers.

use burrow_brawl::engine::terrain::TerrainTrait;
use burrow_brawl::engine::types::{GameState, GameStateTrait};

#[derive(Drop)]
pub struct Expected {
    pub terrain_checksum: u256,
    pub solid_count: u32,
    pub wind: i64,
    pub rng: u64,
    pub turn: u32,
    pub current_team: u8,
    pub active_mole: u32,
    pub damage0: u32,
    pub damage1: u32,
    pub status: u8,
    pub winner: u8,
    pub moles: Span<(i64, i64, u32, bool)>,
}

/// `Σ (i + 1) · (word_i mod 1000003)` — matches `terrainChecksum` in TS.
pub fn terrain_checksum(ref state: GameState) -> u256 {
    let words = state.terrain_words();
    let mut acc: u256 = 0;
    let mut i: u32 = 0;
    while i < words.len() {
        let w: u256 = (*words[i]).into();
        acc += (i + 1).into() * (w % 1000003);
        i += 1;
    }
    acc
}

pub fn assert_digest(ref state: GameState, e: Expected, label: felt252) {
    assert(terrain_checksum(ref state) == e.terrain_checksum, label);
    assert(state.solid_count() == e.solid_count, label);
    assert(state.wind == e.wind, label);
    assert(state.rng == e.rng, label);
    assert(state.turn == e.turn, label);
    assert(state.current_team == e.current_team, label);
    assert(state.active_mole == e.active_mole, label);
    assert(state.team0.damage_dealt == e.damage0, label);
    assert(state.team1.damage_dealt == e.damage1, label);
    assert(state.status == e.status, label);
    assert(state.winner == e.winner, label);
    assert(state.mole_count == e.moles.len(), label);
    let mut j: u32 = 0;
    while j < e.moles.len() {
        let (x, y, hp, alive) = *e.moles[j];
        let m = state.mole(j);
        assert(m.x == x, label);
        assert(m.y == y, label);
        assert(m.hp == hp, label);
        assert(m.alive == alive, label);
        j += 1;
    }
}
