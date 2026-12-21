//! Destructible terrain bitmap (ENGINE_SPEC §3). Mirrors `packages/engine/src/terrain.ts`.
//!
//! Stored as an `Array<u128>` of 256 words (word `2y + (x >= 128)`, bit `x mod 128`).
//! Reads are O(1) span lookups; carving computes per-row clear masks and
//! rebuilds the array once per carve.

use core::dict::Felt252Dict;
use super::constants::{H, MOLE_HEIGHT, W};
use super::math::{div_floor_pos, div_trunc, isqrt, max, min, pow2};
use super::rng::{Rng, RngTrait};
use super::types::GameState;

const ALL_ONES: u128 = 0xffffffffffffffffffffffffffffffff;

/// Mask with bits `a..=b` set (`0 <= a <= b <= 127`).
fn bit_range(a: i64, b: i64) -> u128 {
    let low = pow2(a);
    if b == 127 {
        (ALL_ONES - low) + 1
    } else {
        pow2(b + 1) - low
    }
}

/// `(low_word_mask, high_word_mask)` for columns `x0..=x1` (clipped).
pub fn span_masks(x0: i64, x1: i64) -> (u128, u128) {
    let a = max(0, x0);
    let b = min(W - 1, x1);
    if a > b {
        return (0, 0);
    }
    let lo = if a <= 127 {
        bit_range(a, min(b, 127))
    } else {
        0
    };
    let hi = if b >= 128 {
        bit_range(max(a, 128) - 128, b - 128)
    } else {
        0
    };
    (lo, hi)
}

#[generate_trait]
pub impl TerrainImpl of TerrainTrait {
    /// Out-of-range cells are never solid.
    fn solid(ref self: GameState, x: i64, y: i64) -> bool {
        if x < 0 || x >= W || y < 0 || y >= H {
            return false;
        }
        let (idx, bit) = if x >= 128 {
            (y * 2 + 1, x - 128)
        } else {
            (y * 2, x)
        };
        let i: u32 = idx.try_into().unwrap();
        (*self.terrain.at(i) & pow2(bit)) != 0
    }

    fn body_blocked(ref self: GameState, c: i64, foot_row: i64) -> bool {
        let mut r = foot_row - MOLE_HEIGHT;
        let mut blocked = false;
        while r < foot_row {
            if self.solid(c, r) {
                blocked = true;
                break;
            }
            r += 1;
        }
        blocked
    }

    #[inline]
    fn body_free(ref self: GameState, c: i64, ground_row: i64) -> bool {
        !self.body_blocked(c, ground_row)
    }

    /// Clears `masks[k]` from row `first_row + k` (rows must lie in `[0, H)`).
    fn apply_clear_masks(ref self: GameState, first_row: i64, masks: Span<(u128, u128)>) {
        if masks.len() == 0 {
            return;
        }
        let start: u32 = (first_row * 2).try_into().unwrap();
        let end: u32 = start + 2 * masks.len();
        let old = self.terrain.span();
        let mut next: Array<u128> = array![];
        let mut k: u32 = 0;
        while k < start {
            next.append(*old[k]);
            k += 1;
        }
        let mut m: u32 = 0;
        while m < masks.len() {
            let (lo, hi) = *masks[m];
            next.append(*old[k] & ~lo);
            next.append(*old[k + 1] & ~hi);
            k += 2;
            m += 1;
        }
        while k < old.len() {
            next.append(*old[k]);
            k += 1;
        }
        assert(k == end || end <= old.len(), 'terrain mask range');
        self.terrain = next;
    }

    fn carve_circle(ref self: GameState, cx: i64, cy: i64, r: i64) {
        let y0 = max(0, cy - r);
        let y1 = min(H - 1, cy + r);
        let mut masks: Array<(u128, u128)> = array![];
        let mut y = y0;
        while y <= y1 {
            let dy = y - cy;
            let half = isqrt(r * r - dy * dy);
            masks.append(span_masks(cx - half, cx + half));
            y += 1;
        }
        if y0 <= y1 {
            self.apply_clear_masks(y0, masks.span());
        }
    }

    fn carve_rect(ref self: GameState, x0: i64, x1: i64, y0: i64, y1: i64) {
        let a = max(0, y0);
        let b = min(H - 1, y1);
        if a > b {
            return;
        }
        let row_mask = span_masks(x0, x1);
        let mut masks: Array<(u128, u128)> = array![];
        let mut y = a;
        while y <= b {
            masks.append(row_mask);
            y += 1;
        }
        self.apply_clear_masks(a, masks.span());
    }

    /// Terrain words (index = word key).
    fn terrain_words(ref self: GameState) -> Array<u128> {
        let mut out = array![];
        for w in self.terrain.span() {
            out.append(*w);
        }
        out
    }

    fn load_terrain(ref self: GameState, words: Span<u128>) {
        assert(words.len() == 256, 'terrain must be 256 words');
        let mut next: Array<u128> = array![];
        for w in words {
            next.append(*w);
        }
        self.terrain = next;
    }

    /// Number of solid cells (tests / vectors).
    fn solid_count(ref self: GameState) -> u32 {
        let mut n: u32 = 0;
        for word in self.terrain.span() {
            let mut w = *word;
            while w != 0 {
                if w % 2 == 1 {
                    n += 1;
                }
                w = w / 2;
            }
        }
        n
    }
}

#[inline]
fn dict_get_i64(ref d: Felt252Dict<u64>, key: felt252) -> i64 {
    d.get(key).try_into().unwrap()
}

#[inline]
fn dict_set_i64(ref d: Felt252Dict<u64>, key: felt252, v: i64) {
    d.insert(key, v.try_into().unwrap());
}

/// Procedural island generation (ENGINE_SPEC §3.1). Writes `state.terrain`.
pub fn generate_terrain(ref state: GameState, ref rng: Rng) {
    let mut ctrl: Felt252Dict<u64> = Default::default();
    let mut i: felt252 = 0;
    while i != 9 {
        dict_set_i64(ref ctrl, i, 40 + rng.range_i(50));
        i += 1;
    }

    // Heights, and per-word bits that first become solid at each row.
    let mut heights: Felt252Dict<u64> = Default::default();
    let mut adds: Felt252Dict<u128> = Default::default();
    let mut x: i64 = 0;
    while x < W {
        let seg = div_floor_pos(x, 32);
        let a = dict_get_i64(ref ctrl, seg.into());
        let b = dict_get_i64(ref ctrl, (seg + 1).into());
        let t = x - seg * 32;
        let s = t * t * (96 - 2 * t);
        let mut h = a + div_trunc((b - a) * s, 32768) + rng.range_i(2);
        if x < 20 {
            h += (20 - x) * 4;
        }
        if x >= 236 {
            h += (x - 235) * 4;
        }
        h = min(h, H);
        dict_set_i64(ref heights, x.into(), h);
        if h < H {
            let (key, bit) = if x >= 128 {
                (h * 2 + 1, x - 128)
            } else {
                (h * 2, x)
            };
            let k: felt252 = key.into();
            let cur = adds.get(k);
            adds.insert(k, cur | pow2(bit));
        }
        x += 1;
    }

    // Prefix-OR rows top to bottom: a column stays solid below its surface.
    let mut words: Array<u128> = array![];
    let mut acc_lo: u128 = 0;
    let mut acc_hi: u128 = 0;
    let mut y: i64 = 0;
    while y < H {
        acc_lo = acc_lo | adds.get((y * 2).into());
        acc_hi = acc_hi | adds.get((y * 2 + 1).into());
        words.append(acc_lo);
        words.append(acc_hi);
        y += 1;
    }
    state.terrain = words;

    let caves = 2 + rng.range_i(3);
    let mut k = 0;
    while k < caves {
        let cx = 30 + rng.range_i(196);
        let cy = min(dict_get_i64(ref heights, cx.into()) + 8 + rng.range_i(20), 112);
        let r = 5 + rng.range_i(6);
        state.carve_circle(cx, cy, r);
        k += 1;
    }
}
