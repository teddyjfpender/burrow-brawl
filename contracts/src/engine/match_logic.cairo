//! Match setup, turn order and scoring (ENGINE_SPEC §5, §8, §10).
//! Mirrors `packages/engine/src/match.ts`.

use super::constants::{
    DRAW, MAX_MOLES_PER_TEAM, MAX_TURNS, MODE_SOLO, MOLE_MAX_HP, STATUS_ACTIVE, STATUS_FINISHED,
    SUB, W, WATER_ROW, WIND_MAX,
};
use super::math::{abs, cell_of, column_center};
use super::rng::{Rng, RngTrait};
use super::terrain::{TerrainTrait, generate_terrain};
use super::types::{EngineState, GameState, GameStateTrait, MatchConfig, Mole, TeamState};
use super::weapons::default_ammo;

const PLACEMENT_ATTEMPTS: u32 = 64;
const MIN_SPACING: i64 = 6;

fn ground_row(ref state: GameState, col: i64) -> i64 {
    let mut r: i64 = 4;
    let mut found: i64 = -1;
    while r < WATER_ROW {
        if state.solid(col, r) {
            found = r;
            break;
        }
        r += 1;
    }
    found
}

fn valid_ground(ref state: GameState, col: i64) -> i64 {
    let g = ground_row(ref state, col);
    if g < 0 || !state.body_free(col, g) {
        return -1;
    }
    g
}

pub fn roll_wind(ref rng: Rng) -> i64 {
    rng.range_i(2 * WIND_MAX + 1) - WIND_MAX
}

pub fn assert_config(config: MatchConfig) {
    assert(
        config.moles_per_team >= 1 && config.moles_per_team <= MAX_MOLES_PER_TEAM,
        'bad moles per team',
    );
    assert(config.difficulty <= 2, 'bad difficulty');
    assert(config.mode <= 1, 'bad mode');
}

fn spaced(ref state: GameState, col: i64) -> bool {
    let mut j: u32 = 0;
    let mut ok = true;
    while j < state.mole_count {
        if abs(cell_of(state.mole(j).x) - col) < MIN_SPACING {
            ok = false;
            break;
        }
        j += 1;
    }
    ok
}

/// Builds a fresh match from a seed (ENGINE_SPEC §5).
pub fn create_match(seed: u64, config: MatchConfig) -> GameState {
    assert_config(config);
    let mut rng = RngTrait::new(seed);
    let mut state = GameStateTrait::empty(config);
    generate_terrain(ref state, ref rng);
    let n: u32 = config.moles_per_team.into();
    let mut k: u32 = 0;
    while k < 2 * n {
        let mut col: i64 = -1;
        let mut ground: i64 = -1;
        let mut attempt: u32 = 0;
        while attempt < PLACEMENT_ATTEMPTS {
            let c = 8 + rng.range_i(240);
            let g = valid_ground(ref state, c);
            if g >= 0 && spaced(ref state, c) {
                col = c;
                ground = g;
                break;
            }
            attempt += 1;
        }
        if col < 0 {
            let mut c: i64 = 8;
            while c < W - 8 {
                let g = valid_ground(ref state, c);
                if g >= 0 {
                    col = c;
                    ground = g;
                    break;
                }
                c += 1;
            }
        }
        assert(col >= 0, 'no valid mole placement');
        let team: u8 = (k / n).try_into().unwrap();
        state
            .push_mole(
                Mole {
                    team,
                    x: column_center(col),
                    y: ground * SUB,
                    vx: 0,
                    vy: 0,
                    hp: MOLE_MAX_HP,
                    alive: true,
                    grounded: true,
                    facing: if col < 128 {
                        1
                    } else {
                        -1
                    },
                },
            );
        k += 1;
    }
    let ammo = default_ammo();
    state.team0 = TeamState { ammo, next_mole: 0, damage_dealt: 0 };
    state.team1 = TeamState { ammo, next_mole: 0, damage_dealt: 0 };
    state.wind = roll_wind(ref rng);
    state.rng = rng.state;
    state.status = STATUS_ACTIVE;
    begin_turn(ref state, 0);
    state
}

/// Selects the active mole for team `t` (ENGINE_SPEC §5).
pub fn begin_turn(ref state: GameState, t: u8) {
    let n: u32 = state.config.moles_per_team.into();
    let mut team = state.team(t);
    state.current_team = t;
    let base: u32 = t.into() * n;
    let mut k: u32 = 0;
    while k < n {
        let local = (team.next_mole.into() + k) % n;
        let idx = base + local;
        if state.mole(idx).alive {
            state.active_mole = idx;
            team.next_mole = ((local + 1) % n).try_into().unwrap();
            state.set_team(t, team);
            break;
        }
        k += 1;
    }
}

pub fn alive_count(ref state: GameState, team: u8) -> u32 {
    let mut n: u32 = 0;
    let mut j: u32 = 0;
    while j < state.mole_count {
        let m = state.mole(j);
        if m.team == team && m.alive {
            n += 1;
        }
        j += 1;
    }
    n
}

pub fn team_hp(ref state: GameState, team: u8) -> u32 {
    let mut hp: u32 = 0;
    let mut j: u32 = 0;
    while j < state.mole_count {
        let m = state.mole(j);
        if m.team == team && m.alive {
            hp += m.hp;
        }
        j += 1;
    }
    hp
}

/// End-of-turn bookkeeping (ENGINE_SPEC §8 step 3).
pub fn end_turn(ref state: GameState) {
    let a0 = alive_count(ref state, 0);
    let a1 = alive_count(ref state, 1);
    state.turn += 1;
    if a0 == 0 || a1 == 0 {
        state.status = STATUS_FINISHED;
        state.winner = if a0 == 0 && a1 == 0 {
            DRAW
        } else if a0 == 0 {
            1
        } else {
            0
        };
        return;
    }
    if state.turn >= MAX_TURNS {
        let h0 = team_hp(ref state, 0);
        let h1 = team_hp(ref state, 1);
        state.status = STATUS_FINISHED;
        state.winner = if h0 == h1 {
            DRAW
        } else if h0 > h1 {
            0
        } else {
            1
        };
        return;
    }
    let mut rng = RngTrait::new(state.rng);
    state.wind = roll_wind(ref rng);
    state.rng = rng.state;
    begin_turn(ref state, 1 - state.current_team);
}

/// The given team loses immediately (P2P turn timeout).
pub fn forfeit(ref state: GameState, loser: u8) {
    state.status = STATUS_FINISHED;
    state.winner = 1 - loser;
}

/// EGS score for a team (ENGINE_SPEC §10).
pub fn compute_score(ref state: GameState, team: u8) -> u64 {
    let t = state.team(team);
    let mut score: u64 = t.damage_dealt.into() * 10;
    if state.status == STATUS_FINISHED && state.winner == team {
        score += 1000 + 100 * alive_count(ref state, team).into();
    }
    if state.config.mode == MODE_SOLO {
        score *= state.config.difficulty.into() + 1;
    }
    score
}

/// `compute_score` over a serialized state (no simulation code pulled in).
pub fn score_of(es: @EngineState, team: u8) -> u64 {
    let t = if team == 0 {
        *es.team0
    } else {
        *es.team1
    };
    let mut score: u64 = t.damage_dealt.into() * 10;
    if *es.status == STATUS_FINISHED && *es.winner == team {
        let mut alive: u64 = 0;
        for m in es.moles.span() {
            if *m.team == team && *m.alive {
                alive += 1;
            }
        }
        score += 1000 + 100 * alive;
    }
    if *es.config.mode == MODE_SOLO {
        score *= (*es.config.difficulty).into() + 1;
    }
    score
}
