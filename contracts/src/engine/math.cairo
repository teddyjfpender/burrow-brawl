//! Integer helpers (ENGINE_SPEC §1). Mirrors `packages/engine/src/math.ts`.

use core::num::traits::Sqrt;
use super::constants::SUB;
use super::tables::{POW2, SIN_TABLE};

#[inline]
pub fn abs(v: i64) -> i64 {
    if v < 0 {
        -v
    } else {
        v
    }
}

#[inline]
pub fn sign(v: i64) -> i64 {
    if v < 0 {
        -1
    } else if v > 0 {
        1
    } else {
        0
    }
}

#[inline]
fn to_u64(v: i64) -> u64 {
    v.try_into().unwrap()
}

#[inline]
fn to_i64(v: u64) -> i64 {
    v.try_into().unwrap()
}

/// `sign(a) · floor(|a| / b)` for `b > 0`.
pub fn div_trunc(a: i64, b: i64) -> i64 {
    let q = to_i64(to_u64(abs(a)) / to_u64(b));
    if a < 0 {
        -q
    } else {
        q
    }
}

/// `floor(a / b)` for `a >= 0`, `b > 0`.
#[inline]
pub fn div_floor_pos(a: i64, b: i64) -> i64 {
    to_i64(to_u64(a) / to_u64(b))
}

/// `floor(v / SUB)`, flooring toward negative infinity.
pub fn cell_of(v: i64) -> i64 {
    if v >= 0 {
        to_i64(to_u64(v) / 16384)
    } else {
        -to_i64((to_u64(-v) + 16383) / 16384)
    }
}

/// `floor(sqrt(n))` for `n >= 0`.
pub fn isqrt(n: i64) -> i64 {
    if n <= 0 {
        return 0;
    }
    let r: u32 = to_u64(n).sqrt();
    r.into()
}

#[inline]
pub fn clamp(v: i64, lo: i64, hi: i64) -> i64 {
    if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
    }
}

#[inline]
pub fn min(a: i64, b: i64) -> i64 {
    if a < b {
        a
    } else {
        b
    }
}

#[inline]
pub fn max(a: i64, b: i64) -> i64 {
    if a > b {
        a
    } else {
        b
    }
}

/// `SIN[d]` for `d ∈ [0, 90]`.
pub fn sin_deg(d: i64) -> i64 {
    let idx: u32 = d.try_into().unwrap();
    *SIN_TABLE.span()[idx]
}

/// `COS[d] = SIN[90 - d]`.
pub fn cos_deg(d: i64) -> i64 {
    sin_deg(90 - d)
}

/// `2^i` for `i ∈ [0, 127]`.
pub fn pow2(i: i64) -> u128 {
    let idx: u32 = i.try_into().unwrap();
    *POW2.span()[idx]
}

/// Unit aim direction scaled to one cell. `aim ∈ [-90, 90]`, positive is up.
pub fn aim_direction(facing: i64, aim: i64) -> (i64, i64) {
    let a = abs(aim);
    (facing * cos_deg(a), -sign(aim) * sin_deg(a))
}

/// Launch velocity for `power ∈ [0, 100]` (ENGINE_SPEC §7).
pub fn launch_velocity(facing: i64, aim: i64, power: i64) -> (i64, i64) {
    let a = abs(aim);
    (
        facing * div_floor_pos(cos_deg(a) * power, 100),
        -sign(aim) * div_floor_pos(sin_deg(a) * power, 100),
    )
}

/// Sub-unit centre of cell column `c`.
#[inline]
pub fn column_center(c: i64) -> i64 {
    c * SUB + SUB / 2
}
