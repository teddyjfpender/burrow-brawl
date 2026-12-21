//! Public interfaces and ABI structs of the Burrow Brawl contracts.

use starknet::{ClassHash, ContractAddress};
use crate::engine::types::{EngineState, MatchConfig, Mole, PlayedTurn, TeamState, TurnAction};

/// Match lifecycle (superset of the engine's status).
pub mod MatchStatus {
    /// Duel created, waiting for an opponent.
    pub const OPEN: u8 = 0;
    pub const ACTIVE: u8 = 1;
    pub const FINISHED: u8 = 2;
    pub const CANCELLED: u8 = 3;
}

/// Persistent match header. `wind` is stored offset by +20.
#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct MatchInfo {
    pub mode: u8,
    pub status: u8,
    pub winner: u8,
    pub settings_id: u32,
    pub moles_per_team: u8,
    pub difficulty: u8,
    pub turn: u32,
    pub current_team: u8,
    pub active_mole: u8,
    pub wind_offset: u8,
    pub seed: u64,
    pub rng: u64,
    pub token0: felt252,
    pub token1: felt252,
    pub player0: ContractAddress,
    pub player1: ContractAddress,
    pub escrow: ContractAddress,
    pub created_at: u64,
    pub last_action_at: u64,
}

/// Persistent mole record.
#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct MoleRecord {
    pub team: u8,
    pub x: i64,
    pub y: i64,
    pub vx: i64,
    pub vy: i64,
    pub hp: u32,
    pub alive: bool,
    pub grounded: bool,
    pub facing: i64,
}

/// Replay record of one resolved turn, enough for clients to re-simulate it.
#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct TurnRecord {
    pub team: u8,
    pub mole: u8,
    pub weapon: u8,
    pub facing: u8,
    pub aim: u8,
    pub power: u8,
    pub fuse: u8,
    pub target_x: u8,
    pub target_y: u8,
    pub move_count: u8,
    /// Moves packed 16 bits each, first move in the lowest bits.
    pub moves_packed: felt252,
}

/// Everything a client needs to rebuild the full simulation state.
#[derive(Drop, Serde, Debug)]
pub struct MatchSnapshot {
    pub info: MatchInfo,
    pub team0: TeamState,
    pub team1: TeamState,
    pub moles: Array<Mole>,
    pub terrain: Array<u128>,
}

/// Preset rules selectable through the EGS `settings_id`.
#[derive(Drop, Serde, Clone, starknet::Store)]
pub struct Ruleset {
    pub name: ByteArray,
    pub description: ByteArray,
    pub moles_per_team: u8,
    pub difficulty: u8,
}

/// Stateless rules engine, invoked by the game through `library_call`.
#[starknet::interface]
pub trait IEngine<TState> {
    /// Generates a new battlefield.
    fn create(self: @TState, seed: u64, config: MatchConfig) -> EngineState;
    /// Resolves `action` for the side to move. With `cpu_team = Some(t)`, the
    /// CPU then plays every consecutive turn of team `t`. Returns the new
    /// state and the turns played (the submitted one first).
    fn play(
        self: @TState, state: EngineState, action: TurnAction, cpu_team: Option<u8>,
    ) -> (EngineState, Array<PlayedTurn>);
}

#[starknet::interface]
pub trait IBurrowBrawl<TState> {
    // ---- solo (P2E): player vs on-chain CPU
    fn start_solo(ref self: TState, token_id: felt252) -> u64;
    // ---- duel (P2P): player vs player
    fn create_duel(ref self: TState, token_id: felt252, escrow: ContractAddress) -> u64;
    /// Called by an escrow contract (e.g. `Wager`) on behalf of `host`.
    fn create_escrowed_duel(ref self: TState, token_id: felt252, host: ContractAddress) -> u64;
    fn join_duel(ref self: TState, match_id: u64, token_id: felt252);
    fn cancel_duel(ref self: TState, match_id: u64);
    fn claim_timeout(ref self: TState, match_id: u64);
    // ---- one-transaction conveniences (mint a game token, then use it)
    fn mint_and_start_solo(ref self: TState, player_name: felt252, settings_id: u32) -> u64;
    fn mint_and_create_duel(ref self: TState, player_name: felt252, settings_id: u32) -> u64;
    fn mint_and_join_duel(ref self: TState, match_id: u64, player_name: felt252);
    // ---- both
    fn play_turn(ref self: TState, match_id: u64, action: TurnAction);
    fn resign(ref self: TState, match_id: u64);
    // ---- views
    fn match_count(self: @TState) -> u64;
    fn get_match(self: @TState, match_id: u64) -> MatchInfo;
    fn get_snapshot(self: @TState, match_id: u64) -> MatchSnapshot;
    fn get_turn(self: @TState, match_id: u64, turn: u32) -> TurnRecord;
    fn match_of_token(self: @TState, token_id: felt252) -> u64;
    fn open_duels(self: @TState) -> Array<u64>;
    fn turn_timeout(self: @TState) -> u64;
    fn engine_class_hash(self: @TState) -> ClassHash;
    // ---- admin
    fn add_ruleset(ref self: TState, ruleset: Ruleset) -> u32;
}

#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct Season {
    pub game: ContractAddress,
    pub entry_token: ContractAddress,
    pub entry_fee: u256,
    pub settings_id: u32,
    pub start: u64,
    pub end: u64,
    /// Seconds after `end` during which finished games may still be submitted.
    pub submission_period: u64,
    pub prize_pool: u256,
    pub entries: u32,
    /// Number of paid leaderboard places (shares stored separately).
    pub paid_places: u32,
}

#[starknet::interface]
pub trait IArena<TState> {
    fn create_season(
        ref self: TState,
        entry_token: ContractAddress,
        entry_fee: u256,
        settings_id: u32,
        start: u64,
        end: u64,
        submission_period: u64,
        prize_shares_bps: Span<u16>,
    ) -> u64;
    fn enter(ref self: TState, season_id: u64, player_name: felt252) -> felt252;
    fn submit_score(ref self: TState, token_id: felt252);
    fn claim_prize(ref self: TState, season_id: u64, position: u32);
    fn claim_reward(ref self: TState, token_id: felt252) -> u256;
    fn season(self: @TState, season_id: u64) -> Season;
    fn season_count(self: @TState) -> u64;
    fn prize_share(self: @TState, season_id: u64, position: u32) -> u16;
    fn season_of_token(self: @TState, token_id: felt252) -> u64;
    fn reward_claimed(self: @TState, token_id: felt252) -> bool;
    fn prize_claimed(self: @TState, season_id: u64, position: u32) -> bool;
    fn reward_per_point(self: @TState) -> u256;
    fn game(self: @TState) -> ContractAddress;
    fn reward_token(self: @TState) -> ContractAddress;
}

pub mod WagerStatus {
    pub const NONE: u8 = 0;
    pub const OPEN: u8 = 1;
    pub const ACCEPTED: u8 = 2;
    pub const SETTLED: u8 = 3;
    pub const CANCELLED: u8 = 4;
}

#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct WagerInfo {
    pub status: u8,
    pub token: ContractAddress,
    pub stake: u256,
    pub host: ContractAddress,
    pub guest: ContractAddress,
}

#[starknet::interface]
pub trait IWager<TState> {
    /// Mints the host's game token, escrows `stake` and opens a duel.
    fn create(
        ref self: TState,
        player_name: felt252,
        settings_id: u32,
        token: ContractAddress,
        stake: u256,
    ) -> u64;
    /// Mints the guest's game token, escrows the matching stake and joins.
    fn accept(ref self: TState, match_id: u64, player_name: felt252) -> felt252;
    fn cancel(ref self: TState, match_id: u64);
    fn settle(ref self: TState, match_id: u64);
    fn wager(self: @TState, match_id: u64) -> WagerInfo;
    fn rake_bps(self: @TState) -> u16;
    fn game(self: @TState) -> ContractAddress;
}

/// Mintable ERC20 used for P2E rewards.
#[starknet::interface]
pub trait IRewardToken<TState> {
    fn mint(ref self: TState, to: ContractAddress, amount: u256);
    fn set_minter(ref self: TState, minter: ContractAddress, allowed: bool);
    fn is_minter(self: @TState, account: ContractAddress) -> bool;
}

/// Open-faucet ERC20 for local devnets and tests.
#[starknet::interface]
pub trait IFaucetToken<TState> {
    fn faucet(ref self: TState, amount: u256);
}
