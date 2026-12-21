//! Gas profiling of the hot paths (compare l2_gas between tests).

use burrow_brawl::engine::ai::choose_cpu_action;
use burrow_brawl::engine::match_logic::create_match;
use burrow_brawl::engine::turn::resolve_turn;
use burrow_brawl::engine::types::{MatchConfig, Move, TurnAction};

fn config() -> MatchConfig {
    MatchConfig { mode: 0, moles_per_team: 4, difficulty: 1 }
}

#[test]
fn gas_create_match() {
    let _state = create_match(12345, config());
}

#[test]
fn gas_create_and_cpu_choose() {
    let mut state = create_match(12345, config());
    let _a = choose_cpu_action(ref state);
}

#[test]
fn gas_create_and_cpu_turn() {
    let mut state = create_match(12345, config());
    let a = choose_cpu_action(ref state);
    resolve_turn(ref state, @a);
}

#[test]
fn gas_create_and_skip_turn() {
    let mut state = create_match(12345, config());
    let empty: Array<Move> = array![];
    let a = TurnAction {
        moves: empty.span(),
        weapon: 9,
        facing: 1,
        aim: 90,
        power: 0,
        fuse: 3,
        target_x: 0,
        target_y: 0,
    };
    resolve_turn(ref state, @a);
}
