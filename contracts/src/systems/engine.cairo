//! # Engine — the rules as a stateless class
//!
//! Declared once and invoked by `BurrowBrawl` via `library_call` with its
//! class hash. Keeping the simulation in its own class keeps the game contract
//! under Starknet's bytecode limit and makes the ruleset an explicit,
//! versioned artifact.

#[starknet::contract]
pub mod Engine {
    use crate::engine::ai::choose_cpu_action;
    use crate::engine::constants::STATUS_ACTIVE;
    use crate::engine::match_logic::create_match;
    use crate::engine::turn::resolve_turn;
    use crate::engine::types::{EngineState, GameStateTrait, MatchConfig, PlayedTurn, TurnAction};
    use crate::interfaces::IEngine;

    #[storage]
    struct Storage {}

    #[abi(embed_v0)]
    impl EngineImpl of IEngine<ContractState> {
        fn create(self: @ContractState, seed: u64, config: MatchConfig) -> EngineState {
            let mut state = create_match(seed, config);
            state.to_engine()
        }

        fn play(
            self: @ContractState, state: EngineState, action: TurnAction, cpu_team: Option<u8>,
        ) -> (EngineState, Array<PlayedTurn>) {
            let mut s = GameStateTrait::from_engine(state);
            let mut played: Array<PlayedTurn> = array![];
            played
                .append(
                    PlayedTurn { turn: s.turn, team: s.current_team, mole: s.active_mole, action },
                );
            resolve_turn(ref s, @action);
            if let Option::Some(cpu) = cpu_team {
                while s.status == STATUS_ACTIVE && s.current_team == cpu {
                    let (turn, team, mole) = (s.turn, s.current_team, s.active_mole);
                    let reply = choose_cpu_action(ref s);
                    played.append(PlayedTurn { turn, team, mole, action: reply });
                    resolve_turn(ref s, @reply);
                }
            }
            (s.to_engine(), played)
        }
    }
}
