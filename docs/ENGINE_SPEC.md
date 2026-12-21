# Burrow Brawl — Deterministic Engine Specification (v1)

This document is normative. Two implementations exist:

* `contracts/src/engine/*` — Cairo, executed on Starknet (authoritative).
* `packages/engine/src/*` — TypeScript, executed in the client for instant
  prediction/animation and for verification of on-chain results.

Both MUST produce bit-identical state for identical inputs. Conformance is
checked by shared golden vectors (`packages/engine/test/vectors.test.ts` and
`contracts/tests/test_vectors.cairo`).

## 1. Arithmetic

* All quantities are integers. No floating point anywhere.
* `divTrunc(a, b)` (`b > 0`) = `sign(a) * floor(|a| / b)`.
* `cellOf(v)` = `floor(v / SUB)` (floor, also for negative `v`).
* `isqrt(n)` = `floor(sqrt(n))` for `n >= 0`.
* Signed intermediates never exceed `2^53` in magnitude (safe in JS numbers
  and in Cairo `i64`).
* `SIN[d]` for `d ∈ [0, 90]` is the table in `math` (`round(sin(d°)·16384)`);
  `COS[d] = SIN[90 - d]`.

## 2. Constants

| Name | Value | Meaning |
|---|---|---|
| `W`, `H` | 256, 128 | Terrain size in cells |
| `SUB` | 16384 | Sub-units per cell (positions and velocities use sub-units) |
| `WATER_ROW` | 118 | Feet/projectile in a row `>= WATER_ROW` is in the water |
| `TICKS_PER_SECOND` | 100 | Simulation tick rate (fuses are in seconds) |
| `GRAVITY` | 60 | Sub-units / tick² |
| `MAX_SPEED` | 16384 | Per-axis velocity clamp |
| `WIND_MAX` | 20 | Wind ∈ `[-20, 20]`, added to `vx` of wind-affected projectiles each tick |
| `MOLE_HEIGHT` | 4 | Body occupies rows `gy-4 .. gy-1` above the ground row `gy` |
| `MOLE_HIT_HALF_WIDTH` | 24576 | Projectile vs mole hit box half-width (1.5 cells) |
| `MOLE_MAX_HP` | 100 | |
| `MAX_CLIMB` / `MAX_STEP_DOWN` | 3 / 3 | Walking |
| `JUMP_VX`, `JUMP_VY` | 1150, 3434 | |
| `BACKFLIP_VX`, `BACKFLIP_VY` | 500, 4800 | |
| `SLIDE_VX` | 1024 | Horizontal speed when walking off a ledge |
| `FALL_SAFE_SPEED` | 4434 | Landing `vy` above this deals `(vy - 4434) / 200` damage |
| `MAX_WALK_STEPS`, `MAX_JUMPS`, `MAX_MOVES` | 60, 4, 15 | Per-turn movement budget |
| `SETTLE_MAX_TICKS` | 3000 | Safety cap on one physics phase |
| `PROJECTILE_MAX_AGE` | 1500 | |
| `OWNER_GRACE_TICKS` | 10 | An impact projectile ignores its shooter while `age < 10` |
| `MAX_TURNS` | 80 | Sudden-death end |

## 3. Terrain

Bitmap `solid(x, y)` over `W × H`. Out-of-range coordinates are **not** solid.
On chain it is stored as 256 `u128` words: word `2·y + (x >= 128)`, bit `x mod 128`.

`carveCircle(cx, cy, r)`: for `dy ∈ [-r, r]`, row `cy+dy`, `half = isqrt(r² − dy²)`,
clear columns `[cx-half, cx+half]` (clipped).

`carveRect(x0, x1, y0, y1)`: clear inclusive ranges (clipped).

### 3.1 Generation (`generateTerrain(rng)`)

1. `ctrl[i] = 40 + rng.range(50)` for `i = 0..8`.
2. For `x = 0..255`: `a = ctrl[x>>5]`, `b = ctrl[(x>>5)+1]`, `t = x & 31`,
   `s = t·t·(96 − 2t)`, `h = a + divTrunc((b − a)·s, 32768) + rng.range(2)`;
   if `x < 20` then `h += (20 − x)·4`; if `x >= 236` then `h += (x − 235)·4`;
   `h = min(h, H)`. Cells `(x, y)` with `y >= h` are solid.
3. `n = 2 + rng.range(3)` caves: `cx = 30 + rng.range(196)`,
   `cy = min(height[cx] + 8 + rng.range(20), 112)`, `r = 5 + rng.range(6)`,
   `carveCircle(cx, cy, r)`.

## 4. RNG

64-bit LCG: `s ← (s·6364136223846793005 + 1442695040888963407) mod 2^64`,
output `next() = s >> 32` (u32). `range(n) = next() mod n`.

A match stores the live `s`. Consumers in order: terrain generation, mole
placement, initial wind; then per turn: CPU noise (solo CPU turns only, before
resolution) and the wind roll at the end of each turn.

## 5. Match setup

`createMatch(seed, config)`:
1. `rng = Rng(seed)`; terrain generated (§3.1).
2. Moles `k = 0 .. 2n−1` (`team = k div n`). Up to 64 attempts:
   `col = 8 + rng.range(240)`; ground row `g` = first `r ∈ [4, WATER_ROW)` with
   `solid(col, r)`; accepted if found, `bodyFree(col, g)` and
   `|col − colOf(placed)| >= 6` for every placed mole. Fallback: first
   column `8..247` with valid ground ignoring spacing.
   Position `x = col·SUB + SUB/2`, `y = g·SUB`, grounded, `hp = 100`,
   `facing = col < 128 ? +1 : −1`.
3. `wind = rng.range(41) − 20`; turn 0, team 0; `beginTurn(0)`.

`beginTurn(t)`: scan local mole indices from `teams[t].next` cyclically for the
first alive mole; it becomes active; `teams[t].next = (local + 1) mod n`.

## 6. Bodies

### 6.1 Mole tick (airborne only)

```
vy += GRAVITY; clamp vx, vy to ±MAX_SPEED
cx = cellOf(x); fr = cellOf(y)
if vx != 0:
  nx = x + vx
  if nx < 0 or nx >= W·SUB: drown; return
  ncx = cellOf(nx)
  if ncx != cx and bodyBlocked(ncx, fr): vx = −divTrunc(vx, 3)
  else: x = nx; cx = ncx
ny = y + vy
if vy >= 0:
  for r in fr ..= cellOf(ny): if solid(cx, r): land(r); return
  y = ny
else:
  if solid(cx, cellOf(ny) − MOLE_HEIGHT): vy = 0   (head bonk)
  else: y = ny
if cellOf(y) >= WATER_ROW: drown
```

`bodyBlocked(c, fr)` = any `solid(c, r)` for `r ∈ [fr−4, fr−1]`.
`bodyFree(c, g)` = `!bodyBlocked(c, g)`.
`land(r)`: `impact = vy`; `x = cx·SUB + SUB/2`, `y = r·SUB`, `vx = vy = 0`,
grounded; if `impact > FALL_SAFE_SPEED`, damage `(impact − 4434) / 200`;
then, if `r >= WATER_ROW`, drown.

A grounded mole becomes airborne (velocity 0) when `!solid(cellOf(x), cellOf(y))`.

### 6.2 Walking (grounded only)

Target column `nx = cx + dir` must be in range. Find the smallest
`c ∈ [0, MAX_CLIMB]` such that `bodyFree(nx, gy − c)`; if none, blocked.
With `g = gy − c`: if `solid(nx, g)` stand at `g`; else the first
`d ∈ [1, MAX_STEP_DOWN]` with `solid(nx, g + d)` stands at `g + d`; else
becomes airborne at `(nx·SUB + SUB/2, g·SUB)` with `vx = dir·SLIDE_VX, vy = 0`.
A standing result with `g' >= WATER_ROW` drowns.

### 6.3 Projectile tick

```
if windAffected: vx += wind
vy += GRAVITY; clamp
nx = x + vx; ny = y + vy
if nx < 0 or nx >= W·SUB: remove (no explosion)
if cellOf(ny) >= WATER_ROW: remove (splash)
if impact type: for each alive mole j (index order), skipping the owner while age < 10:
    if |nx − x_j| <= 24576 and y_j − 4·SUB <= ny <= y_j: explode(nx, ny); return
if solid(cellOf(nx), cellOf(ny)):
    impact: explode(nx, ny); return
    bouncer: hx = solid(cellOf(nx), cellOf(y)); hy = solid(cellOf(x), cellOf(ny))
             if !hx and !hy: hx = hy = true
             if hx: vx = −divTrunc(vx, 2)
             if hy: vy = −divTrunc(vy, 2); vx = vx − divTrunc(vx, 4)
else: x = nx; y = ny
if fuse > 0: fuse −= 1; if fuse == 0: explode(x, y); return
age += 1; if age > PROJECTILE_MAX_AGE: remove
```

### 6.4 Explosion `(ex, ey, R, dmg, force)`

1. `carveCircle(cellOf(ex), cellOf(ey), R)`.
2. For each alive mole (index order): `dx = x − ex`, `dy = (y − 2·SUB) − ey`,
   `d = isqrt(dx² + dy²)`, `reach = (R + 2)·SUB`. If `d < reach`:
   `f = reach − d`; damage `dmg·f / reach`; `s = force·f / reach`;
   if `d = 0`: `v = (0, −s)` else `v = (divTrunc(dx·s, d), divTrunc(dy·s, d) − s/4)`;
   mole becomes airborne with velocity `v`.
3. Bomblet spawn (cluster only): 5 bomblets at `(ex, ey − SUB)` with
   `vx = [−4000, −2000, 0, 2000, 4000][i]`, `vy = −6000 − (i mod 2)·1500`.

Damage reduces hp (saturating). hp 0 ⇒ dead immediately. Damage to an enemy of
the acting team during the weapon phase (including drowning, credited with the
remaining hp, and fall damage) is credited to the acting team.

## 7. Weapons

| id | name | kind | R | dmg | force | notes |
|---|---|---|---|---|---|---|
| 0 | Bazooka | impact, wind | 5 | 45 | 9000 | |
| 1 | Grenade | bouncer | 5 | 45 | 9000 | fuse `1..5` s |
| 2 | Cluster | bouncer | 3 | 20 | 6000 | fuse; spawns 5 bomblets (R3 dmg20 f5000, impact) |
| 3 | Shotgun | hitscan | 2 | 25 | 7000 | ray steps 1 cell, ≤ 200 steps |
| 4 | Dynamite | bouncer | 9 | 70 | 14000 | dropped, fuse 5 s, `v = (facing·800, 0)` |
| 5 | Air Strike | impact ×5 | 4 | 30 | 7000 | from `y = −2·SUB`, `x = tx·SUB + SUB/2 + (i−2)·3·SUB`, `v = (facing·400, 3000)` |
| 6 | Whack | melee | – | 30 | 12000 | hits moles within 2.5 cells of `(x + f·2·SUB, y − 2·SUB)`; launch along aim |
| 7 | Burrow | dig | – | 20 | – | carves rows `gy−5..gy−1`, 14 columns ahead; pushes `(f·6000, −4000)` |
| 8 | Teleport | utility | – | – | – | target `(tx, ty)`; requires `ty < WATER_ROW` and `bodyFree(tx, ty)` |
| 9 | Skip | – | – | – | – | |

Launch: aim `a ∈ [−90, 90]` (positive = up), facing `f = ±1`, power `p ∈ [0, 100]`,
`dirX = f·COS[|a|]`, `dirY = −sign(a)·SIN[|a|]`,
`v = (f·(COS[|a|]·p / 100), −sign(a)·(SIN[|a|]·p / 100))`,
spawn at `(x + dirX·3, y − 2·SUB + dirY·3)`.

Default ammo (`255` = infinite): `[255, 255, 3, 255, 2, 1, 255, 3, 2, 255]`.

## 8. Turn resolution

`resolveTurn(state, action)` for the active mole:

1. **Movement**: apply `action.moves` in order (`WalkLeft`, `WalkRight`: `count`
   steps; `Jump`, `Backflip`; `FaceLeft`, `FaceRight`). After each walk step or jump,
   an airborne mole is ticked until grounded or dead. If the mole dies or takes fall
   damage the weapon phase is skipped.
2. **Weapon**: `facing ← action.facing`; ammo decremented; weapon executed; then the
   world is ticked until no projectiles remain and every alive mole is grounded
   (≤ `SETTLE_MAX_TICKS`). Per tick: projectiles in index order (new spawns are
   appended and first stepped next tick), then moles in index order.
3. **End**: winner check (a team with no alive moles loses; both ⇒ draw); `turn += 1`;
   if `turn >= MAX_TURNS` the team with more total hp wins (tie ⇒ draw); otherwise the
   other team becomes current, `wind = rng.range(41) − 20`, `beginTurn`.

## 9. CPU opponent (solo / P2E)

Target = alive enemy with the smallest `|x − x_active|` (ties: lower index); facing
toward it. `dmg(blast, ex, ey)` is the explosion falloff formula of §6.4 summed over
alive moles (capped at each mole's hp), split into `enemy` / `friendly`. Candidates
are evaluated in this order; a later candidate replaces the best only when its value
is **strictly** greater:

1. **Bazooka**: for each `a ∈ [10, 30, 50, 70]` × `p ∈ [40, 60, 80, 100]` a bazooka
   shot is traced (≤ 500 ticks, no state change). Value = `3·enemy − 6·friendly` if
   it hits (else 0); ties broken by smaller distance from impact to target, then
   enumeration order.
2. **Shotgun**: for each `a ∈ [−20, −10, 0, 10, 20, 30, 45]` the shotgun ray of §7 is
   cast from the shooter; if it stops on a mole or terrain, value =
   `5·enemy − 6·friendly` of the shotgun blast at the stop point.
3. **Shovel Whack**: the whack reach test of §7 toward the facing; value =
   `Σ ±min(hp, 30)` weighted `3` for enemies and `−6` for friends.
4. **Air Strike** (only with ammo > 0): column `tx = cell(target.x)`; each of the 5
   missile columns `x_k` is assumed to fall straight down to the first solid cell of
   its column or the top of an alive mole within `MOLE_HIT_HALF_WIDTH`, whichever is
   higher; value = `Σ (3·enemy − 6·friendly)` of the missile blast, minus `60`.

Noise: two draws `na = rng.range(2·ea+1) − ea`, `np = rng.range(2·ep+1) − ep` are
always taken (in that order) with `(ea, ep)` by difficulty: easy (10, 12), normal
(5, 6), hard (1, 2). Bazooka: `aim = clamp(a + na, −90, 90)`, `power = clamp(p + np,
10, 100)`. Shotgun: `aim = clamp(a + na, −90, 90)`, power 100. Whack: aim 30, power
100. Air Strike: `targetX = clamp(tx + np, 0, W − 1)`, aim 0, power 100. Fuse is 3,
moves are empty.

## 10. Score (EGS `score`)

`score(team) = damageDealt·10 + (winner == team ? 1000 + 100·aliveMoles(team) : 0)`,
multiplied by `difficulty + 1` in solo mode (difficulty `0..2`).
