//! Physics (ENGINE_SPEC §6). Mirrors `packages/engine/src/world.ts`.

use super::constants::{
    BACKFLIP_VX, BACKFLIP_VY, FALL_DAMAGE_DIV, FALL_SAFE_SPEED, GRAVITY, JUMP_VX, JUMP_VY,
    MAX_CLIMB, MAX_SPEED, MAX_STEP_DOWN, MOLE_HEIGHT, MOLE_HIT_HALF_WIDTH, NO_TEAM,
    OWNER_GRACE_TICKS, PROJECTILE_MAX_AGE, SLIDE_VX, SUB, W, WATER_ROW,
};
use super::math::{abs, cell_of, clamp, column_center, div_floor_pos, div_trunc, isqrt};
use super::terrain::TerrainTrait;
use super::types::{GameState, GameStateTrait, Mole, Projectile, ProjectileKind};
use super::weapons::{Blast, blast_of_projectile, is_impact};

/// Walk results.
pub const WALK_MOVED: u8 = 0;
pub const WALK_BLOCKED: u8 = 1;
pub const WALK_AIRBORNE: u8 = 2;
pub const WALK_DROWNED: u8 = 3;

const BOMBLET_VX: [i64; 5] = [-4000, -2000, 0, 2000, 4000];

#[generate_trait]
pub impl WorldImpl of WorldTrait {
    // ------------------------------------------------------------ damage

    fn credit(ref self: GameState, team: u8, amount: u32) {
        let ct = self.credit_team;
        if ct == NO_TEAM || team == ct {
            return;
        }
        let mut t = self.team(ct);
        t.damage_dealt += amount;
        self.set_team(ct, t);
    }

    fn damage_mole(ref self: GameState, i: u32, amount: u32) {
        let mut m = self.mole(i);
        if !m.alive || amount == 0 {
            return;
        }
        let actual = if amount < m.hp {
            amount
        } else {
            m.hp
        };
        m.hp -= actual;
        if m.hp == 0 {
            m.alive = false;
        }
        self.set_mole(i, m);
        self.credit(m.team, actual);
    }

    fn drown(ref self: GameState, i: u32) {
        let mut m = self.mole(i);
        if !m.alive {
            return;
        }
        let hp = m.hp;
        m.hp = 0;
        m.alive = false;
        m.vx = 0;
        m.vy = 0;
        self.set_mole(i, m);
        self.credit(m.team, hp);
    }

    // ------------------------------------------------------------ moles

    fn land(ref self: GameState, i: u32, ref m: Mole, cx: i64, row: i64) {
        let impact = m.vy;
        m.x = column_center(cx);
        m.y = row * SUB;
        m.vx = 0;
        m.vy = 0;
        m.grounded = true;
        self.set_mole(i, m);
        if impact > FALL_SAFE_SPEED {
            let fall: u32 = div_floor_pos(impact - FALL_SAFE_SPEED, FALL_DAMAGE_DIV)
                .try_into()
                .unwrap();
            if fall > 0 {
                if i == self.watch_mole {
                    self.watched_fall_damage = true;
                }
                self.damage_mole(i, fall);
            }
        }
        if row >= WATER_ROW {
            self.drown(i);
        }
    }

    /// One physics tick for an airborne mole (ENGINE_SPEC §6.1).
    fn mole_tick(ref self: GameState, i: u32) {
        let mut m = self.mole(i);
        m.vy = clamp(m.vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
        m.vx = clamp(m.vx, -MAX_SPEED, MAX_SPEED);
        let mut cx = cell_of(m.x);
        let fr = cell_of(m.y);
        if m.vx != 0 {
            let nx = m.x + m.vx;
            if nx < 0 || nx >= W * SUB {
                self.set_mole(i, m);
                self.drown(i);
                return;
            }
            let ncx = cell_of(nx);
            if ncx != cx && self.body_blocked(ncx, fr) {
                m.vx = -div_trunc(m.vx, 3);
            } else {
                m.x = nx;
                cx = ncx;
            }
        }
        let ny = m.y + m.vy;
        if m.vy >= 0 {
            let last = cell_of(ny);
            let mut r = fr;
            let mut landed = false;
            while r <= last {
                if self.solid(cx, r) {
                    landed = true;
                    break;
                }
                r += 1;
            }
            if landed {
                self.land(i, ref m, cx, r);
                return;
            }
            m.y = ny;
        } else if self.solid(cx, cell_of(ny) - MOLE_HEIGHT) {
            m.vy = 0;
        } else {
            m.y = ny;
        }
        self.set_mole(i, m);
        if cell_of(m.y) >= WATER_ROW {
            self.drown(i);
        }
    }

    fn check_support(ref self: GameState, i: u32) {
        let mut m = self.mole(i);
        if m.grounded && !self.solid(cell_of(m.x), cell_of(m.y)) {
            m.grounded = false;
            m.vx = 0;
            m.vy = 0;
            self.set_mole(i, m);
        }
    }

    /// One walking step (ENGINE_SPEC §6.2).
    fn walk_step(ref self: GameState, i: u32, dir: i64) -> u8 {
        let mut m = self.mole(i);
        m.facing = dir;
        self.set_mole(i, m);
        if !m.grounded || !m.alive {
            return WALK_BLOCKED;
        }
        let cx = cell_of(m.x);
        let gy = cell_of(m.y);
        let nx = cx + dir;
        if nx < 0 || nx >= W {
            return WALK_BLOCKED;
        }
        let mut g = 0;
        let mut found = false;
        let mut c = 0;
        while c <= MAX_CLIMB {
            if self.body_free(nx, gy - c) {
                g = gy - c;
                found = true;
                break;
            }
            c += 1;
        }
        if !found {
            return WALK_BLOCKED;
        }
        let mut stand = -1;
        if self.solid(nx, g) {
            stand = g;
        } else {
            let mut d = 1;
            while d <= MAX_STEP_DOWN {
                if self.solid(nx, g + d) {
                    stand = g + d;
                    break;
                }
                d += 1;
            }
        }
        if stand < 0 {
            m.x = column_center(nx);
            m.y = g * SUB;
            m.vx = dir * SLIDE_VX;
            m.vy = 0;
            m.grounded = false;
            self.set_mole(i, m);
            return WALK_AIRBORNE;
        }
        m.x = column_center(nx);
        m.y = stand * SUB;
        self.set_mole(i, m);
        if stand >= WATER_ROW {
            self.drown(i);
            return WALK_DROWNED;
        }
        WALK_MOVED
    }

    fn jump(ref self: GameState, i: u32, backflip: bool) -> bool {
        let mut m = self.mole(i);
        if !m.grounded || !m.alive {
            return false;
        }
        m.grounded = false;
        if backflip {
            m.vx = -m.facing * BACKFLIP_VX;
            m.vy = -BACKFLIP_VY;
        } else {
            m.vx = m.facing * JUMP_VX;
            m.vy = -JUMP_VY;
        }
        self.set_mole(i, m);
        true
    }

    /// Tick an airborne mole until grounded or dead.
    fn settle_mole(ref self: GameState, i: u32, max_ticks: u32) {
        let mut n: u32 = 0;
        while n < max_ticks {
            let m = self.mole(i);
            if !m.alive || m.grounded {
                break;
            }
            self.mole_tick(i);
            n += 1;
        }
    }

    // ------------------------------------------------------------ projectiles

    fn spawn(
        ref self: GameState, kind: u8, x: i64, y: i64, vx: i64, vy: i64, fuse: u32, owner: i64,
    ) {
        let i = self.projectile_count;
        self.set_projectile(i, Projectile { kind, x, y, vx, vy, fuse, age: 0, owner, alive: true });
        self.projectile_count = i + 1;
        self.live_projectiles += 1;
    }

    /// Explosion (ENGINE_SPEC §6.4).
    fn explode(ref self: GameState, ex: i64, ey: i64, blast: Blast, cluster: bool) {
        let radius = blast.radius;
        self.carve_circle(cell_of(ex), cell_of(ey), radius);
        let reach = (radius + 2) * SUB;
        let mut j: u32 = 0;
        while j < self.mole_count {
            let mut m = self.mole(j);
            if m.alive {
                let dx = m.x - ex;
                let dy = m.y - 2 * SUB - ey;
                let d = isqrt(dx * dx + dy * dy);
                if d < reach {
                    let f = reach - d;
                    let dmg: u32 = div_floor_pos(blast.damage * f, reach).try_into().unwrap();
                    let s = div_floor_pos(blast.force * f, reach);
                    if d == 0 {
                        m.vx = 0;
                        m.vy = -s;
                    } else {
                        m.vx = div_trunc(dx * s, d);
                        m.vy = div_trunc(dy * s, d) - div_floor_pos(s, 4);
                    }
                    m.grounded = false;
                    self.set_mole(j, m);
                    self.damage_mole(j, dmg);
                }
            }
            j += 1;
        }
        if cluster {
            let mut k: u32 = 0;
            while k < 5 {
                let odd: i64 = if k % 2 == 1 {
                    1
                } else {
                    0
                };
                self
                    .spawn(
                        ProjectileKind::BOMBLET,
                        ex,
                        ey - SUB,
                        *BOMBLET_VX.span()[k],
                        -6000 - odd * 1500,
                        0,
                        -1,
                    );
                k += 1;
            }
        }
    }

    fn kill_projectile(ref self: GameState, i: u32, ref p: Projectile) {
        p.alive = false;
        self.set_projectile(i, p);
        self.live_projectiles -= 1;
    }

    fn detonate(ref self: GameState, i: u32, ref p: Projectile, x: i64, y: i64) {
        self.kill_projectile(i, ref p);
        self.explode(x, y, blast_of_projectile(p.kind), p.kind == ProjectileKind::CLUSTER);
    }

    /// One projectile tick (ENGINE_SPEC §6.3).
    fn projectile_tick(ref self: GameState, i: u32) {
        let mut p = self.projectile(i);
        if p.kind == ProjectileKind::BAZOOKA {
            p.vx += self.wind;
        }
        p.vy = clamp(p.vy + GRAVITY, -MAX_SPEED, MAX_SPEED);
        p.vx = clamp(p.vx, -MAX_SPEED, MAX_SPEED);
        let nx = p.x + p.vx;
        let ny = p.y + p.vy;
        if nx < 0 || nx >= W * SUB {
            self.kill_projectile(i, ref p);
            return;
        }
        if cell_of(ny) >= WATER_ROW {
            self.kill_projectile(i, ref p);
            return;
        }
        let impact = is_impact(p.kind);
        if impact {
            let mut j: u32 = 0;
            let mut hit = false;
            while j < self.mole_count {
                let m = self.mole(j);
                let exempt = j.into() == p.owner && p.age < OWNER_GRACE_TICKS;
                if m.alive && !exempt {
                    if abs(nx - m.x) <= MOLE_HIT_HALF_WIDTH && ny >= m.y - 4 * SUB && ny <= m.y {
                        hit = true;
                        break;
                    }
                }
                j += 1;
            }
            if hit {
                self.detonate(i, ref p, nx, ny);
                return;
            }
        }
        if self.solid(cell_of(nx), cell_of(ny)) {
            if impact {
                self.detonate(i, ref p, nx, ny);
                return;
            }
            let mut hx = self.solid(cell_of(nx), cell_of(p.y));
            let mut hy = self.solid(cell_of(p.x), cell_of(ny));
            if !hx && !hy {
                hx = true;
                hy = true;
            }
            if hx {
                p.vx = -div_trunc(p.vx, 2);
            }
            if hy {
                p.vy = -div_trunc(p.vy, 2);
                p.vx -= div_trunc(p.vx, 4);
            }
        } else {
            p.x = nx;
            p.y = ny;
        }
        if p.fuse > 0 {
            p.fuse -= 1;
            if p.fuse == 0 {
                let (x, y) = (p.x, p.y);
                self.detonate(i, ref p, x, y);
                return;
            }
        }
        p.age += 1;
        if p.age > PROJECTILE_MAX_AGE {
            self.kill_projectile(i, ref p);
            return;
        }
        self.set_projectile(i, p);
    }

    // ------------------------------------------------------------ world tick

    /// Projectiles (index order), then moles (index order).
    fn tick(ref self: GameState) {
        let count = self.projectile_count;
        let mut k: u32 = 0;
        while k < count {
            if self.projectile(k).alive {
                self.projectile_tick(k);
            }
            k += 1;
        }
        let mut j: u32 = 0;
        while j < self.mole_count {
            if self.mole(j).alive {
                self.check_support(j);
                if !self.mole(j).grounded {
                    self.mole_tick(j);
                }
            }
            j += 1;
        }
    }

    fn settled(ref self: GameState) -> bool {
        if self.live_projectiles > 0 {
            return false;
        }
        let mut j: u32 = 0;
        let mut ok = true;
        while j < self.mole_count {
            let m = self.mole(j);
            if m.alive && !m.grounded {
                ok = false;
                break;
            }
            j += 1;
        }
        ok
    }

    fn clear_projectiles(ref self: GameState) {
        self.projectiles = Default::default();
        self.projectile_count = 0;
        self.live_projectiles = 0;
    }
}
