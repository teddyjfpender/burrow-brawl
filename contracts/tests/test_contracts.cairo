//! Integration tests: EGS game token, solo (P2E) and duel (P2P) flows, the
//! Arena metagame and the Wager escrow.

use burrow_brawl::engine::types::{Move, TurnAction};
use burrow_brawl::interfaces::{
    IArenaDispatcher, IArenaDispatcherTrait, IBurrowBrawlDispatcher, IBurrowBrawlDispatcherTrait,
    IFaucetTokenDispatcher, IFaucetTokenDispatcherTrait, IRewardTokenDispatcher,
    IRewardTokenDispatcherTrait, IWagerDispatcher, IWagerDispatcherTrait, MatchStatus, WagerStatus,
};
use game_components_interfaces::leaderboard::{ILeaderboardDispatcher, ILeaderboardDispatcherTrait};
use game_components_interfaces::minigame::{
    IMinigameSettingsDetailsDispatcher, IMinigameSettingsDetailsDispatcherTrait,
};
use game_components_interfaces::token::core::{
    IMinigameTokenDataDispatcher, IMinigameTokenDataDispatcherTrait, IMinigameTokenDispatcher,
    IMinigameTokenDispatcherTrait,
};
use openzeppelin_interfaces::token::erc20::{IERC20Dispatcher, IERC20DispatcherTrait};
use openzeppelin_interfaces::token::erc721::{IERC721Dispatcher, IERC721DispatcherTrait};
use snforge_std::{
    ContractClassTrait, DeclareResultTrait, declare, start_cheat_block_timestamp_global,
    start_cheat_caller_address, start_cheat_caller_address_global, stop_cheat_caller_address,
    stop_cheat_caller_address_global,
};
use starknet::{ClassHash, ContractAddress};

const ONE: u256 = 1_000000000000000000;

fn addr(v: felt252) -> ContractAddress {
    v.try_into().unwrap()
}

fn owner() -> ContractAddress {
    addr('owner')
}

fn alice() -> ContractAddress {
    addr('alice')
}

fn bob() -> ContractAddress {
    addr('bob')
}

#[derive(Drop, Copy)]
struct World {
    game: ContractAddress,
    engine: ClassHash,
    usd: ContractAddress,
    grub: ContractAddress,
    arena: ContractAddress,
    wager: ContractAddress,
}

fn deploy_world() -> World {
    start_cheat_block_timestamp_global(1_000_000);
    let engine = *declare("Engine").unwrap().contract_class().class_hash;
    let game_class = declare("BurrowBrawl").unwrap().contract_class();
    let mut calldata: Array<felt252> = array![];
    owner().serialize(ref calldata);
    owner().serialize(ref calldata);
    let base_uri: ByteArray = "https://example.invalid/token/";
    base_uri.serialize(ref calldata);
    let client: ByteArray = "https://example.invalid/";
    client.serialize(ref calldata);
    engine.serialize(ref calldata);
    let (game, _) = game_class.deploy(@calldata).unwrap();

    let faucet_class = declare("FaucetToken").unwrap().contract_class();
    let mut c: Array<felt252> = array![];
    let name: ByteArray = "Test USD";
    let sym: ByteArray = "tUSD";
    name.serialize(ref c);
    sym.serialize(ref c);
    let (usd, _) = faucet_class.deploy(@c).unwrap();

    let reward_class = declare("RewardToken").unwrap().contract_class();
    let (grub, _) = reward_class.deploy(@array![owner().into()]).unwrap();

    let arena_class = declare("Arena").unwrap().contract_class();
    let mut a: Array<felt252> = array![owner().into(), game.into(), grub.into()];
    let per_point: u256 = ONE / 100;
    per_point.serialize(ref a);
    let (arena, _) = arena_class.deploy(@a).unwrap();

    let wager_class = declare("Wager").unwrap().contract_class();
    let (wager, _) = wager_class
        .deploy(@array![owner().into(), game.into(), owner().into(), 250])
        .unwrap();

    start_cheat_caller_address(grub, owner());
    IRewardTokenDispatcher { contract_address: grub }.set_minter(arena, true);
    stop_cheat_caller_address(grub);
    World { game, engine, usd, grub, arena, wager }
}

fn mint_token(w: World, to: ContractAddress, settings_id: u32, salt: u16) -> felt252 {
    start_cheat_caller_address(w.game, to);
    let id = IMinigameTokenDispatcher { contract_address: w.game }
        .mint(
            Option::Some('player'),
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
        );
    stop_cheat_caller_address(w.game);
    id
}

fn skip() -> TurnAction {
    let moves: Array<Move> = array![];
    TurnAction {
        moves: moves.span(),
        weapon: 9,
        facing: 1,
        aim: 90,
        power: 0,
        fuse: 3,
        target_x: 0,
        target_y: 0,
    }
}

fn game(w: World) -> IBurrowBrawlDispatcher {
    IBurrowBrawlDispatcher { contract_address: w.game }
}

fn fund(w: World, who: ContractAddress, spender: ContractAddress, amount: u256) {
    start_cheat_caller_address_global(who);
    IFaucetTokenDispatcher { contract_address: w.usd }.faucet(amount);
    IERC20Dispatcher { contract_address: w.usd }.approve(spender, amount);
    stop_cheat_caller_address_global();
}

/// Plays skip turns as `who` until the solo match ends (the CPU wins).
fn play_out_solo(w: World, who: ContractAddress, match_id: u64) {
    start_cheat_caller_address(w.game, who);
    let mut guard: u32 = 0;
    while game(w).get_match(match_id).status == MatchStatus::ACTIVE && guard < 60 {
        game(w).play_turn(match_id, skip());
        guard += 1;
    }
    stop_cheat_caller_address(w.game);
}

#[test]
fn test_settings_are_published() {
    let w = deploy_world();
    let s = IMinigameSettingsDetailsDispatcher { contract_address: w.game };
    assert_eq!(s.settings_count(), 5);
    assert_eq!(s.settings_details(1).name, "Skirmish");
    assert_eq!(game(w).engine_class_hash(), w.engine);
}

#[test]
fn test_solo_match_lifecycle() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 1, 1);
    let data = IMinigameTokenDataDispatcher { contract_address: w.game };
    assert!(data.new_game(token));
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).start_solo(token);
    stop_cheat_caller_address(w.game);
    assert!(!data.new_game(token));
    assert_eq!(game(w).match_of_token(token), match_id);

    let snap = game(w).get_snapshot(match_id);
    assert_eq!(snap.moles.len(), 6);
    assert_eq!(snap.terrain.len(), 256);
    assert_eq!(snap.info.status, MatchStatus::ACTIVE);

    // A player turn is answered by the CPU in the same transaction.
    start_cheat_caller_address(w.game, alice());
    game(w).play_turn(match_id, skip());
    stop_cheat_caller_address(w.game);
    let info = game(w).get_match(match_id);
    assert_eq!(info.current_team, 0);
    assert_eq!(game(w).get_turn(match_id, 1).team, 1);

    play_out_solo(w, alice(), match_id);
    assert!(data.game_over(token));
    assert_eq!(game(w).get_match(match_id).winner, 1);
}

#[test]
#[should_panic(expected: 'token already used')]
fn test_token_cannot_be_reused() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 2, 1);
    start_cheat_caller_address(w.game, alice());
    game(w).start_solo(token);
    game(w).start_solo(token);
}

#[test]
#[should_panic]
fn test_only_owner_can_play() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 2, 1);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).start_solo(token);
    stop_cheat_caller_address(w.game);
    start_cheat_caller_address(w.game, bob());
    game(w).play_turn(match_id, skip());
}

#[test]
fn test_duel_alternates_and_resigns() {
    let w = deploy_world();
    let ta = mint_token(w, alice(), 5, 1);
    let tb = mint_token(w, bob(), 5, 2);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).create_duel(ta, 0.try_into().unwrap());
    stop_cheat_caller_address(w.game);
    assert_eq!(game(w).open_duels(), array![match_id]);

    start_cheat_caller_address(w.game, bob());
    game(w).join_duel(match_id, tb);
    stop_cheat_caller_address(w.game);
    assert_eq!(game(w).open_duels().len(), 0);
    assert_eq!(game(w).get_match(match_id).status, MatchStatus::ACTIVE);

    start_cheat_caller_address(w.game, alice());
    game(w).play_turn(match_id, skip());
    stop_cheat_caller_address(w.game);
    assert_eq!(game(w).get_match(match_id).current_team, 1);

    start_cheat_caller_address(w.game, bob());
    game(w).play_turn(match_id, skip());
    game(w).resign(match_id);
    stop_cheat_caller_address(w.game);
    let info = game(w).get_match(match_id);
    assert_eq!(info.status, MatchStatus::FINISHED);
    assert_eq!(info.winner, 0);
    let data = IMinigameTokenDataDispatcher { contract_address: w.game };
    assert!(data.score(ta) >= 1000);
    assert!(data.game_over(tb));
}

#[test]
fn test_duel_timeout_claim() {
    let w = deploy_world();
    let ta = mint_token(w, alice(), 4, 1);
    let tb = mint_token(w, bob(), 4, 2);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).create_duel(ta, 0.try_into().unwrap());
    stop_cheat_caller_address(w.game);
    start_cheat_caller_address(w.game, bob());
    game(w).join_duel(match_id, tb);
    stop_cheat_caller_address(w.game);
    start_cheat_block_timestamp_global(1_000_000 + 10_000);
    start_cheat_caller_address(w.game, bob());
    game(w).claim_timeout(match_id);
    stop_cheat_caller_address(w.game);
    assert_eq!(game(w).get_match(match_id).winner, 1);
}

#[test]
fn test_arena_p2e_season() {
    let w = deploy_world();
    let arena = IArenaDispatcher { contract_address: w.arena };
    start_cheat_caller_address(w.arena, owner());
    let season = arena
        .create_season(w.usd, 10 * ONE, 4, 1_000_000, 1_100_000, 1000, array![6000, 4000].span());
    stop_cheat_caller_address(w.arena);

    fund(w, alice(), w.arena, 10 * ONE);
    fund(w, bob(), w.arena, 10 * ONE);
    start_cheat_caller_address(w.arena, alice());
    let ta = arena.enter(season, 'alice');
    stop_cheat_caller_address(w.arena);
    start_cheat_caller_address(w.arena, bob());
    let tb = arena.enter(season, 'bob');
    stop_cheat_caller_address(w.arena);
    assert_eq!(arena.season(season).prize_pool, 20 * ONE);
    assert_eq!(IERC721Dispatcher { contract_address: w.game }.owner_of(ta.into()), alice());

    // Both play a Showdown (1v1) solo game to the end.
    start_cheat_caller_address(w.game, alice());
    let ma = game(w).start_solo(ta);
    stop_cheat_caller_address(w.game);
    play_out_solo(w, alice(), ma);
    start_cheat_caller_address(w.game, bob());
    let mb = game(w).start_solo(tb);
    stop_cheat_caller_address(w.game);
    play_out_solo(w, bob(), mb);

    arena.submit_score(ta);
    arena.submit_score(tb);
    let lb = ILeaderboardDispatcher { contract_address: w.arena };
    assert_eq!(lb.get_leaderboard_length(season), 2);

    // Earn: GRUB proportional to score (zero when the CPU took no damage).
    let score_a = IMinigameTokenDataDispatcher { contract_address: w.game }.score(ta);
    let reward = arena.claim_reward(ta);
    assert_eq!(reward, score_a.into() * (ONE / 100));
    assert_eq!(IERC20Dispatcher { contract_address: w.grub }.balance_of(alice()), reward);

    // Prizes after the submission window.
    start_cheat_block_timestamp_global(1_100_000 + 1000);
    let first = lb.get_leaderboard_entry(season, 1);
    let winner = IERC721Dispatcher { contract_address: w.game }.owner_of(first.id.into());
    let before = IERC20Dispatcher { contract_address: w.usd }.balance_of(winner);
    arena.claim_prize(season, 1);
    arena.claim_prize(season, 2);
    let after = IERC20Dispatcher { contract_address: w.usd }.balance_of(winner);
    assert!(after - before >= 8 * ONE);
    assert_eq!(IERC20Dispatcher { contract_address: w.usd }.balance_of(w.arena), 0);
}

#[test]
#[should_panic(expected: 'game is not over')]
fn test_arena_rejects_unfinished_games() {
    let w = deploy_world();
    let arena = IArenaDispatcher { contract_address: w.arena };
    start_cheat_caller_address(w.arena, owner());
    let season = arena.create_season(w.usd, 0, 2, 1_000_000, 1_100_000, 1000, array![].span());
    stop_cheat_caller_address(w.arena);
    start_cheat_caller_address(w.arena, alice());
    let t = arena.enter(season, 'alice');
    stop_cheat_caller_address(w.arena);
    arena.submit_score(t);
}

#[test]
fn test_wager_p2p_stakes() {
    let w = deploy_world();
    let wager = IWagerDispatcher { contract_address: w.wager };
    let usd = IERC20Dispatcher { contract_address: w.usd };
    fund(w, alice(), w.wager, 50 * ONE);
    fund(w, bob(), w.wager, 50 * ONE);

    start_cheat_caller_address(w.wager, alice());
    let match_id = wager.create('alice', 5, w.usd, 50 * ONE);
    stop_cheat_caller_address(w.wager);
    assert_eq!(game(w).get_match(match_id).player0, alice());
    assert_eq!(game(w).get_match(match_id).escrow, w.wager);

    start_cheat_caller_address(w.wager, bob());
    let tb = wager.accept(match_id, 'bob');
    stop_cheat_caller_address(w.wager);
    assert_eq!(IERC721Dispatcher { contract_address: w.game }.owner_of(tb.into()), bob());
    assert_eq!(wager.wager(match_id).status, WagerStatus::ACCEPTED);
    assert_eq!(game(w).get_match(match_id).player1, bob());
    assert_eq!(usd.balance_of(w.wager), 100 * ONE);

    start_cheat_caller_address(w.game, alice());
    game(w).resign(match_id);
    stop_cheat_caller_address(w.game);
    wager.settle(match_id);
    // 2.5% rake to the treasury (owner).
    assert_eq!(usd.balance_of(bob()), 100 * ONE - 2_500000000000000000);
    assert_eq!(usd.balance_of(owner()), 2_500000000000000000);
    assert_eq!(wager.wager(match_id).status, WagerStatus::SETTLED);
}

#[test]
fn test_one_transaction_entrypoints() {
    let w = deploy_world();
    start_cheat_caller_address(w.game, alice());
    let solo = game(w).mint_and_start_solo('alice', 4);
    let duel = game(w).mint_and_create_duel('alice', 5);
    stop_cheat_caller_address(w.game);
    assert_eq!(game(w).get_match(solo).status, MatchStatus::ACTIVE);
    assert_eq!(game(w).get_match(duel).status, MatchStatus::OPEN);
    start_cheat_caller_address(w.game, bob());
    game(w).mint_and_join_duel(duel, 'bob');
    stop_cheat_caller_address(w.game);
    let info = game(w).get_match(duel);
    assert_eq!(info.status, MatchStatus::ACTIVE);
    assert_eq!(info.player1, bob());
    assert_eq!(IERC721Dispatcher { contract_address: w.game }.owner_of(info.token1.into()), bob());
}

#[test]
#[should_panic(expected: 'only escrow may join')]
fn test_escrowed_duel_cannot_be_joined_directly() {
    let w = deploy_world();
    let ta = mint_token(w, alice(), 5, 1);
    let tb = mint_token(w, bob(), 5, 2);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).create_duel(ta, w.wager);
    stop_cheat_caller_address(w.game);
    start_cheat_caller_address(w.game, bob());
    game(w).join_duel(match_id, tb);
}

#[test]
fn test_wager_cancel_refunds_host() {
    let w = deploy_world();
    let wager = IWagerDispatcher { contract_address: w.wager };
    fund(w, alice(), w.wager, 5 * ONE);
    start_cheat_caller_address(w.wager, alice());
    let match_id = wager.create('alice', 5, w.usd, 5 * ONE);
    wager.cancel(match_id);
    stop_cheat_caller_address(w.wager);
    assert_eq!(IERC20Dispatcher { contract_address: w.usd }.balance_of(alice()), 5 * ONE);
    assert_eq!(game(w).get_match(match_id).status, MatchStatus::CANCELLED);
}

#[test]
fn test_gas_solo_turn_with_cpu_reply() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 3, 1);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).start_solo(token);
    let moves: Array<Move> = array![Move { kind: 1, count: 3 }];
    game(w)
        .play_turn(
            match_id,
            TurnAction {
                moves: moves.span(),
                weapon: 0,
                facing: 1,
                aim: 135,
                power: 70,
                fuse: 3,
                target_x: 0,
                target_y: 0,
            },
        );
}

#[test]
fn test_gas_baseline_start_solo() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 3, 1);
    start_cheat_caller_address(w.game, alice());
    let _match_id = game(w).start_solo(token);
}

#[test]
fn test_gas_solo_skip_turn() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 3, 1);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).start_solo(token);
    game(w).play_turn(match_id, skip());
}

#[test]
fn test_gas_view_snapshot() {
    let w = deploy_world();
    let token = mint_token(w, alice(), 3, 1);
    start_cheat_caller_address(w.game, alice());
    let match_id = game(w).start_solo(token);
    let _s = game(w).get_snapshot(match_id);
    let _t = game(w).get_snapshot(match_id);
}
