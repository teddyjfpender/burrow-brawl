//! Turn resolution (ENGINE_SPEC §7–8). Mirrors `packages/engine/src/turn.ts`.

use super::constants::{
    H, MAX_JUMPS, MAX_MOVES, MAX_WALK_STEPS, MOLE_HIT_HALF_WIDTH, NO_TEAM, SETTLE_MAX_TICKS,
    STATUS_ACTIVE, SUB, TICKS_PER_SECOND, W, WATER_ROW,
};
use super::match_logic::end_turn;
use super::math::{
    abs, aim_direction, cell_of, clamp, column_center, cos_deg, div_floor_pos, launch_velocity,
    sign, sin_deg,
};
use super::terrain::TerrainTrait;
use super::types::{GameState, GameStateTrait, MoveKind, NO_MOLE, ProjectileKind, TurnAction};
use super::weapons::{
    AIRSTRIKE_MISSILES, AIRSTRIKE_VX, AIRSTRIKE_VY, AIR_STRIKE, BAZOOKA, BURROW, BURROW_DAMAGE,
    BURROW_LENGTH, BURROW_PUSH_VX, BURROW_PUSH_VY, CLUSTER, DYNAMITE, DYNAMITE_FUSE_SECONDS,
    DYNAMITE_VX, GRENADE, INFINITE_AMMO, SHOTGUN, SHOTGUN_BLAST, SHOTGUN_RANGE, TELEPORT,
    WEAPON_COUNT, WHACK, WHACK_DAMAGE, WHACK_FORCE, ammo_of, with_ammo,
};
use super::world::WorldTrait;

pub mod Errors {
    pub const NOT_ACTIVE: felt252 = 'match not active';
    pub const TOO_MANY_MOVES: felt252 = 'too many moves';
    pub const BAD_MOVE: felt252 = 'bad move kind';
    pub const BAD_WALK: felt252 = 'bad walk count';
    pub const WALK_BUDGET: felt252 = 'walk budget exceeded';
    pub const JUMP_BUDGET: felt252 = 'jump budget exceeded';
    pub const BAD_WEAPON: felt252 = 'bad weapon';
    pub const NO_AMMO: felt252 = 'out of ammo';
    pub const BAD_FACING: felt252 = 'bad facing';
    pub const BAD_AIM: felt252 = 'bad aim';
    pub const BAD_POWER: felt252 = 'bad power';
    pub const BAD_FUSE: felt252 = 'bad fuse';
    pub const BAD_TARGET: felt252 = 'bad target';
}

/// Returns `Ok(())` when `action` is legal, else the reason.
pub fn validate_action(ref state: GameState, action: @TurnAction) -> Result<(), felt252> {
    if state.status != STATUS_ACTIVE {
        return Err(Errors::NOT_ACTIVE);
    }
    let moves = *action.moves;
    if moves.len() > MAX_MOVES {
        return Err(Errors::TOO_MANY_MOVES);
    }
    let mut walk: u32 = 0;
    let mut jumps: u32 = 0;
    let mut err: felt252 = 0;
    for m in moves {
        let kind = *m.kind;
        if kind > MoveKind::FACE_RIGHT {
            err = Errors::BAD_MOVE;
            break;
        }
        if kind == MoveKind::WALK_LEFT || kind == MoveKind::WALK_RIGHT {
            let c: u32 = (*m.count).into();
            if c < 1 || c > MAX_WALK_STEPS {
                err = Errors::BAD_WALK;
                break;
            }
            walk += c;
        } else if kind == MoveKind::JUMP || kind == MoveKind::BACKFLIP {
            jumps += 1;
        }
    }
    if err != 0 {
        return Err(err);
    }
    if walk > MAX_WALK_STEPS {
        return Err(Errors::WALK_BUDGET);
    }
    if jumps > MAX_JUMPS {
        return Err(Errors::JUMP_BUDGET);
    }
    let weapon = *action.weapon;
    if weapon >= WEAPON_COUNT {
        return Err(Errors::BAD_WEAPON);
    }
    if ammo_of(state.team(state.current_team).ammo, weapon) == 0 {
        return Err(Errors::NO_AMMO);
    }
    if *action.facing > 1 {
        return Err(Errors::BAD_FACING);
    }
    if *action.aim > 180 {
        return Err(Errors::BAD_AIM);
    }
    if *action.power > 100 {
        return Err(Errors::BAD_POWER);
    }
    if *action.fuse < 1 || *action.fuse > 5 {
        return Err(Errors::BAD_FUSE);
    }
    let ty: i64 = (*action.target_y).into();
    if ty >= H {
        return Err(Errors::BAD_TARGET);
    }
    Ok(())
}

#[inline]
fn facing_of(action: @TurnAction) -> i64 {
    if *action.facing == 1 {
        1
    } else {
        -1
    }
}

#[inline]
fn aim_of(action: @TurnAction) -> i64 {
    let a: i64 = (*action.aim).into();
    a - 90
}

/// Applies one movement unit to the active mole. Returns `false` when the
/// turn must end (mole died or took fall damage).
pub fn apply_move_unit(ref state: GameState, kind: u8) -> bool {
    let i = state.active_mole;
    if !state.mole(i).alive {
        return false;
    }
    state.credit_team = NO_TEAM;
    state.watch_mole = i;
    if kind == MoveKind::WALK_LEFT {
        state.walk_step(i, -1);
    } else if kind == MoveKind::WALK_RIGHT {
        state.walk_step(i, 1);
    } else if kind == MoveKind::JUMP {
        state.jump(i, false);
    } else if kind == MoveKind::BACKFLIP {
        state.jump(i, true);
    } else if kind == MoveKind::FACE_LEFT {
        let mut m = state.mole(i);
        m.facing = -1;
        state.set_mole(i, m);
    } else {
        let mut m = state.mole(i);
        m.facing = 1;
        state.set_mole(i, m);
    }
    state.settle_mole(i, SETTLE_MAX_TICKS);
    state.mole(i).alive && !state.watched_fall_damage
}

/// Runs the movement phase; returns `false` when the weapon phase is skipped.
pub fn run_moves(ref state: GameState, action: @TurnAction) -> bool {
    let mut ok = true;
    for m in *action.moves {
        let kind = *m.kind;
        let n: u32 = if kind == MoveKind::WALK_LEFT || kind == MoveKind::WALK_RIGHT {
            (*m.count).into()
        } else {
            1
        };
        let mut k: u32 = 0;
        while k < n {
            if !apply_move_unit(ref state, kind) {
                ok = false;
                break;
            }
            k += 1;
        }
        if !ok {
            break;
        }
    }
    ok
}

/// First point a shotgun ray from `(sx, sy)` stops at, if any. Shared with the CPU.
pub fn shotgun_ray(
    ref state: GameState, shooter: u32, sx: i64, sy: i64, dx: i64, dy: i64,
) -> Option<(i64, i64)> {
    let mut k: i64 = 1;
    let mut result: Option<(i64, i64)> = Option::None;
    while k <= SHOTGUN_RANGE {
        let px = sx + dx * k;
        let py = sy + dy * k;
        if px < 0 || px >= W * SUB || py < 0 || cell_of(py) >= WATER_ROW {
            break;
        }
        let mut hit = false;
        let mut j: u32 = 0;
        while j < state.mole_count {
            let m = state.mole(j);
            if m.alive && j != shooter {
                if abs(px - m.x) <= MOLE_HIT_HALF_WIDTH && py >= m.y - 4 * SUB && py <= m.y {
                    hit = true;
                    break;
                }
            }
            j += 1;
        }
        if hit || state.solid(cell_of(px), cell_of(py)) {
            result = Option::Some((px, py));
            break;
        }
        k += 1;
    }
    result
}

fn shotgun(ref state: GameState, shooter: u32, sx: i64, sy: i64, dx: i64, dy: i64) {
    if let Option::Some((px, py)) = shotgun_ray(ref state, shooter, sx, sy, dx, dy) {
        state.explode(px, py, SHOTGUN_BLAST, false);
    }
}

fn whack(ref state: GameState, attacker: u32, f: i64, aim: i64) {
    let me = state.mole(attacker);
    let tx = me.x + f * 2 * SUB;
    let ty = me.y - 2 * SUB;
    let reach = 5 * SUB / 2;
    let reach2 = reach * reach;
    let a = abs(aim);
    let vx = f * div_floor_pos(cos_deg(a) * WHACK_FORCE, SUB);
    let vy = -sign(aim) * div_floor_pos(sin_deg(a) * WHACK_FORCE, SUB);
    let mut j: u32 = 0;
    while j < state.mole_count {
        let mut o = state.mole(j);
        if o.alive && j != attacker {
            let dx = o.x - tx;
            let dy = o.y - 2 * SUB - ty;
            if dx * dx + dy * dy <= reach2 {
                o.vx = vx;
                o.vy = vy;
                o.grounded = false;
                state.set_mole(j, o);
                state.damage_mole(j, WHACK_DAMAGE);
            }
        }
        j += 1;
    }
}

fn burrow(ref state: GameState, digger: u32, f: i64) {
    let mut me = state.mole(digger);
    let cx = cell_of(me.x);
    let gy = cell_of(me.y);
    let (x0, x1) = if f == 1 {
        (cx + 1, cx + BURROW_LENGTH)
    } else {
        (cx - BURROW_LENGTH, cx - 1)
    };
    state.carve_rect(x0, x1, gy - 5, gy - 1);
    let mut j: u32 = 0;
    while j < state.mole_count {
        let mut o = state.mole(j);
        if o.alive && j != digger {
            let oc = cell_of(o.x);
            let orow = cell_of(o.y - 2 * SUB);
            if oc >= x0 && oc <= x1 && orow >= gy - 5 && orow <= gy - 1 {
                o.vx = f * BURROW_PUSH_VX;
                o.vy = -BURROW_PUSH_VY;
                o.grounded = false;
                state.set_mole(j, o);
                state.damage_mole(j, BURROW_DAMAGE);
            }
        }
        j += 1;
    }
    me = state.mole(digger);
    me.x = column_center(clamp(cx + f * BURROW_LENGTH, 0, W - 1));
    me.vx = 0;
    me.vy = 0;
    me.grounded = false;
    state.set_mole(digger, me);
}

fn teleport(ref state: GameState, i: u32, tx: i64, ty: i64) {
    let ok = tx >= 0 && tx < W && ty >= 0 && ty < WATER_ROW && state.body_free(tx, ty);
    if ok {
        let mut m = state.mole(i);
        m.x = column_center(tx);
        m.y = ty * SUB;
        m.vx = 0;
        m.vy = 0;
        m.grounded = false;
        state.set_mole(i, m);
    }
}

/// Executes the weapon for the active mole (ENGINE_SPEC §7).
pub fn fire_weapon(ref state: GameState, action: @TurnAction) {
    let i = state.active_mole;
    let f = facing_of(action);
    let aim = aim_of(action);
    let weapon = *action.weapon;
    let mut me = state.mole(i);
    me.facing = f;
    state.set_mole(i, me);
    state.credit_team = state.current_team;
    state.watch_mole = NO_MOLE;

    let mut team = state.team(state.current_team);
    let ammo = ammo_of(team.ammo, weapon);
    if ammo != INFINITE_AMMO {
        team.ammo = with_ammo(team.ammo, weapon, ammo - 1);
        state.set_team(state.current_team, team);
    }

    let (dx, dy) = aim_direction(f, aim);
    let cx = me.x;
    let cy = me.y - 2 * SUB;
    let owner: i64 = i.into();
    let power: i64 = (*action.power).into();
    let fuse_s: u32 = (*action.fuse).into();
    let fuse_ticks: u32 = fuse_s * TICKS_PER_SECOND.try_into().unwrap();
    if weapon == BAZOOKA || weapon == GRENADE || weapon == CLUSTER {
        let (vx, vy) = launch_velocity(f, aim, power);
        let (kind, fuse) = if weapon == BAZOOKA {
            (ProjectileKind::BAZOOKA, 0)
        } else if weapon == GRENADE {
            (ProjectileKind::GRENADE, fuse_ticks)
        } else {
            (ProjectileKind::CLUSTER, fuse_ticks)
        };
        state.spawn(kind, cx + dx * 3, cy + dy * 3, vx, vy, fuse, owner);
    } else if weapon == SHOTGUN {
        shotgun(ref state, i, cx, cy, dx, dy);
    } else if weapon == DYNAMITE {
        let fuse: u32 = DYNAMITE_FUSE_SECONDS * TICKS_PER_SECOND.try_into().unwrap();
        state.spawn(ProjectileKind::DYNAMITE, me.x, me.y - SUB, f * DYNAMITE_VX, 0, fuse, owner);
    } else if weapon == AIR_STRIKE {
        let tx: i64 = (*action.target_x).into();
        let mut k: i64 = 0;
        while k < AIRSTRIKE_MISSILES {
            state
                .spawn(
                    ProjectileKind::MISSILE,
                    column_center(tx) + (k - 2) * 3 * SUB,
                    -2 * SUB,
                    f * AIRSTRIKE_VX,
                    AIRSTRIKE_VY,
                    0,
                    -1,
                );
            k += 1;
        }
    } else if weapon == WHACK {
        whack(ref state, i, f, aim);
    } else if weapon == BURROW {
        burrow(ref state, i, f);
    } else if weapon == TELEPORT {
        teleport(ref state, i, (*action.target_x).into(), (*action.target_y).into());
    }
}

/// Ticks the world until rest (≤ SETTLE_MAX_TICKS). Returns ticks used.
pub fn settle(ref state: GameState) -> u32 {
    let mut ticks: u32 = 0;
    loop {
        state.tick();
        ticks += 1;
        if state.settled() || ticks >= SETTLE_MAX_TICKS {
            break;
        }
    }
    state.clear_projectiles();
    ticks
}

/// Resolves a full turn for the active mole (ENGINE_SPEC §8). Panics on an illegal action.
pub fn resolve_turn(ref state: GameState, action: @TurnAction) {
    match validate_action(ref state, action) {
        Ok(()) => {},
        Err(e) => core::panic_with_felt252(e),
    }
    state.watched_fall_damage = false;
    if run_moves(ref state, action) {
        fire_weapon(ref state, action);
        settle(ref state);
    }
    end_turn(ref state);
}
