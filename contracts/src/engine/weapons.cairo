//! Weapon table (ENGINE_SPEC §7). Mirrors `packages/engine/src/weapons.ts`.

use super::tables::POW2;

pub const BAZOOKA: u8 = 0;
pub const GRENADE: u8 = 1;
pub const CLUSTER: u8 = 2;
pub const SHOTGUN: u8 = 3;
pub const DYNAMITE: u8 = 4;
pub const AIR_STRIKE: u8 = 5;
pub const WHACK: u8 = 6;
pub const BURROW: u8 = 7;
pub const TELEPORT: u8 = 8;
pub const SKIP: u8 = 9;
pub const WEAPON_COUNT: u8 = 10;
pub const INFINITE_AMMO: u8 = 255;

#[derive(Copy, Drop, Debug, PartialEq)]
pub struct Blast {
    pub radius: i64,
    pub damage: i64,
    pub force: i64,
}

pub const BAZOOKA_BLAST: Blast = Blast { radius: 5, damage: 45, force: 9000 };
pub const GRENADE_BLAST: Blast = Blast { radius: 5, damage: 45, force: 9000 };
pub const CLUSTER_BLAST: Blast = Blast { radius: 3, damage: 20, force: 6000 };
pub const BOMBLET_BLAST: Blast = Blast { radius: 3, damage: 20, force: 5000 };
pub const SHOTGUN_BLAST: Blast = Blast { radius: 2, damage: 25, force: 7000 };
pub const DYNAMITE_BLAST: Blast = Blast { radius: 9, damage: 70, force: 14000 };
pub const MISSILE_BLAST: Blast = Blast { radius: 4, damage: 30, force: 7000 };

pub const WHACK_DAMAGE: u32 = 30;
pub const WHACK_FORCE: i64 = 12000;
pub const BURROW_LENGTH: i64 = 14;
pub const BURROW_DAMAGE: u32 = 20;
pub const BURROW_PUSH_VX: i64 = 6000;
pub const BURROW_PUSH_VY: i64 = 4000;
pub const DYNAMITE_FUSE_SECONDS: u32 = 5;
pub const DYNAMITE_VX: i64 = 800;
pub const AIRSTRIKE_MISSILES: i64 = 5;
pub const AIRSTRIKE_VX: i64 = 400;
pub const AIRSTRIKE_VY: i64 = 3000;
pub const SHOTGUN_RANGE: i64 = 200;

/// `[255, 255, 3, 255, 2, 1, 255, 3, 2, 255]` packed one byte per weapon.
pub fn default_ammo() -> u128 {
    let bytes: [u8; 10] = [255, 255, 3, 255, 2, 1, 255, 3, 2, 255];
    let mut packed: u128 = 0;
    let mut i: u32 = 10;
    while i > 0 {
        i -= 1;
        packed = packed * 256 + (*bytes.span()[i]).into();
    }
    packed
}

pub fn ammo_of(packed: u128, weapon: u8) -> u8 {
    let shift: u32 = weapon.into() * 8;
    ((packed / *POW2.span()[shift]) % 256).try_into().unwrap()
}

pub fn with_ammo(packed: u128, weapon: u8, value: u8) -> u128 {
    let shift: u32 = weapon.into() * 8;
    let unit = *POW2.span()[shift];
    let current: u128 = ammo_of(packed, weapon).into();
    packed - current * unit + value.into() * unit
}

pub fn blast_of_projectile(kind: u8) -> Blast {
    if kind == 0 {
        BAZOOKA_BLAST
    } else if kind == 1 {
        GRENADE_BLAST
    } else if kind == 2 {
        CLUSTER_BLAST
    } else if kind == 3 {
        BOMBLET_BLAST
    } else if kind == 4 {
        DYNAMITE_BLAST
    } else {
        MISSILE_BLAST
    }
}

/// Impact projectiles explode on contact; the rest bounce.
pub fn is_impact(kind: u8) -> bool {
    kind == 0 || kind == 3 || kind == 5
}
