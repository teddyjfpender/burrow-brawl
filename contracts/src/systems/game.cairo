//! # BurrowBrawl — the game contract (and its EGS token)
//!
//! Follows the Provable Games Embeddable Game Standard "one-address"
//! architecture: this contract IS the minigame token (ERC721 +
//! `MinigameTokenComponent`), carries its identity through
//! `MinigameComponent`, answers `IMinigameTokenData` (score / game_over /
//! new_game) and exposes rulesets through `IMinigameSettings`.
//!
//! A token is one game. A token can be spent on:
//! * **Solo** — the owner versus the on-chain CPU; the CPU replies in the same
//!   transaction. Scores feed P2E metagames (see `Arena`).
//! * **Duel** — owner versus owner, turns alternate between transactions.
//!   Optionally escrowed by a wager contract (see `Wager`).
//!
//! All rules live in `crate::engine` and are replayed bit-identically by the
//! TypeScript client.

#[starknet::contract]
pub mod BurrowBrawl {
    use core::num::traits::Zero;
    use core::poseidon::poseidon_hash_span;
    use game_components_embeddable_game_standard::minigame::minigame_component::MinigameComponent;
    use game_components_embeddable_game_standard::token::interface::IMinigameTokenData;
    use game_components_embeddable_game_standard::token::minigame_token_component::MinigameTokenComponent;
    use game_components_embeddable_game_standard::token::packing::{
        unpack_settings_id, unpack_soulbound,
    };
    use game_components_interfaces::minigame::{
        IMINIGAME_SETTINGS_ID, IMinigameSettings, IMinigameSettingsDetails,
    };
    use game_components_interfaces::structs::minigame::{
        GameMetadata, GameSetting, GameSettingDetails,
    };
    use game_components_interfaces::token::core::{
        IMinigameTokenDispatcher, IMinigameTokenDispatcherTrait,
    };
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_introspection::src5::SRC5Component;
    use openzeppelin_token::erc721::{
        ERC721Component, ERC721OwnerOfDefaultImpl, ERC721TokenURIDefaultImpl,
    };
    use starknet::storage::{
        Map, MutableVecTrait, StoragePathEntry, StoragePointerReadAccess, StoragePointerWriteAccess,
        Vec, VecTrait,
    };
    use starknet::{
        ClassHash, ContractAddress, get_block_number, get_block_timestamp, get_caller_address,
        get_contract_address, get_tx_info,
    };
    use crate::engine::constants::{MODE_DUEL, MODE_SOLO, STATUS_ACTIVE, STATUS_FINISHED};
    use crate::engine::match_logic::score_of;
    use crate::engine::types::{EngineState, MatchConfig, Mole, PlayedTurn, TeamState, TurnAction};
    use crate::interfaces::{
        IBurrowBrawl, IEngineDispatcherTrait, IEngineLibraryDispatcher, MatchInfo, MatchSnapshot,
        MatchStatus, MoleRecord, Ruleset, TurnRecord,
    };

    component!(path: ERC721Component, storage: erc721, event: ERC721Event);
    component!(path: SRC5Component, storage: src5, event: SRC5Event);
    component!(path: MinigameTokenComponent, storage: minigame_token, event: MinigameTokenEvent);
    component!(path: MinigameComponent, storage: minigame, event: MinigameEvent);
    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl ERC721Impl = ERC721Component::ERC721Impl<ContractState>;
    #[abi(embed_v0)]
    impl ERC721MetadataImpl = ERC721Component::ERC721MetadataImpl<ContractState>;
    #[abi(embed_v0)]
    impl SRC5Impl = SRC5Component::SRC5Impl<ContractState>;
    #[abi(embed_v0)]
    impl MinigameTokenMixinImpl =
        MinigameTokenComponent::MinigameTokenMixinImpl<ContractState>;
    #[abi(embed_v0)]
    impl MinigameImpl = MinigameComponent::MinigameImpl<ContractState>;
    #[abi(embed_v0)]
    impl OwnableImpl = OwnableComponent::OwnableImpl<ContractState>;

    impl ERC721InternalImpl = ERC721Component::InternalImpl<ContractState>;
    impl SRC5InternalImpl = SRC5Component::InternalImpl<ContractState>;
    impl MinigameTokenInternalImpl = MinigameTokenComponent::InternalImpl<ContractState>;
    impl MinigameInternalImpl = MinigameComponent::InternalImpl<ContractState>;
    impl OwnableInternalImpl = OwnableComponent::InternalImpl<ContractState>;

    /// Seconds a duel player has to move before the opponent may claim the win.
    pub const TURN_TIMEOUT: u64 = 600;
    const NO_TOKEN: felt252 = 0;
    const DEFAULT_RULESET: u32 = 2;
    const WIND_OFFSET: i64 = 20;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        erc721: ERC721Component::Storage,
        #[substorage(v0)]
        src5: SRC5Component::Storage,
        #[substorage(v0)]
        minigame_token: MinigameTokenComponent::Storage,
        #[substorage(v0)]
        minigame: MinigameComponent::Storage,
        #[substorage(v0)]
        ownable: OwnableComponent::Storage,
        engine_class_hash: ClassHash,
        match_count: u64,
        matches: Map<u64, MatchInfo>,
        terrain: Map<(u64, u32), u128>,
        moles: Map<(u64, u32), MoleRecord>,
        teams: Map<(u64, u8), TeamState>,
        turns: Map<(u64, u32), TurnRecord>,
        token_match: Map<felt252, u64>,
        open_duels: Vec<u64>,
        open_duel_index: Map<u64, u64>,
        ruleset_count: u32,
        rulesets: Map<u32, Ruleset>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        #[flat]
        ERC721Event: ERC721Component::Event,
        #[flat]
        SRC5Event: SRC5Component::Event,
        #[flat]
        MinigameTokenEvent: MinigameTokenComponent::Event,
        #[flat]
        MinigameEvent: MinigameComponent::Event,
        #[flat]
        OwnableEvent: OwnableComponent::Event,
        MatchCreated: MatchCreated,
        DuelJoined: DuelJoined,
        TurnPlayed: TurnPlayed,
        MatchFinished: MatchFinished,
        RulesetAdded: RulesetAdded,
    }

    #[derive(Drop, starknet::Event)]
    pub struct MatchCreated {
        #[key]
        pub match_id: u64,
        pub mode: u8,
        pub token_id: felt252,
        pub player: ContractAddress,
        pub settings_id: u32,
    }

    #[derive(Drop, starknet::Event)]
    pub struct DuelJoined {
        #[key]
        pub match_id: u64,
        pub token_id: felt252,
        pub player: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct TurnPlayed {
        #[key]
        pub match_id: u64,
        pub turn: u32,
        pub record: TurnRecord,
    }

    #[derive(Drop, starknet::Event)]
    pub struct MatchFinished {
        #[key]
        pub match_id: u64,
        pub winner: u8,
    }

    #[derive(Drop, starknet::Event)]
    pub struct RulesetAdded {
        #[key]
        pub settings_id: u32,
        pub name: ByteArray,
    }

    pub mod Errors {
        pub const NOT_OWNER: felt252 = 'caller does not own token';
        pub const TOKEN_USED: felt252 = 'token already used';
        pub const NO_MATCH: felt252 = 'match does not exist';
        pub const NOT_OPEN: felt252 = 'duel is not open';
        pub const NOT_ACTIVE: felt252 = 'match is not active';
        pub const NOT_YOUR_TURN: felt252 = 'not your turn';
        pub const NOT_ESCROW: felt252 = 'only escrow may join';
        pub const SELF_DUEL: felt252 = 'cannot duel yourself';
        pub const NOT_DUEL: felt252 = 'not a duel';
        pub const NO_TIMEOUT: felt252 = 'turn has not timed out';
        pub const NOT_PLAYER: felt252 = 'not a player of this match';
        pub const BAD_RULESET: felt252 = 'unknown ruleset';
        pub const NOT_HOST: felt252 = 'only host or escrow';
    }

    // ERC721 hook: soulbound tokens may be minted and burned but not moved.
    impl ERC721HooksImpl of ERC721Component::ERC721HooksTrait<ContractState> {
        fn before_update(
            ref self: ERC721Component::ComponentState<ContractState>,
            to: ContractAddress,
            token_id: u256,
            auth: ContractAddress,
        ) {
            let current_owner = self._owner_of(token_id);
            if !current_owner.is_zero() && !to.is_zero() {
                assert(!unpack_soulbound(token_id.try_into().unwrap()), 'token is soulbound');
            }
        }

        fn after_update(
            ref self: ERC721Component::ComponentState<ContractState>,
            to: ContractAddress,
            token_id: u256,
            auth: ContractAddress,
        ) {}
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        game_fee_recipient: ContractAddress,
        base_uri: ByteArray,
        client_url: ByteArray,
        engine_class_hash: ClassHash,
    ) {
        self.engine_class_hash.write(engine_class_hash);
        self.erc721.initializer("Burrow Brawl", "BRAWL", base_uri);
        self.ownable.initializer(owner);
        self.minigame_token.initializer(game_fee_recipient, Option::None, Option::None);
        self
            .minigame
            .initializer(
                GameMetadata {
                    name: "Burrow Brawl",
                    description: "Turn-based artillery between teams of moles on destructible islands. Rules run on Starknet.",
                    developer: "Burrow Brawl contributors",
                    publisher: "Burrow Brawl contributors",
                    genre: "Artillery",
                    image: "",
                    color: "#3a7d2c",
                    client_url,
                    royalty_fraction: 0,
                },
            );
        self.src5.register_interface(IMINIGAME_SETTINGS_ID);
        self
            ._add_ruleset(
                Ruleset {
                    name: "Skirmish",
                    description: "Three moles a side against a forgiving CPU.",
                    moles_per_team: 3,
                    difficulty: 0,
                },
            );
        self
            ._add_ruleset(
                Ruleset {
                    name: "Brawl",
                    description: "Four moles a side against a capable CPU.",
                    moles_per_team: 4,
                    difficulty: 1,
                },
            );
        self
            ._add_ruleset(
                Ruleset {
                    name: "Mayhem",
                    description: "Four moles a side against a deadly CPU.",
                    moles_per_team: 4,
                    difficulty: 2,
                },
            );
        self
            ._add_ruleset(
                Ruleset {
                    name: "Showdown",
                    description: "One mole each. No second chances.",
                    moles_per_team: 1,
                    difficulty: 1,
                },
            );
        self
            ._add_ruleset(
                Ruleset {
                    name: "Squad",
                    description: "Two moles a side.",
                    moles_per_team: 2,
                    difficulty: 1,
                },
            );
    }

    // ------------------------------------------------------------------ game API

    #[abi(embed_v0)]
    impl BurrowBrawlImpl of IBurrowBrawl<ContractState> {
        fn start_solo(ref self: ContractState, token_id: felt252) -> u64 {
            let caller = get_caller_address();
            self.assert_fresh_token(token_id, caller);
            let settings_id = self.ruleset_of_token(token_id);
            let ruleset = self.rulesets.entry(settings_id).read();
            let match_id = self.next_match_id();
            let config = MatchConfig {
                mode: MODE_SOLO,
                moles_per_team: ruleset.moles_per_team,
                difficulty: ruleset.difficulty,
            };
            let seed = self.derive_seed(match_id, token_id, 0);
            let state = self.engine().create(seed, config);
            let now = get_block_timestamp();
            let mut info = MatchInfo {
                mode: MODE_SOLO,
                status: MatchStatus::ACTIVE,
                winner: 255,
                settings_id,
                moles_per_team: ruleset.moles_per_team,
                difficulty: ruleset.difficulty,
                turn: 0,
                current_team: 0,
                active_mole: 0,
                wind_offset: 0,
                seed,
                rng: 0,
                token0: token_id,
                token1: NO_TOKEN,
                player0: caller,
                player1: Zero::zero(),
                escrow: Zero::zero(),
                created_at: now,
                last_action_at: now,
            };
            self.token_match.entry(token_id).write(match_id);
            self.persist_new(match_id, ref info, @state);
            self
                .emit(
                    MatchCreated {
                        match_id, mode: MODE_SOLO, token_id, player: caller, settings_id,
                    },
                );
            match_id
        }

        fn create_duel(ref self: ContractState, token_id: felt252, escrow: ContractAddress) -> u64 {
            self.open_duel(token_id, get_caller_address(), escrow)
        }

        fn create_escrowed_duel(
            ref self: ContractState, token_id: felt252, host: ContractAddress,
        ) -> u64 {
            let escrow = get_caller_address();
            self.open_duel(token_id, host, escrow)
        }

        fn mint_and_start_solo(
            ref self: ContractState, player_name: felt252, settings_id: u32,
        ) -> u64 {
            let token_id = self.mint_for_caller(player_name, settings_id);
            self.start_solo(token_id)
        }

        fn mint_and_create_duel(
            ref self: ContractState, player_name: felt252, settings_id: u32,
        ) -> u64 {
            let token_id = self.mint_for_caller(player_name, settings_id);
            self.create_duel(token_id, Zero::zero())
        }

        fn mint_and_join_duel(ref self: ContractState, match_id: u64, player_name: felt252) {
            let settings_id = self.read_match(match_id).settings_id;
            let token_id = self.mint_for_caller(player_name, settings_id);
            self.join_duel(match_id, token_id);
        }

        fn join_duel(ref self: ContractState, match_id: u64, token_id: felt252) {
            let mut info = self.read_match(match_id);
            assert(info.mode == MODE_DUEL, Errors::NOT_DUEL);
            assert(info.status == MatchStatus::OPEN, Errors::NOT_OPEN);
            let caller = get_caller_address();
            let player = self.token_owner(token_id);
            if info.escrow.is_zero() {
                assert(player == caller, Errors::NOT_OWNER);
            } else {
                assert(caller == info.escrow, Errors::NOT_ESCROW);
            }
            self.assert_fresh_token(token_id, player);
            assert(player != info.player0, Errors::SELF_DUEL);
            // The battlefield is only rolled once both sides are committed.
            let seed = self.derive_seed(match_id, info.token0, token_id);
            let config = MatchConfig {
                mode: MODE_DUEL, moles_per_team: info.moles_per_team, difficulty: info.difficulty,
            };
            let state = self.engine().create(seed, config);
            info.status = MatchStatus::ACTIVE;
            info.seed = seed;
            info.token1 = token_id;
            info.player1 = player;
            info.last_action_at = get_block_timestamp();
            self.token_match.entry(token_id).write(match_id);
            self.remove_open_duel(match_id);
            self.persist_new(match_id, ref info, @state);
            self.emit(DuelJoined { match_id, token_id, player });
        }

        fn cancel_duel(ref self: ContractState, match_id: u64) {
            let mut info = self.read_match(match_id);
            assert(info.mode == MODE_DUEL, Errors::NOT_DUEL);
            assert(info.status == MatchStatus::OPEN, Errors::NOT_OPEN);
            let caller = get_caller_address();
            let host = self.token_owner(info.token0);
            assert(caller == host || caller == info.escrow, Errors::NOT_HOST);
            info.status = MatchStatus::CANCELLED;
            self.matches.entry(match_id).write(info);
            self.remove_open_duel(match_id);
            self.emit(MatchFinished { match_id, winner: 255 });
        }

        fn claim_timeout(ref self: ContractState, match_id: u64) {
            let mut info = self.read_match(match_id);
            assert(info.mode == MODE_DUEL, Errors::NOT_DUEL);
            assert(info.status == MatchStatus::ACTIVE, Errors::NOT_ACTIVE);
            assert(get_block_timestamp() > info.last_action_at + TURN_TIMEOUT, Errors::NO_TIMEOUT);
            let waiting_team = 1 - info.current_team;
            let waiting_token = if waiting_team == 0 {
                info.token0
            } else {
                info.token1
            };
            assert(self.token_owner(waiting_token) == get_caller_address(), Errors::NOT_OWNER);
            let mut state = self.load_state(match_id, @info);
            state.status = STATUS_FINISHED;
            state.winner = waiting_team;
            self.persist(match_id, ref info, @state);
        }

        fn play_turn(ref self: ContractState, match_id: u64, action: TurnAction) {
            let mut info = self.read_match(match_id);
            assert(info.status == MatchStatus::ACTIVE, Errors::NOT_ACTIVE);
            let token = if info.current_team == 0 {
                info.token0
            } else {
                info.token1
            };
            assert(token != NO_TOKEN, Errors::NOT_YOUR_TURN);
            self.minigame_token.assert_owner_and_playable(token, get_caller_address());

            let state = self.load_state(match_id, @info);
            // Solo: the CPU (team 1) answers within the same transaction.
            let cpu = if info.mode == MODE_SOLO {
                Option::Some(1)
            } else {
                Option::None
            };
            let (next, played) = self.engine().play(state, action, cpu);
            for p in played.span() {
                self.record_turn(match_id, p);
            }
            info.last_action_at = get_block_timestamp();
            self.persist(match_id, ref info, @next);
        }

        fn resign(ref self: ContractState, match_id: u64) {
            let mut info = self.read_match(match_id);
            assert(info.status == MatchStatus::ACTIVE, Errors::NOT_ACTIVE);
            let caller = get_caller_address();
            let team: u8 = if self.token_owner(info.token0) == caller {
                0
            } else if info.token1 != NO_TOKEN && self.token_owner(info.token1) == caller {
                1
            } else {
                core::panic_with_felt252(Errors::NOT_PLAYER)
            };
            let mut state = self.load_state(match_id, @info);
            state.status = STATUS_FINISHED;
            state.winner = 1 - team;
            self.persist(match_id, ref info, @state);
        }

        fn match_count(self: @ContractState) -> u64 {
            self.match_count.read()
        }

        fn get_match(self: @ContractState, match_id: u64) -> MatchInfo {
            self.read_match(match_id)
        }

        fn get_snapshot(self: @ContractState, match_id: u64) -> MatchSnapshot {
            let info = self.read_match(match_id);
            let mut moles: Array<Mole> = array![];
            let mut terrain: Array<u128> = array![];
            if info.status != MatchStatus::OPEN && info.seed != 0 {
                let n: u32 = 2 * info.moles_per_team.into();
                let mut i: u32 = 0;
                while i < n {
                    moles.append(record_to_mole(self.moles.entry((match_id, i)).read()));
                    i += 1;
                }
                let mut w: u32 = 0;
                while w < 256 {
                    terrain.append(self.terrain.entry((match_id, w)).read());
                    w += 1;
                }
            }
            MatchSnapshot {
                info,
                team0: self.teams.entry((match_id, 0)).read(),
                team1: self.teams.entry((match_id, 1)).read(),
                moles,
                terrain,
            }
        }

        fn get_turn(self: @ContractState, match_id: u64, turn: u32) -> TurnRecord {
            self.turns.entry((match_id, turn)).read()
        }

        fn match_of_token(self: @ContractState, token_id: felt252) -> u64 {
            self.token_match.entry(token_id).read()
        }

        fn open_duels(self: @ContractState) -> Array<u64> {
            let mut out = array![];
            let mut i: u64 = 0;
            while i < self.open_duels.len() {
                out.append(self.open_duels.at(i).read());
                i += 1;
            }
            out
        }

        fn turn_timeout(self: @ContractState) -> u64 {
            TURN_TIMEOUT
        }

        fn engine_class_hash(self: @ContractState) -> ClassHash {
            self.engine_class_hash.read()
        }

        fn add_ruleset(ref self: ContractState, ruleset: Ruleset) -> u32 {
            self.ownable.assert_only_owner();
            self._add_ruleset(ruleset)
        }
    }

    // ------------------------------------------------------------------ EGS

    #[abi(embed_v0)]
    impl GameTokenDataImpl of IMinigameTokenData<ContractState> {
        fn score(self: @ContractState, token_id: felt252) -> u64 {
            let match_id = self.token_match.entry(token_id).read();
            if match_id == 0 {
                return 0;
            }
            let info = self.matches.entry(match_id).read();
            if info.status == MatchStatus::OPEN || info.status == MatchStatus::CANCELLED {
                return 0;
            }
            let team: u8 = if info.token0 == token_id {
                0
            } else {
                1
            };
            let state = self.load_state(match_id, @info);
            score_of(@state, team)
        }

        fn game_over(self: @ContractState, token_id: felt252) -> bool {
            let match_id = self.token_match.entry(token_id).read();
            if match_id == 0 {
                return false;
            }
            let status = self.matches.entry(match_id).read().status;
            status == MatchStatus::FINISHED || status == MatchStatus::CANCELLED
        }

        fn new_game(self: @ContractState, token_id: felt252) -> bool {
            let id: u256 = token_id.into();
            let owner = self.erc721._owner_of(id);
            !owner.is_zero() && self.token_match.entry(token_id).read() == 0
        }

        fn score_batch(self: @ContractState, token_ids: Span<felt252>) -> Array<u64> {
            let mut out = array![];
            for t in token_ids {
                out.append(self.score(*t));
            }
            out
        }

        fn game_over_batch(self: @ContractState, token_ids: Span<felt252>) -> Array<bool> {
            let mut out = array![];
            for t in token_ids {
                out.append(self.game_over(*t));
            }
            out
        }
    }

    #[abi(embed_v0)]
    impl SettingsImpl of IMinigameSettings<ContractState> {
        fn settings_exist(self: @ContractState, settings_id: u32) -> bool {
            settings_id >= 1 && settings_id <= self.ruleset_count.read()
        }

        fn settings_exist_batch(self: @ContractState, settings_ids: Span<u32>) -> Array<bool> {
            let mut out = array![];
            for id in settings_ids {
                out.append(self.settings_exist(*id));
            }
            out
        }
    }

    #[abi(embed_v0)]
    impl SettingsDetailsImpl of IMinigameSettingsDetails<ContractState> {
        fn settings_count(self: @ContractState) -> u32 {
            self.ruleset_count.read()
        }

        fn settings_details(self: @ContractState, settings_id: u32) -> GameSettingDetails {
            let r = self.rulesets.entry(settings_id).read();
            let settings = array![
                GameSetting { name: 'Moles per team', value: r.moles_per_team.into() },
                GameSetting { name: 'CPU difficulty', value: r.difficulty.into() },
            ];
            GameSettingDetails {
                name: r.name, description: r.description, settings: settings.span(),
            }
        }

        fn settings_details_batch(
            self: @ContractState, settings_ids: Span<u32>,
        ) -> Array<GameSettingDetails> {
            let mut out = array![];
            for id in settings_ids {
                out.append(self.settings_details(*id));
            }
            out
        }
    }

    // ------------------------------------------------------------------ internals

    fn record_to_mole(r: MoleRecord) -> Mole {
        Mole {
            team: r.team,
            x: r.x,
            y: r.y,
            vx: r.vx,
            vy: r.vy,
            hp: r.hp,
            alive: r.alive,
            grounded: r.grounded,
            facing: r.facing,
        }
    }

    fn mole_to_record(m: Mole) -> MoleRecord {
        MoleRecord {
            team: m.team,
            x: m.x,
            y: m.y,
            vx: m.vx,
            vy: m.vy,
            hp: m.hp,
            alive: m.alive,
            grounded: m.grounded,
            facing: m.facing,
        }
    }

    fn pack_moves(action: @TurnAction) -> felt252 {
        let mut packed: felt252 = 0;
        let mut unit: felt252 = 1;
        for m in *action.moves {
            let kind: felt252 = (*m.kind).into();
            let count: felt252 = (*m.count).into();
            packed += unit * (kind + 256 * count);
            unit *= 65536;
        }
        packed
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn open_duel(
            ref self: ContractState,
            token_id: felt252,
            caller: ContractAddress,
            escrow: ContractAddress,
        ) -> u64 {
            self.assert_fresh_token(token_id, caller);
            let settings_id = self.ruleset_of_token(token_id);
            let ruleset = self.rulesets.entry(settings_id).read();
            let match_id = self.next_match_id();
            let now = get_block_timestamp();
            self
                .matches
                .entry(match_id)
                .write(
                    MatchInfo {
                        mode: MODE_DUEL,
                        status: MatchStatus::OPEN,
                        winner: 255,
                        settings_id,
                        moles_per_team: ruleset.moles_per_team,
                        difficulty: ruleset.difficulty,
                        turn: 0,
                        current_team: 0,
                        active_mole: 0,
                        wind_offset: 0,
                        seed: 0,
                        rng: 0,
                        token0: token_id,
                        token1: NO_TOKEN,
                        player0: caller,
                        player1: Zero::zero(),
                        escrow,
                        created_at: now,
                        last_action_at: now,
                    },
                );
            self.token_match.entry(token_id).write(match_id);
            self.push_open_duel(match_id);
            self
                .emit(
                    MatchCreated {
                        match_id, mode: MODE_DUEL, token_id, player: caller, settings_id,
                    },
                );
            match_id
        }

        /// Mints a (transferable) game token to the caller through this
        /// contract's own EGS `mint` entrypoint.
        fn mint_for_caller(
            ref self: ContractState, player_name: felt252, settings_id: u32,
        ) -> felt252 {
            let to = get_caller_address();
            let salt: u16 = ((self.match_count.read() + 1) % 0x10000).try_into().unwrap();
            IMinigameTokenDispatcher { contract_address: get_contract_address() }
                .mint(
                    Option::Some(player_name),
                    Option::Some(settings_id),
                    Option::None,
                    Option::None,
                    Option::None,
                    Option::None,
                    Option::None,
                    to,
                    false,
                    false,
                    salt,
                    0,
                )
        }

        /// Owner of an existing token (panics if it does not exist).
        fn token_owner(self: @ContractState, token_id: felt252) -> ContractAddress {
            let id: u256 = token_id.into();
            let owner = self.erc721._owner_of(id);
            assert(!owner.is_zero(), 'token does not exist');
            owner
        }

        fn _add_ruleset(ref self: ContractState, ruleset: Ruleset) -> u32 {
            assert(ruleset.moles_per_team >= 1 && ruleset.moles_per_team <= 4, Errors::BAD_RULESET);
            assert(ruleset.difficulty <= 2, Errors::BAD_RULESET);
            let id = self.ruleset_count.read() + 1;
            self.ruleset_count.write(id);
            let name = ruleset.name.clone();
            self.rulesets.entry(id).write(ruleset);
            self.emit(RulesetAdded { settings_id: id, name });
            id
        }

        fn ruleset_of_token(self: @ContractState, token_id: felt252) -> u32 {
            let id = unpack_settings_id(token_id);
            if id == 0 {
                return DEFAULT_RULESET;
            }
            assert(id <= self.ruleset_count.read(), Errors::BAD_RULESET);
            id
        }

        fn assert_fresh_token(self: @ContractState, token_id: felt252, player: ContractAddress) {
            self.minigame_token.assert_owner_and_playable(token_id, player);
            assert(self.token_match.entry(token_id).read() == 0, Errors::TOKEN_USED);
        }

        fn next_match_id(ref self: ContractState) -> u64 {
            let id = self.match_count.read() + 1;
            self.match_count.write(id);
            id
        }

        fn read_match(self: @ContractState, match_id: u64) -> MatchInfo {
            assert(match_id != 0 && match_id <= self.match_count.read(), Errors::NO_MATCH);
            self.matches.entry(match_id).read()
        }

        /// Seed from the match, both tokens and the including transaction.
        fn derive_seed(
            self: @ContractState, match_id: u64, token_a: felt252, token_b: felt252,
        ) -> u64 {
            let tx = get_tx_info();
            let h = poseidon_hash_span(
                array![
                    'BURROW_BRAWL', match_id.into(), token_a, token_b, get_block_timestamp().into(),
                    get_block_number().into(), tx.transaction_hash,
                ]
                    .span(),
            );
            let wide: u256 = h.into();
            let seed: u64 = (wide.low % 0x10000000000000000).try_into().unwrap();
            if seed == 0 {
                1
            } else {
                seed
            }
        }

        fn push_open_duel(ref self: ContractState, match_id: u64) {
            let idx = self.open_duels.len();
            self.open_duels.push(match_id);
            self.open_duel_index.entry(match_id).write(idx + 1);
        }

        fn remove_open_duel(ref self: ContractState, match_id: u64) {
            let slot = self.open_duel_index.entry(match_id).read();
            if slot == 0 {
                return;
            }
            let idx = slot - 1;
            let last_idx = self.open_duels.len() - 1;
            if idx != last_idx {
                let last = self.open_duels.at(last_idx).read();
                self.open_duels.at(idx).write(last);
                self.open_duel_index.entry(last).write(idx + 1);
            }
            let _ = self.open_duels.pop();
            self.open_duel_index.entry(match_id).write(0);
        }

        fn engine(self: @ContractState) -> IEngineLibraryDispatcher {
            IEngineLibraryDispatcher { class_hash: self.engine_class_hash.read() }
        }

        fn load_state(self: @ContractState, match_id: u64, info: @MatchInfo) -> EngineState {
            let config = MatchConfig {
                mode: *info.mode,
                moles_per_team: *info.moles_per_team,
                difficulty: *info.difficulty,
            };
            let mut terrain: Array<u128> = array![];
            let mut w: u32 = 0;
            while w < 256 {
                terrain.append(self.terrain.entry((match_id, w)).read());
                w += 1;
            }
            let mut moles: Array<Mole> = array![];
            let n: u32 = 2 * (*info.moles_per_team).into();
            let mut i: u32 = 0;
            while i < n {
                moles.append(record_to_mole(self.moles.entry((match_id, i)).read()));
                i += 1;
            }
            let wind: i64 = (*info.wind_offset).into();
            EngineState {
                config,
                terrain,
                moles,
                team0: self.teams.entry((match_id, 0)).read(),
                team1: self.teams.entry((match_id, 1)).read(),
                turn: *info.turn,
                current_team: *info.current_team,
                active_mole: (*info.active_mole).into(),
                wind: wind - WIND_OFFSET,
                rng: *info.rng,
                status: if *info.status == MatchStatus::ACTIVE {
                    STATUS_ACTIVE
                } else {
                    STATUS_FINISHED
                },
                winner: *info.winner,
            }
        }

        /// First write of a freshly generated match (writes every word).
        fn persist_new(
            ref self: ContractState, match_id: u64, ref info: MatchInfo, state: @EngineState,
        ) {
            let mut w: u32 = 0;
            for word in state.terrain.span() {
                self.terrain.entry((match_id, w)).write(*word);
                w += 1;
            }
            let mut i: u32 = 0;
            for m in state.moles.span() {
                self.moles.entry((match_id, i)).write(mole_to_record(*m));
                i += 1;
            }
            self.write_header(match_id, ref info, state);
        }

        /// Writes back only what changed.
        fn persist(
            ref self: ContractState, match_id: u64, ref info: MatchInfo, state: @EngineState,
        ) {
            let mut w: u32 = 0;
            for word in state.terrain.span() {
                let slot = self.terrain.entry((match_id, w));
                if slot.read() != *word {
                    slot.write(*word);
                }
                w += 1;
            }
            let mut i: u32 = 0;
            for m in state.moles.span() {
                let rec = mole_to_record(*m);
                let slot = self.moles.entry((match_id, i));
                if slot.read() != rec {
                    slot.write(rec);
                }
                i += 1;
            }
            self.write_header(match_id, ref info, state);
        }

        fn write_header(
            ref self: ContractState, match_id: u64, ref info: MatchInfo, state: @EngineState,
        ) {
            self.teams.entry((match_id, 0)).write(*state.team0);
            self.teams.entry((match_id, 1)).write(*state.team1);
            let was_active = info.status == MatchStatus::ACTIVE;
            info.turn = *state.turn;
            info.current_team = *state.current_team;
            info.active_mole = (*state.active_mole).try_into().unwrap();
            info.wind_offset = (*state.wind + WIND_OFFSET).try_into().unwrap();
            info.rng = *state.rng;
            info.winner = *state.winner;
            if *state.status == STATUS_FINISHED {
                info.status = MatchStatus::FINISHED;
            }
            self.matches.entry(match_id).write(info);
            if was_active && info.status == MatchStatus::FINISHED {
                self.emit(MatchFinished { match_id, winner: info.winner });
                self.minigame_token.refresh_metadata(info.token0);
                if info.token1 != NO_TOKEN {
                    self.minigame_token.refresh_metadata(info.token1);
                }
            }
        }

        fn record_turn(ref self: ContractState, match_id: u64, played: @PlayedTurn) {
            let action = played.action;
            let record = TurnRecord {
                team: *played.team,
                mole: (*played.mole).try_into().unwrap(),
                weapon: *action.weapon,
                facing: *action.facing,
                aim: *action.aim,
                power: *action.power,
                fuse: *action.fuse,
                target_x: *action.target_x,
                target_y: *action.target_y,
                move_count: (*action.moves).len().try_into().unwrap(),
                moves_packed: pack_moves(action),
            };
            self.turns.entry((match_id, *played.turn)).write(record);
            self.emit(TurnPlayed { match_id, turn: *played.turn, record });
        }
    }
}
