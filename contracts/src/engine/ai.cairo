//! Deterministic CPU opponent (ENGINE_SPEC §9). Mirrors `packages/engine/src/ai.ts`.

use super::constants::{
    GRAVITY, MAX_SPEED, MOLE_HIT_HALF_WIDTH, OWNER_GRACE_TICKS, SUB, TICKS_PER_SECOND, W, WATER_ROW,
};
use super::math::{
    abs, aim_direction, cell_of, clamp, div_floor_pos, div_trunc, isqrt, launch_velocity, min,
};
use super::rng::RngTrait;
use super::terrain::TerrainTrait;
use super::turn::shotgun_ray;
use super::types::{GameState, GameStateTrait, Move, TurnAction};
use super::weapons::{
    AIRSTRIKE_MISSILES, AIR_STRIKE, BAZOOKA, BAZOOKA_BLAST, Blast, CLUSTER, GRENADE, GRENADE_BLAST,
    MISSILE_BLAST, SHOTGUN, SHOTGUN_BLAST, SKIP, WHACK, WHACK_DAMAGE, ammo_of,
};

const ANGLES: [i64; 4] = [10, 30, 50, 70];
const POWERS: [i64; 4] = [40, 60, 80, 100];
const TRACE_TICKS: u32 = 500;
const SHOTGUN_ANGLES: [i64; 7] = [-20, -10, 0, 10, 20, 30, 45];
const WHACK_AIM: i64 = 30;
const AIRSTRIKE_COST: i64 = 60;
const SHOTGUN_WEIGHT: i64 = 5;
const LOB_ANGLES: [i64; 3] = [20, 45, 70];
const LOB_POWERS: [i64; 3] = [40, 70, 100];
const LOB_FUSE: i64 = 2;
const CLUSTER_SPREAD: Blast = Blast { radius: 6, damage: 35, force: 0 };
const WHIM_BONUS: i64 = 25;
const WHIMS: [u8; 4] = [BAZOOKA, GRENADE, CLUSTER, SHOTGUN];
const I64_MAX: i64 = 0x7fffffffffffffff;
const I64_MIN: i64 = -0x7fffffffffffffff;

/// Hit boxes of alive moles: `(index, x, top, bottom)`, plus their bounding box.
#[derive(Drop)]
struct HitBoxes {
    boxes: Span<(u32, i64, i64, i64)>,
    min_x: i64,
    max_x: i64,
    min_top: i64,
    max_bottom: i64,
}

fn hit_boxes(ref state: GameState) -> HitBoxes {
    let mut boxes: Array<(u32, i64, i64, i64)> = array![];
    let mut min_x = I64_MAX;
    let mut max_x = I64_MIN;
    let mut min_top = I64_MAX;
    let mut max_bottom = I64_MIN;
    let mut j: u32 = 0;
    for m in state.moles.span() {
        if *m.alive {
            let top = *m.y - 4 * SUB;
            boxes.append((j, *m.x, top, *m.y));
            if *m.x - MOLE_HIT_HALF_WIDTH < min_x {
                min_x = *m.x - MOLE_HIT_HALF_WIDTH;
            }
            if *m.x + MOLE_HIT_HALF_WIDTH > max_x {
                max_x = *m.x + MOLE_HIT_HALF_WIDTH;
            }
            if top < min_top {
                min_top = top;
            }
            if *m.y > max_bottom {
                max_bottom = *m.y;
            }
        }
        j += 1;
    }
    HitBoxes { boxes: boxes.span(), min_x, max_x, min_top, max_bottom }
}

/// Traces a bazooka shot without mutating the world. Returns `(hit, x, y)`.
/// Semantically identical to `World.projectileTick` for impact projectiles;
/// the bounding-box test only skips mole checks that cannot succeed.
pub fn trace_bazooka(
    ref state: GameState, shooter: u32, facing: i64, aim: i64, power: i64,
) -> (bool, i64, i64) {
    let boxes = hit_boxes(ref state);
    trace_with(ref state, @boxes, shooter, facing, aim, power)
}

fn trace_with(
    ref state: GameState, boxes: @HitBoxes, shooter: u32, facing: i64, aim: i64, power: i64,
) -> (bool, i64, i64) {
    let me = state.mole(shooter);
    let (dx, dy) = aim_direction(facing, aim);
    let (v0x, v0y) = launch_velocity(facing, aim, power);
    let mut x = me.x + dx * 3;
    let mut y = me.y - 2 * SUB + dy * 3;
    let mut vx = v0x;
    let mut vy = v0y;
    let wind = state.wind;
    let water = WATER_ROW * SUB;
    let right = W * SUB;
    let mut age: u32 = 0;
    let mut result = (false, x, y);
    let mut finished = false;
    while age < TRACE_TICKS {
        vx = clamp(vx + wind, -MAX_SPEED, MAX_SPEED);
        vy = clamp(vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
        let nx = x + vx;
        let ny = y + vy;
        if nx < 0 || nx >= right || ny >= water {
            result = (false, nx, ny);
            finished = true;
            break;
        }
        let mut hit = false;
        if nx >= *boxes.min_x
            && nx <= *boxes.max_x
            && ny >= *boxes.min_top
            && ny <= *boxes.max_bottom {
            for b in *boxes.boxes {
                let (j, bx, top, bottom) = *b;
                if j == shooter && age < OWNER_GRACE_TICKS {
                    continue;
                }
                if abs(nx - bx) <= MOLE_HIT_HALF_WIDTH && ny >= top && ny <= bottom {
                    hit = true;
                    break;
                }
            }
        }
        if hit || (ny >= 0 && state.solid(cell_of(nx), cell_of(ny))) {
            result = (true, nx, ny);
            finished = true;
            break;
        }
        x = nx;
        y = ny;
        age += 1;
    }
    if !finished {
        result = (false, x, y);
    }
    result
}

/// Returns `(enemy, friendly)` predicted damage of `blast` at `(ex, ey)`.
fn predicted_damage(ref state: GameState, ex: i64, ey: i64, team: u8, blast: Blast) -> (i64, i64) {
    let reach = (blast.radius + 2) * SUB;
    let mut enemy: i64 = 0;
    let mut friendly: i64 = 0;
    let mut j: u32 = 0;
    while j < state.mole_count {
        let m = state.mole(j);
        if m.alive {
            let dx = m.x - ex;
            let dy = m.y - 2 * SUB - ey;
            let d = isqrt(dx * dx + dy * dy);
            if d < reach {
                let raw = div_floor_pos(blast.damage * (reach - d), reach);
                let hp: i64 = m.hp.into();
                let dmg = if raw < hp {
                    raw
                } else {
                    hp
                };
                if m.team == team {
                    friendly += dmg;
                } else {
                    enemy += dmg;
                }
            }
        }
        j += 1;
    }
    (enemy, friendly)
}

/// First point a shotgun ray stops at, if any (same ray as the weapon).
fn trace_shotgun(ref state: GameState, shooter: u32, facing: i64, aim: i64) -> Option<(i64, i64)> {
    let me = state.mole(shooter);
    let (dx, dy) = aim_direction(facing, aim);
    shotgun_ray(ref state, shooter, me.x, me.y - 2 * SUB, dx, dy)
}

/// Predicted value of a whack toward `facing` (same reach test as `turn::whack`).
fn whack_value(ref state: GameState, attacker: u32, facing: i64) -> i64 {
    let me = state.mole(attacker);
    let tx = me.x + facing * 2 * SUB;
    let ty = me.y - 2 * SUB;
    let reach = 5 * SUB / 2;
    let mut value: i64 = 0;
    let mut j: u32 = 0;
    while j < state.mole_count {
        let o = state.mole(j);
        if o.alive && j != attacker {
            let dx = o.x - tx;
            let dy = o.y - 2 * SUB - ty;
            if dx * dx + dy * dy <= reach * reach {
                let dmg = min(o.hp.into(), WHACK_DAMAGE.into());
                if o.team == me.team {
                    value -= 6 * dmg;
                } else {
                    value += 3 * dmg;
                }
            }
        }
        j += 1;
    }
    value
}

/// Predicted value of an air strike on column `tx` (missiles assumed to fall straight).
fn air_strike_value(ref state: GameState, tx: i64, team: u8) -> i64 {
    let mut value: i64 = 0;
    let mut k: i64 = 0;
    while k < AIRSTRIKE_MISSILES {
        let x = tx * SUB + SUB / 2 + (k - 2) * 3 * SUB;
        if x >= 0 && x < W * SUB {
            let col = cell_of(x);
            let mut impact: i64 = -1;
            let mut r: i64 = 0;
            while r < WATER_ROW {
                if state.solid(col, r) {
                    impact = r * SUB;
                    break;
                }
                r += 1;
            }
            let mut j: u32 = 0;
            while j < state.mole_count {
                let m = state.mole(j);
                if m.alive && abs(x - m.x) <= MOLE_HIT_HALF_WIDTH {
                    let top = m.y - 4 * SUB;
                    if impact < 0 || top < impact {
                        impact = top;
                    }
                }
                j += 1;
            }
            if impact >= 0 {
                let (enemy, friendly) = predicted_damage(ref state, x, impact, team, MISSILE_BLAST);
                value += 3 * enemy - 6 * friendly;
            }
        }
        k += 1;
    }
    value
}

/// Where a lobbed (windless, bouncing) projectile is when its fuse runs out.
/// Mirrors `traceLob` / `World.projectileTick`.
fn trace_lob(
    ref state: GameState, shooter: u32, facing: i64, aim: i64, power: i64, ticks: i64,
) -> Option<(i64, i64)> {
    let me = state.mole(shooter);
    let (dx, dy) = aim_direction(facing, aim);
    let (v0x, v0y) = launch_velocity(facing, aim, power);
    let mut x = me.x + dx * 3;
    let mut y = me.y - 2 * SUB + dy * 3;
    let mut vx = v0x;
    let mut vy = v0y;
    let mut k: i64 = 0;
    let mut gone = false;
    while k < ticks {
        vy = clamp(vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
        vx = clamp(vx, -MAX_SPEED, MAX_SPEED);
        let nx = x + vx;
        let ny = y + vy;
        if nx < 0 || nx >= W * SUB || cell_of(ny) >= WATER_ROW {
            gone = true;
            break;
        }
        if state.solid(cell_of(nx), cell_of(ny)) {
            let mut hx = state.solid(cell_of(nx), cell_of(y));
            let mut hy = state.solid(cell_of(x), cell_of(ny));
            if !hx && !hy {
                hx = true;
                hy = true;
            }
            if hx {
                vx = -div_trunc(vx, 2);
            }
            if hy {
                vy = -div_trunc(vy, 2);
                vx -= div_trunc(vx, 4);
            }
        } else {
            x = nx;
            y = ny;
        }
        k += 1;
    }
    if gone {
        Option::None
    } else {
        Option::Some((x, y))
    }
}

fn with_whim(id: u8, whim: u8, value: i64) -> i64 {
    if id == whim && value >= 0 {
        value + WHIM_BONUS
    } else {
        value
    }
}

fn noise_of(difficulty: u8) -> (i64, i64) {
    if difficulty == 0 {
        (10, 12)
    } else if difficulty == 1 {
        (5, 6)
    } else {
        (1, 2)
    }
}

fn skip_action() -> TurnAction {
    let empty: Array<Move> = array![];
    TurnAction {
        moves: empty.span(),
        weapon: SKIP,
        facing: 1,
        aim: 90,
        power: 0,
        fuse: 3,
        target_x: 0,
        target_y: 0,
    }
}

/// Chooses the CPU action and advances the match RNG for aiming noise.
pub fn choose_cpu_action(ref state: GameState) -> TurnAction {
    let active = state.active_mole;
    let me = state.mole(active);
    let mut target: u32 = 0;
    let mut has_target = false;
    let mut best = I64_MAX;
    let mut j: u32 = 0;
    while j < state.mole_count {
        let o = state.mole(j);
        if o.alive && o.team != me.team {
            let d = abs(o.x - me.x);
            if d < best {
                best = d;
                target = j;
                has_target = true;
            }
        }
        j += 1;
    }
    if !has_target {
        return skip_action();
    }
    let t = state.mole(target);
    let facing: i64 = if t.x >= me.x {
        1
    } else {
        -1
    };

    let mut rng = RngTrait::new(state.rng);
    let ammo = state.team(me.team).ammo;
    let fancied = *WHIMS.span()[rng.range_i(4).try_into().unwrap()];
    let whim = if ammo_of(ammo, fancied) > 0 {
        fancied
    } else {
        GRENADE
    };

    let boxes = hit_boxes(ref state);
    let mut best_value = I64_MIN;
    let mut best_dist = I64_MAX;
    let mut best_aim: i64 = *ANGLES.span()[0];
    let mut best_power: i64 = *POWERS.span()[0];
    for aim in ANGLES.span() {
        for power in POWERS.span() {
            let (hit, rx, ry) = trace_with(ref state, @boxes, active, facing, *aim, *power);
            let mut value: i64 = 0;
            if hit {
                let (enemy, friendly) = predicted_damage(ref state, rx, ry, me.team, BAZOOKA_BLAST);
                value = 3 * enemy - 6 * friendly;
            }
            let dx = rx - t.x;
            let dy = ry - (t.y - 2 * SUB);
            let dist = isqrt(dx * dx + dy * dy);
            if value > best_value || (value == best_value && dist < best_dist) {
                best_value = value;
                best_dist = dist;
                best_aim = *aim;
                best_power = *power;
            }
        }
    }

    best_value = with_whim(BAZOOKA, whim, best_value);
    let mut weapon = BAZOOKA;

    // Lobbed grenades and cluster bombs: each keeps its own best throw.
    let has_cluster = ammo_of(ammo, CLUSTER) > 0;
    let mut g_value = I64_MIN;
    let mut g_dist: i64 = 0;
    let mut g_aim: i64 = 0;
    let mut g_power: i64 = 0;
    let mut c_value = I64_MIN;
    let mut c_dist: i64 = 0;
    let mut c_aim: i64 = 0;
    let mut c_power: i64 = 0;
    for aim in LOB_ANGLES.span() {
        for power in LOB_POWERS.span() {
            if let Option::Some((lx, ly)) =
                trace_lob(ref state, active, facing, *aim, *power, LOB_FUSE * TICKS_PER_SECOND) {
                let dx = lx - t.x;
                let dy = ly - (t.y - 2 * SUB);
                let dist = isqrt(dx * dx + dy * dy);
                let (ge, gf) = predicted_damage(ref state, lx, ly, me.team, GRENADE_BLAST);
                let gv = 3 * ge - 6 * gf;
                if gv > g_value || (gv == g_value && dist < g_dist) {
                    g_value = gv;
                    g_dist = dist;
                    g_aim = *aim;
                    g_power = *power;
                }
                let (ce, cf) = predicted_damage(ref state, lx, ly, me.team, CLUSTER_SPREAD);
                let cv = 3 * ce - 6 * cf;
                if cv > c_value || (cv == c_value && dist < c_dist) {
                    c_value = cv;
                    c_dist = dist;
                    c_aim = *aim;
                    c_power = *power;
                }
            }
        }
    }
    if g_value != I64_MIN {
        let v = with_whim(GRENADE, whim, g_value);
        if v > best_value {
            best_value = v;
            best_aim = g_aim;
            best_power = g_power;
            weapon = GRENADE;
        }
    }
    if has_cluster && c_value != I64_MIN {
        let v = with_whim(CLUSTER, whim, c_value);
        if v > best_value {
            best_value = v;
            best_aim = c_aim;
            best_power = c_power;
            weapon = CLUSTER;
        }
    }

    // Shotgun rays (no wind, no arc).
    for aim in SHOTGUN_ANGLES.span() {
        if let Option::Some((hx, hy)) = trace_shotgun(ref state, active, facing, *aim) {
            let (enemy, friendly) = predicted_damage(ref state, hx, hy, me.team, SHOTGUN_BLAST);
            let raw = SHOTGUN_WEIGHT * enemy - 6 * friendly;
            let value = if raw > 0 {
                with_whim(SHOTGUN, whim, raw)
            } else {
                raw
            };
            if value > best_value {
                best_value = value;
                best_aim = *aim;
                weapon = SHOTGUN;
            }
        }
    }

    // Whack an adjacent enemy.
    let whack = whack_value(ref state, active, facing);
    if whack > best_value {
        best_value = whack;
        weapon = WHACK;
    }

    // Air strike on the target's column, when worth the ammo.
    let tx = cell_of(t.x);
    if ammo_of(ammo, AIR_STRIKE) > 0 {
        let strike = air_strike_value(ref state, tx, me.team) - AIRSTRIKE_COST;
        if strike > best_value {
            weapon = AIR_STRIKE;
        }
    }

    let (ea, ep) = noise_of(state.config.difficulty);
    let aim_noise = rng.range_i(2 * ea + 1) - ea;
    let power_noise = rng.range_i(2 * ep + 1) - ep;
    state.rng = rng.state;
    let facing_enc: u8 = if facing == 1 {
        1
    } else {
        0
    };
    let (aim, power, target_x) = if weapon == SHOTGUN {
        (clamp(best_aim + aim_noise, -90, 90), 100, 0)
    } else if weapon == GRENADE || weapon == CLUSTER {
        (clamp(best_aim + aim_noise, -90, 90), clamp(best_power + power_noise, 10, 100), 0)
    } else if weapon == WHACK {
        (WHACK_AIM, 100, 0)
    } else if weapon == AIR_STRIKE {
        (0, 100, clamp(tx + power_noise, 0, W - 1))
    } else {
        (clamp(best_aim + aim_noise, -90, 90), clamp(best_power + power_noise, 10, 100), 0)
    };
    let empty: Array<Move> = array![];
    TurnAction {
        moves: empty.span(),
        weapon,
        facing: facing_enc,
        aim: (aim + 90).try_into().unwrap(),
        power: power.try_into().unwrap(),
        fuse: if weapon == GRENADE || weapon == CLUSTER {
            LOB_FUSE.try_into().unwrap()
        } else {
            3
        },
        target_x: target_x.try_into().unwrap(),
        target_y: 0,
    }
}
