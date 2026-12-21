//! Supporting ERC20 tokens.

/// `GRUB` — the P2E reward token. Only approved minters (the Arena) can mint.
#[starknet::contract]
pub mod RewardToken {
    use openzeppelin_access::ownable::OwnableComponent;
    use openzeppelin_token::erc20::{DefaultConfig, ERC20Component, ERC20HooksEmptyImpl};
    use starknet::storage::{
        Map, StoragePathEntry, StoragePointerReadAccess, StoragePointerWriteAccess,
    };
    use starknet::{ContractAddress, get_caller_address};
    use crate::interfaces::IRewardToken;

    component!(path: ERC20Component, storage: erc20, event: ERC20Event);
    component!(path: OwnableComponent, storage: ownable, event: OwnableEvent);

    #[abi(embed_v0)]
    impl ERC20MixinImpl = ERC20Component::ERC20MixinImpl<ContractState>;
    #[abi(embed_v0)]
    impl OwnableImpl = OwnableComponent::OwnableImpl<ContractState>;
    impl ERC20InternalImpl = ERC20Component::InternalImpl<ContractState>;
    impl OwnableInternalImpl = OwnableComponent::InternalImpl<ContractState>;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        erc20: ERC20Component::Storage,
        #[substorage(v0)]
        ownable: OwnableComponent::Storage,
        minters: Map<ContractAddress, bool>,
        total_minted: u256,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    enum Event {
        #[flat]
        ERC20Event: ERC20Component::Event,
        #[flat]
        OwnableEvent: OwnableComponent::Event,
    }

    #[constructor]
    fn constructor(ref self: ContractState, owner: ContractAddress) {
        self.erc20.initializer("Grub", "GRUB");
        self.ownable.initializer(owner);
    }

    #[abi(embed_v0)]
    impl RewardTokenImpl of IRewardToken<ContractState> {
        fn mint(ref self: ContractState, to: ContractAddress, amount: u256) {
            assert(self.minters.entry(get_caller_address()).read(), 'caller is not a minter');
            self.total_minted.write(self.total_minted.read() + amount);
            self.erc20.mint(to, amount);
        }

        fn set_minter(ref self: ContractState, minter: ContractAddress, allowed: bool) {
            self.ownable.assert_only_owner();
            self.minters.entry(minter).write(allowed);
        }

        fn is_minter(self: @ContractState, account: ContractAddress) -> bool {
            self.minters.entry(account).read()
        }
    }
}

/// Free-for-all ERC20 used as the entry/stake currency on devnets and in tests.
#[starknet::contract]
pub mod FaucetToken {
    use openzeppelin_token::erc20::{DefaultConfig, ERC20Component, ERC20HooksEmptyImpl};
    use starknet::get_caller_address;
    use crate::interfaces::IFaucetToken;

    component!(path: ERC20Component, storage: erc20, event: ERC20Event);

    #[abi(embed_v0)]
    impl ERC20MixinImpl = ERC20Component::ERC20MixinImpl<ContractState>;
    impl ERC20InternalImpl = ERC20Component::InternalImpl<ContractState>;

    /// Max faucet drip per call: 1000 tokens (18 decimals).
    const MAX_DRIP: u256 = 1000_000000000000000000;

    #[storage]
    struct Storage {
        #[substorage(v0)]
        erc20: ERC20Component::Storage,
    }

    #[event]
    #[derive(Drop, starknet::Event)]
    enum Event {
        #[flat]
        ERC20Event: ERC20Component::Event,
    }

    #[constructor]
    fn constructor(ref self: ContractState, name: ByteArray, symbol: ByteArray) {
        self.erc20.initializer(name, symbol);
    }

    #[abi(embed_v0)]
    impl FaucetImpl of IFaucetToken<ContractState> {
        fn faucet(ref self: ContractState, amount: u256) {
            assert(amount <= MAX_DRIP, 'faucet drip too large');
            self.erc20.mint(get_caller_address(), amount);
        }
    }
}
