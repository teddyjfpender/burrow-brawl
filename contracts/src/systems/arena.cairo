//! # Arena — the play-to-earn metagame
//!
//! A metagame in the EGS sense: it mints game tokens on the player's behalf
//! (so the token records the Arena as its minter), gates entry behind an
//! ERC20 fee, ranks finished games on a per-season leaderboard built from
//! Provable Games' `LeaderboardComponent`, and pays out:
//!
//! * **Prizes** — the season's fee pool, split across the top places by
//!   basis-point shares, claimable after the submission window closes.
//! * **Rewards** — every finished Arena game mints `GRUB` proportional to
//!   its on-chain score (`score · reward_per_point`), once per token.

#[starknet::contract]
pub mod Arena {
    use core::num::traits::Zero;
    use game_components_interfaces::leaderboard::{ILeaderboard, LeaderboardResult};
    use game_components_interfaces::token::core::{
        IMinigameTokenDataDispatcher, IMinigameTokenDataDispatcherTrait, IMinigameTokenDispatcher,
        IMinigameTokenDispatcherTrait,
    };
    use game_components_metagame::leaderboard::leaderboard_component::{
        LeaderboardComponent, LeaderboardHooksEmptyImpl,
    };
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_interfaces::token::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use openzeppelin_interfaces::token::erc721::{IERC721Dispatcher, IERC721DispatcherTrait};
    use openzeppelin_introspection::src5::SRC5Component;
    use starknet::storage::{
        Map, StoragePathEntry, StoragePointerReadAccess, StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_block_timestamp, get_caller_address, get_contract_address};
    use crate::interfaces::{IArena, IRewardTokenDispatcher, IRewardTokenDispatcherTrait, Season};

    component!(path: LeaderboardComponent, storage: leaderboard, event: LeaderboardEvent);
    component!(path: SRC5Component, storage: src5, event: SRC5Event);
    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl LeaderboardImpl = LeaderboardComponent::LeaderboardImpl<ContractState>;
    #[abi(embed_v0)]
    impl SRC5Impl = SRC5Component::SRC5Impl<ContractState>;
    #[abi(embed_v0)]
    impl OwnableImpl = OwnableComponent::OwnableImpl<ContractState>;
    impl LeaderboardInternalImpl = LeaderboardComponent::LeaderboardInternalImpl<ContractState>;
    impl OwnableInternalImpl = OwnableComponent::InternalImpl<ContractState>;

    const BPS: u256 = 10000;
    /// Leaderboard size per season.
    const LEADERBOARD_SIZE: u32 = 100;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        leaderboard: LeaderboardComponent::Storage,
        #[substorage(v0)]
        src5: SRC5Component::Storage,
        #[substorage(v0)]
        ownable: OwnableComponent::Storage,
        game: ContractAddress,
        reward_token: ContractAddress,
        reward_per_point: u256,
        season_count: u64,
        seasons: Map<u64, Season>,
        prize_shares: Map<(u64, u32), u16>,
        prize_claimed: Map<(u64, u32), bool>,
        token_season: Map<felt252, u64>,
        score_submitted: Map<felt252, bool>,
        reward_claimed: Map<felt252, bool>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        #[flat]
        LeaderboardEvent: LeaderboardComponent::Event,
        #[flat]
        SRC5Event: SRC5Component::Event,
        #[flat]
        OwnableEvent: OwnableComponent::Event,
        SeasonCreated: SeasonCreated,
        Entered: Entered,
        ScoreSubmitted: ScoreSubmitted,
        PrizeClaimed: PrizeClaimed,
        RewardClaimed: RewardClaimed,
    }

    #[derive(Drop, starknet::Event)]
    pub struct SeasonCreated {
        #[key]
        pub season_id: u64,
        pub entry_fee: u256,
        pub start: u64,
        pub end: u64,
    }

    #[derive(Drop, starknet::Event)]
    pub struct Entered {
        #[key]
        pub season_id: u64,
        pub token_id: felt252,
        pub player: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct ScoreSubmitted {
        #[key]
        pub season_id: u64,
        pub token_id: felt252,
        pub score: u64,
        pub position: u32,
    }

    #[derive(Drop, starknet::Event)]
    pub struct PrizeClaimed {
        #[key]
        pub season_id: u64,
        pub position: u32,
        pub recipient: ContractAddress,
        pub amount: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct RewardClaimed {
        #[key]
        pub token_id: felt252,
        pub recipient: ContractAddress,
        pub amount: u256,
    }

    pub mod Errors {
        pub const BAD_WINDOW: felt252 = 'season window invalid';
        pub const BAD_SHARES: felt252 = 'prize shares exceed 100%';
        pub const NO_SEASON: felt252 = 'season does not exist';
        pub const NOT_OPEN: felt252 = 'season not open for entry';
        pub const NOT_ARENA_TOKEN: felt252 = 'token not entered via arena';
        pub const NOT_OVER: felt252 = 'game is not over';
        pub const ALREADY: felt252 = 'already done';
        pub const WINDOW_CLOSED: felt252 = 'submission window closed';
        pub const NOT_FINAL: felt252 = 'season not final yet';
        pub const NO_PRIZE: felt252 = 'no prize at position';
        pub const NOT_QUALIFIED: felt252 = 'score does not qualify';
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        game: ContractAddress,
        reward_token: ContractAddress,
        reward_per_point: u256,
    ) {
        self.ownable.initializer(owner);
        // The leaderboard is administered by the arena itself; seasons are
        // configured through the internal (un-gated) path in `create_season`.
        self.leaderboard.initializer(get_contract_address());
        self.game.write(game);
        self.reward_token.write(reward_token);
        self.reward_per_point.write(reward_per_point);
    }

    #[abi(embed_v0)]
    impl ArenaImpl of IArena<ContractState> {
        fn create_season(
            ref self: ContractState,
            entry_token: ContractAddress,
            entry_fee: u256,
            settings_id: u32,
            start: u64,
            end: u64,
            submission_period: u64,
            prize_shares_bps: Span<u16>,
        ) -> u64 {
            self.ownable.assert_only_owner();
            assert(end > start, Errors::BAD_WINDOW);
            let mut total: u32 = 0;
            for s in prize_shares_bps {
                total += (*s).into();
            }
            assert(total <= 10000, Errors::BAD_SHARES);
            let season_id = self.season_count.read() + 1;
            self.season_count.write(season_id);
            let mut place: u32 = 1;
            for s in prize_shares_bps {
                self.prize_shares.entry((season_id, place)).write(*s);
                place += 1;
            }
            self
                .seasons
                .entry(season_id)
                .write(
                    Season {
                        game: self.game.read(),
                        entry_token,
                        entry_fee,
                        settings_id,
                        start,
                        end,
                        submission_period,
                        prize_pool: 0,
                        entries: 0,
                        paid_places: prize_shares_bps.len(),
                    },
                );
            // Descending leaderboard; scores are snapshotted at submission.
            self.leaderboard._configure(season_id, LEADERBOARD_SIZE, false, Zero::zero());
            self.emit(SeasonCreated { season_id, entry_fee, start, end });
            season_id
        }

        fn enter(ref self: ContractState, season_id: u64, player_name: felt252) -> felt252 {
            let mut season = self.read_season(season_id);
            let now = get_block_timestamp();
            assert(now >= season.start && now < season.end, Errors::NOT_OPEN);
            let player = get_caller_address();
            if season.entry_fee > 0 {
                let paid = IERC20Dispatcher { contract_address: season.entry_token }
                    .transfer_from(player, get_contract_address(), season.entry_fee);
                assert(paid, 'entry fee transfer failed');
                season.prize_pool += season.entry_fee;
            }
            season.entries += 1;
            let salt: u16 = (season.entries % 0x10000).try_into().unwrap();
            let token_id = IMinigameTokenDispatcher { contract_address: season.game }
                .mint(
                    Option::Some(player_name),
                    Option::Some(season.settings_id),
                    Option::None,
                    Option::Some(season.end),
                    Option::None,
                    Option::None,
                    Option::None,
                    player,
                    true,
                    false,
                    salt,
                    0,
                );
            self.seasons.entry(season_id).write(season);
            self.token_season.entry(token_id).write(season_id);
            self.emit(Entered { season_id, token_id, player });
            token_id
        }

        fn submit_score(ref self: ContractState, token_id: felt252) {
            let season_id = self.token_season.entry(token_id).read();
            assert(season_id != 0, Errors::NOT_ARENA_TOKEN);
            assert(!self.score_submitted.entry(token_id).read(), Errors::ALREADY);
            let season = self.read_season(season_id);
            assert(
                get_block_timestamp() < season.end + season.submission_period,
                Errors::WINDOW_CLOSED,
            );
            let data = IMinigameTokenDataDispatcher { contract_address: season.game };
            assert(data.game_over(token_id), Errors::NOT_OVER);
            let score = data.score(token_id);
            let position = match self.leaderboard.find_position(season_id, score, token_id) {
                Option::Some(p) => p,
                Option::None => core::panic_with_felt252(Errors::NOT_QUALIFIED),
            };
            let result = self.leaderboard.submit_score(season_id, token_id, score, position);
            assert(result == LeaderboardResult::Success, Errors::NOT_QUALIFIED);
            self.score_submitted.entry(token_id).write(true);
            self.emit(ScoreSubmitted { season_id, token_id, score, position });
        }

        fn claim_prize(ref self: ContractState, season_id: u64, position: u32) {
            let season = self.read_season(season_id);
            assert(
                get_block_timestamp() >= season.end + season.submission_period, Errors::NOT_FINAL,
            );
            assert(!self.prize_claimed.entry((season_id, position)).read(), Errors::ALREADY);
            let share: u256 = self.prize_shares.entry((season_id, position)).read().into();
            assert(share > 0, Errors::NO_PRIZE);
            assert(
                position >= 1 && position <= self.leaderboard.get_leaderboard_length(season_id),
                Errors::NO_PRIZE,
            );
            let entry = self.leaderboard.get_leaderboard_entry(season_id, position);
            let recipient = IERC721Dispatcher { contract_address: season.game }
                .owner_of(entry.id.into());
            let amount = season.prize_pool * share / BPS;
            self.prize_claimed.entry((season_id, position)).write(true);
            if amount > 0 {
                let ok = IERC20Dispatcher { contract_address: season.entry_token }
                    .transfer(recipient, amount);
                assert(ok, 'prize transfer failed');
            }
            self.emit(PrizeClaimed { season_id, position, recipient, amount });
        }

        fn claim_reward(ref self: ContractState, token_id: felt252) -> u256 {
            let season_id = self.token_season.entry(token_id).read();
            assert(season_id != 0, Errors::NOT_ARENA_TOKEN);
            assert(!self.reward_claimed.entry(token_id).read(), Errors::ALREADY);
            let game = self.game.read();
            let data = IMinigameTokenDataDispatcher { contract_address: game };
            assert(data.game_over(token_id), Errors::NOT_OVER);
            let score: u256 = data.score(token_id).into();
            let amount = score * self.reward_per_point.read();
            let recipient = IERC721Dispatcher { contract_address: game }.owner_of(token_id.into());
            self.reward_claimed.entry(token_id).write(true);
            if amount > 0 {
                IRewardTokenDispatcher { contract_address: self.reward_token.read() }
                    .mint(recipient, amount);
            }
            self.emit(RewardClaimed { token_id, recipient, amount });
            amount
        }

        fn season(self: @ContractState, season_id: u64) -> Season {
            self.read_season(season_id)
        }

        fn season_count(self: @ContractState) -> u64 {
            self.season_count.read()
        }

        fn prize_share(self: @ContractState, season_id: u64, position: u32) -> u16 {
            self.prize_shares.entry((season_id, position)).read()
        }

        fn season_of_token(self: @ContractState, token_id: felt252) -> u64 {
            self.token_season.entry(token_id).read()
        }

        fn reward_claimed(self: @ContractState, token_id: felt252) -> bool {
            self.reward_claimed.entry(token_id).read()
        }

        fn prize_claimed(self: @ContractState, season_id: u64, position: u32) -> bool {
            self.prize_claimed.entry((season_id, position)).read()
        }

        fn reward_per_point(self: @ContractState) -> u256 {
            self.reward_per_point.read()
        }

        fn game(self: @ContractState) -> ContractAddress {
            self.game.read()
        }

        fn reward_token(self: @ContractState) -> ContractAddress {
            self.reward_token.read()
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        fn read_season(self: @ContractState, season_id: u64) -> Season {
            assert(season_id != 0 && season_id <= self.season_count.read(), Errors::NO_SEASON);
            self.seasons.entry(season_id).read()
        }
    }
}
