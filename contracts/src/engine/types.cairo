//! Engine data types. Mirrors `packages/engine/src/types.ts`.

use core::dict::Felt252Dict;
use core::nullable::NullableTrait;
use super::constants::NO_TEAM;

/// Movement command kinds (ABI).
pub mod MoveKind {
    pub const WALK_LEFT: u8 = 0;
    pub const WALK_RIGHT: u8 = 1;
    pub const JUMP: u8 = 2;
    pub const BACKFLIP: u8 = 3;
    pub const FACE_LEFT: u8 = 4;
    pub const FACE_RIGHT: u8 = 5;
}

/// Projectile kinds.
pub mod ProjectileKind {
    pub const BAZOOKA: u8 = 0;
    pub const GRENADE: u8 = 1;
    pub const CLUSTER: u8 = 2;
    pub const BOMBLET: u8 = 3;
    pub const DYNAMITE: u8 = 4;
    pub const MISSILE: u8 = 5;
}

#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct Move {
    pub kind: u8,
    pub count: u8,
}

/// One turn. `facing`: 0 = left, 1 = right. `aim` is degrees + 90 (`0..=180`).
#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct TurnAction {
    pub moves: Span<Move>,
    pub weapon: u8,
    pub facing: u8,
    pub aim: u8,
    pub power: u8,
    pub fuse: u8,
    pub target_x: u8,
    pub target_y: u8,
}

#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct Mole {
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

#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct Projectile {
    pub kind: u8,
    pub x: i64,
    pub y: i64,
    pub vx: i64,
    pub vy: i64,
    pub fuse: u32,
    pub age: u32,
    /// Shooter mole index or -1.
    pub owner: i64,
    pub alive: bool,
}

/// Per-team state. `ammo` packs one byte per weapon (byte `w` = weapon `w`; 255 = unlimited).
#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct TeamState {
    pub ammo: u128,
    pub next_mole: u8,
    pub damage_dealt: u32,
}

#[derive(Copy, Drop, Serde, Debug, PartialEq, starknet::Store)]
pub struct MatchConfig {
    pub mode: u8,
    pub moles_per_team: u8,
    pub difficulty: u8,
}

/// Full in-memory simulation state (persistent part + transient physics).
#[derive(Destruct)]
pub struct GameState {
    pub config: MatchConfig,
    /// 256 u128 words; word `2y + (x >= 128)`, bit `x mod 128`. Arrays (not
    /// dicts) because reads vastly outnumber writes and dict accesses are
    /// paid again when the dict is squashed.
    pub terrain: Array<u128>,
    pub moles: Array<Mole>,
    pub mole_count: u32,
    pub team0: TeamState,
    pub team1: TeamState,
    pub turn: u32,
    pub current_team: u8,
    pub active_mole: u32,
    pub wind: i64,
    pub rng: u64,
    pub status: u8,
    pub winner: u8,
    // ---- transient (never persisted) ----
    pub projectiles: Felt252Dict<Nullable<Projectile>>,
    pub projectile_count: u32,
    pub live_projectiles: u32,
    pub credit_team: u8,
    pub watch_mole: u32,
    pub watched_fall_damage: bool,
}

pub const NO_MOLE: u32 = 255;

/// Serializable persistent state: what the game contract stores and what the
/// stateless `Engine` class consumes and returns.
#[derive(Drop, Serde, Debug, PartialEq)]
pub struct EngineState {
    pub config: MatchConfig,
    pub terrain: Array<u128>,
    pub moles: Array<Mole>,
    pub team0: TeamState,
    pub team1: TeamState,
    pub turn: u32,
    pub current_team: u8,
    pub active_mole: u32,
    pub wind: i64,
    pub rng: u64,
    pub status: u8,
    pub winner: u8,
}

/// A turn resolved by the engine, as recorded for replays.
#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct PlayedTurn {
    pub turn: u32,
    pub team: u8,
    pub mole: u32,
    pub action: TurnAction,
}

#[generate_trait]
pub impl GameStateImpl of GameStateTrait {
    fn empty(config: MatchConfig) -> GameState {
        GameState {
            config,
            terrain: array![],
            moles: array![],
            mole_count: 0,
            team0: TeamState { ammo: 0, next_mole: 0, damage_dealt: 0 },
            team1: TeamState { ammo: 0, next_mole: 0, damage_dealt: 0 },
            turn: 0,
            current_team: 0,
            active_mole: 0,
            wind: 0,
            rng: 0,
            status: 0,
            winner: 255,
            projectiles: Default::default(),
            projectile_count: 0,
            live_projectiles: 0,
            credit_team: NO_TEAM,
            watch_mole: NO_MOLE,
            watched_fall_damage: false,
        }
    }

    #[inline]
    fn mole(ref self: GameState, i: u32) -> Mole {
        *self.moles.at(i)
    }

    /// Replaces mole `i` (rebuilds the small mole array).
    fn set_mole(ref self: GameState, i: u32, m: Mole) {
        let old = self.moles.span();
        let mut next: Array<Mole> = array![];
        let mut j: u32 = 0;
        while j < old.len() {
            if j == i {
                next.append(m);
            } else {
                next.append(*old[j]);
            }
            j += 1;
        }
        self.moles = next;
    }

    fn push_mole(ref self: GameState, m: Mole) {
        self.moles.append(m);
        self.mole_count += 1;
    }

    #[inline]
    fn projectile(ref self: GameState, i: u32) -> Projectile {
        self.projectiles.get(i.into()).deref()
    }

    #[inline]
    fn set_projectile(ref self: GameState, i: u32, p: Projectile) {
        self.projectiles.insert(i.into(), NullableTrait::new(p));
    }

    fn from_engine(es: EngineState) -> GameState {
        let EngineState {
            config,
            terrain,
            moles,
            team0,
            team1,
            turn,
            current_team,
            active_mole,
            wind,
            rng,
            status,
            winner,
        } = es;
        let mole_count = moles.len();
        let mut state = Self::empty(config);
        state.terrain = terrain;
        state.moles = moles;
        state.mole_count = mole_count;
        state.team0 = team0;
        state.team1 = team1;
        state.turn = turn;
        state.current_team = current_team;
        state.active_mole = active_mole;
        state.wind = wind;
        state.rng = rng;
        state.status = status;
        state.winner = winner;
        state
    }

    fn to_engine(ref self: GameState) -> EngineState {
        let mut terrain: Array<u128> = array![];
        for w in self.terrain.span() {
            terrain.append(*w);
        }
        let mut moles: Array<Mole> = array![];
        for m in self.moles.span() {
            moles.append(*m);
        }
        EngineState {
            config: self.config,
            terrain,
            moles,
            team0: self.team0,
            team1: self.team1,
            turn: self.turn,
            current_team: self.current_team,
            active_mole: self.active_mole,
            wind: self.wind,
            rng: self.rng,
            status: self.status,
            winner: self.winner,
        }
    }

    fn team(self: @GameState, t: u8) -> TeamState {
        if t == 0 {
            *self.team0
        } else {
            *self.team1
        }
    }

    fn set_team(ref self: GameState, t: u8, s: TeamState) {
        if t == 0 {
            self.team0 = s;
        } else {
            self.team1 = s;
        }
    }
}
