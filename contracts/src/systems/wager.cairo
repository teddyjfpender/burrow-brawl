//! # Wager — peer-to-peer stakes for duels
//!
//! Escrows equal ERC20 stakes from both duellists. The host creates a duel on
//! the game with this contract as its `escrow`, so the only way in is
//! `accept`, which collects the guest's stake atomically with joining. Once the
//! game reports the match finished, anyone may `settle`: the winner receives
//! both stakes minus the protocol rake; a draw refunds both sides.

#[starknet::contract]
pub mod Wager {
    use core::num::traits::Zero;
    use game_components_interfaces::token::core::{
        IMinigameTokenDispatcher, IMinigameTokenDispatcherTrait,
    };
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_interfaces::token::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
    use starknet::storage::{
        Map, StoragePathEntry, StoragePointerReadAccess, StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address, get_contract_address};
    use crate::interfaces::{
        IBurrowBrawlDispatcher, IBurrowBrawlDispatcherTrait, IWager, MatchStatus, WagerInfo,
        WagerStatus,
    };

    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl OwnableImpl = OwnableComponent::OwnableImpl<ContractState>;
    impl OwnableInternalImpl = OwnableComponent::InternalImpl<ContractState>;

    const BPS: u256 = 10000;
    const MAX_RAKE_BPS: u16 = 1000;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        ownable: OwnableComponent::Storage,
        game: ContractAddress,
        treasury: ContractAddress,
        rake_bps: u16,
        minted: u64,
        wagers: Map<u64, WagerInfo>,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    pub enum Event {
        #[flat]
        OwnableEvent: OwnableComponent::Event,
        WagerOpened: WagerOpened,
        WagerAccepted: WagerAccepted,
        WagerSettled: WagerSettled,
        WagerCancelled: WagerCancelled,
    }

    #[derive(Drop, starknet::Event)]
    pub struct WagerOpened {
        #[key]
        pub match_id: u64,
        pub host: ContractAddress,
        pub token: ContractAddress,
        pub stake: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct WagerAccepted {
        #[key]
        pub match_id: u64,
        pub guest: ContractAddress,
    }

    #[derive(Drop, starknet::Event)]
    pub struct WagerSettled {
        #[key]
        pub match_id: u64,
        pub winner: u8,
        pub payout: u256,
        pub rake: u256,
    }

    #[derive(Drop, starknet::Event)]
    pub struct WagerCancelled {
        #[key]
        pub match_id: u64,
    }

    pub mod Errors {
        pub const EXISTS: felt252 = 'wager already exists';
        pub const NOT_HOST: felt252 = 'caller is not the host';
        pub const NOT_OPEN: felt252 = 'wager is not open';
        pub const NOT_ACCEPTED: felt252 = 'wager not accepted';
        pub const NOT_FINISHED: felt252 = 'match not finished';
        pub const RAKE_TOO_HIGH: felt252 = 'rake too high';
        pub const ZERO_STAKE: felt252 = 'stake must be positive';
    }

    #[constructor]
    fn constructor(
        ref self: ContractState,
        owner: ContractAddress,
        game: ContractAddress,
        treasury: ContractAddress,
        rake_bps: u16,
    ) {
        assert(rake_bps <= MAX_RAKE_BPS, Errors::RAKE_TOO_HIGH);
        self.ownable.initializer(owner);
        self.game.write(game);
        self.treasury.write(treasury);
        self.rake_bps.write(rake_bps);
    }

    #[abi(embed_v0)]
    impl WagerImpl of IWager<ContractState> {
        fn create(
            ref self: ContractState,
            player_name: felt252,
            settings_id: u32,
            token: ContractAddress,
            stake: u256,
        ) -> u64 {
            assert(stake > 0, Errors::ZERO_STAKE);
            let host = get_caller_address();
            self.pull(token, host, stake);
            let token_id = self.mint_to(host, player_name, settings_id);
            let match_id = self.game_dispatcher().create_escrowed_duel(token_id, host);
            assert(self.wagers.entry(match_id).read().status == WagerStatus::NONE, Errors::EXISTS);
            self
                .wagers
                .entry(match_id)
                .write(
                    WagerInfo {
                        status: WagerStatus::OPEN, token, stake, host, guest: Zero::zero(),
                    },
                );
            self.emit(WagerOpened { match_id, host, token, stake });
            match_id
        }

        fn accept(ref self: ContractState, match_id: u64, player_name: felt252) -> felt252 {
            let mut w = self.wagers.entry(match_id).read();
            assert(w.status == WagerStatus::OPEN, Errors::NOT_OPEN);
            let guest = get_caller_address();
            assert(guest != w.host, 'cannot accept own wager');
            self.pull(w.token, guest, w.stake);
            w.status = WagerStatus::ACCEPTED;
            w.guest = guest;
            self.wagers.entry(match_id).write(w);
            let settings_id = self.game_dispatcher().get_match(match_id).settings_id;
            let token_id = self.mint_to(guest, player_name, settings_id);
            self.game_dispatcher().join_duel(match_id, token_id);
            self.emit(WagerAccepted { match_id, guest });
            token_id
        }

        fn cancel(ref self: ContractState, match_id: u64) {
            let mut w = self.wagers.entry(match_id).read();
            assert(w.status == WagerStatus::OPEN, Errors::NOT_OPEN);
            assert(get_caller_address() == w.host, Errors::NOT_HOST);
            w.status = WagerStatus::CANCELLED;
            self.wagers.entry(match_id).write(w);
            self.game_dispatcher().cancel_duel(match_id);
            self.push(w.token, w.host, w.stake);
            self.emit(WagerCancelled { match_id });
        }

        fn settle(ref self: ContractState, match_id: u64) {
            let mut w = self.wagers.entry(match_id).read();
            assert(w.status == WagerStatus::ACCEPTED, Errors::NOT_ACCEPTED);
            let info = self.game_dispatcher().get_match(match_id);
            assert(info.status == MatchStatus::FINISHED, Errors::NOT_FINISHED);
            w.status = WagerStatus::SETTLED;
            self.wagers.entry(match_id).write(w);
            let pot = w.stake * 2;
            if info.winner == 0 || info.winner == 1 {
                let rake = pot * self.rake_bps.read().into() / BPS;
                let payout = pot - rake;
                let winner_addr = if info.winner == 0 {
                    w.host
                } else {
                    w.guest
                };
                self.push(w.token, winner_addr, payout);
                if rake > 0 {
                    self.push(w.token, self.treasury.read(), rake);
                }
                self.emit(WagerSettled { match_id, winner: info.winner, payout, rake });
            } else {
                self.push(w.token, w.host, w.stake);
                self.push(w.token, w.guest, w.stake);
                self.emit(WagerSettled { match_id, winner: info.winner, payout: 0, rake: 0 });
            }
        }

        fn wager(self: @ContractState, match_id: u64) -> WagerInfo {
            self.wagers.entry(match_id).read()
        }

        fn rake_bps(self: @ContractState) -> u16 {
            self.rake_bps.read()
        }

        fn game(self: @ContractState) -> ContractAddress {
            self.game.read()
        }
    }

    #[generate_trait]
    impl InternalImpl of InternalTrait {
        /// Mints a game token for `to`; this contract is recorded as its minter.
        fn mint_to(
            ref self: ContractState, to: ContractAddress, player_name: felt252, settings_id: u32,
        ) -> felt252 {
            let n = self.minted.read() + 1;
            self.minted.write(n);
            IMinigameTokenDispatcher { contract_address: self.game.read() }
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
                    (n % 0x10000).try_into().unwrap(),
                    0,
                )
        }

        fn game_dispatcher(self: @ContractState) -> IBurrowBrawlDispatcher {
            IBurrowBrawlDispatcher { contract_address: self.game.read() }
        }

        fn pull(self: @ContractState, token: ContractAddress, from: ContractAddress, amount: u256) {
            let ok = IERC20Dispatcher { contract_address: token }
                .transfer_from(from, get_contract_address(), amount);
            assert(ok, 'stake transfer failed');
        }

        fn push(self: @ContractState, token: ContractAddress, to: ContractAddress, amount: u256) {
            let ok = IERC20Dispatcher { contract_address: token }.transfer(to, amount);
            assert(ok, 'payout transfer failed');
        }
    }
}
