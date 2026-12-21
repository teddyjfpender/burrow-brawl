# Burrow Brawl

Turn-based mole artillery in the late-90s style, with the game simulated **on chain** in Cairo on Starknet. You get destructible terrain, wind, grenades with fuses, air strikes, teleports and a weapon panel on right-click. Your moles take on the CPU or another player, and every turn is resolved by the same deterministic engine in Cairo and in TypeScript.

- **Play-to-Earn (P2E): the Arena.** Pay a season entry fee and get a soulbound EGS game token. Beat the CPU for a high score and climb the leaderboard. You can claim `GRUB` reward tokens and a share of the prize pool.
- **Peer-to-Peer (P2P): Duels.** Challenge another wallet to an alternating-turn match, either friendly or with a stake. Stakes are escrowed by the `Wager` contract and paid to the winner, less a small rake. A draw refunds both players.
- **Offline.** Single player against the CPU, or hot-seat for two players on one keyboard. It needs no chain and uses the same engine.

The game, its characters, names and art are original. It follows the conventions of the classic artillery genre but is not a copy of any existing title.

## Architecture

```
contracts/            Cairo (Scarb) — engine + EGS game + Arena (P2E) + Wager (P2P) + tokens
packages/engine       @burrow-brawl/engine    deterministic TS engine (bit-identical to Cairo), AI, codec, GameBackend + LocalBackend
packages/starknet     @burrow-brawl/starknet  typed ABIs, client, StarknetBackend, deploy helpers
packages/renderer     @burrow-brawl/renderer  Canvas2D renderer, classic HUD, weapon panel, particles, WebAudio synth
apps/web              @burrow-brawl/web       Vite app: menus, game controller, Arena, Duels lobby, wallet
docs/ENGINE_SPEC.md   normative engine specification (integer physics, RNG, weapons, AI)
```

**Determinism.**
- The engine is all-integer: 1/16384-cell fixed point, a 64-bit LCG, and a sine table.
- `docs/ENGINE_SPEC.md` specifies it. It is implemented twice, in `contracts/src/engine` and in `packages/engine`.
- `packages/engine/scripts/gen-vectors.ts` produces conformance vectors (122 turns across 4 matches, including CPU decisions). They are checked by both `contracts/tests/test_vectors.cairo` and `packages/engine/test/vectors.test.ts`.

**On chain.**
- `BurrowBrawl` follows the Provable Games [Embeddable Game Standard](https://github.com/Provable-Games/game-components). The game contract is the ERC721 game token: `MinigameTokenComponent`, `MinigameComponent`, settings and score/game-over data.
- Matches are tied to tokens. A solo `play_turn` resolves your turn and the CPU's reply in one transaction, for about 430M L2 gas.
- The engine is a separate stateless `Engine` class reached by `library_call`, which keeps the game contract under the bytecode limit.
- `Arena` is the P2E metagame. It uses the game-components `LeaderboardComponent` and handles entry fees, prize shares and `GRUB` minting.
- `Wager` is the P2P escrow. It mints both players' tokens, holds stakes, and settles or cancels.

**Client.**
- Every UI talks to a `GameBackend` (`LocalBackend` or `StarknetBackend`).
- When you fire, the turn animates immediately from the local engine while the transaction is in flight. The client then fetches the recorded turns (CPU or opponent), replays them, and checks the local state digest against the chain's.
- `MovePlanner` gives live walking and jumping with exactly the replay semantics. Your input is recorded as the compact move list that the chain replays.

## Requirements

| Tool | Version |
| --- | --- |
| Node | ≥ 22 (developed on 26) · pnpm 10 |
| Scarb / Cairo | 2.22.0 |
| Starknet Foundry (snforge) | 0.63.0 |
| starknet-devnet | **≥ 0.10** (for Sierra 1.10). 0.7.0 cannot declare these classes |

## Run it

```sh
pnpm install
pnpm --filter @burrow-brawl/web dev      # http://localhost:5173 — offline modes work immediately
```

### On-chain modes (devnet)

```sh
(cd contracts && scarb build)
starknet-devnet --seed 0 --port 5050 &
pnpm --filter @burrow-brawl/starknet deploy   # writes deployments/devnet.json and apps/web/public/deployment.json
pnpm --filter @burrow-brawl/web dev
```

On devnet, the wallet dialog offers the two predeployed `--seed 0` test accounts. On other networks it shows injected wallets. For testnet or mainnet, set `NETWORK`, `STARKNET_RPC`, `DEPLOYER_ADDRESS` and `DEPLOYER_PRIVATE_KEY`. You can optionally set `PUBLIC_RPC` and `CLIENT_URL`.

## Quality gates

```sh
pnpm check          # prettier + eslint (strictTypeChecked, 0 warnings) + tsc + vitest
pnpm test:cairo     # snforge: engine units, 4 conformance vectors, contract flows, gas probes
pnpm --filter @burrow-brawl/starknet test:e2e   # against a running devnet ≥ 0.10
pnpm --filter @burrow-brawl/engine vectors      # regenerate vectors (spec-level changes only)
```

## Controls

| Key | Action |
| --- | --- |
| ← → | walk |
| Enter / Backspace | jump / backflip |
| ↑ ↓ | aim |
| Space | hold to charge, release to fire |
| 1–5 | fuse |
| Right-click / Tab | weapon panel |
| Click | target (Air Strike, Teleport) |
| Drag / wheel | pan / zoom |
| Esc | pause |

## Licences

Project code is MIT. Dependencies keep their own licences. The `game_components_metagame` leaderboard, used by the Arena, is **BUSL-1.1**, so review its terms before a commercial deployment.
