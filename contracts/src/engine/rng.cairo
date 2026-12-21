//! 64-bit LCG (ENGINE_SPEC §4). Mirrors `packages/engine/src/rng.ts`.

const A: u128 = 6364136223846793005;
const C: u128 = 1442695040888963407;
const TWO_64: u128 = 0x10000000000000000;
const TWO_32: u64 = 0x100000000;

#[derive(Copy, Drop, Serde, Debug, PartialEq)]
pub struct Rng {
    pub state: u64,
}

#[generate_trait]
pub impl RngImpl of RngTrait {
    fn new(seed: u64) -> Rng {
        Rng { state: seed }
    }

    /// Next u32.
    fn next(ref self: Rng) -> u64 {
        let s: u128 = self.state.into() * A + C;
        let s64: u64 = (s % TWO_64).try_into().unwrap();
        self.state = s64;
        s64 / TWO_32
    }

    /// Integer in `[0, n)` for `n > 0`.
    fn range(ref self: Rng, n: u64) -> u64 {
        self.next() % n
    }

    /// Signed helper: `range(n)` as i64.
    fn range_i(ref self: Rng, n: i64) -> i64 {
        let r = self.range(n.try_into().unwrap());
        r.try_into().unwrap()
    }
}
