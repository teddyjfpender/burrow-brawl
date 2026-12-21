const A = 6364136223846793005n;
const C = 1442695040888963407n;
const MASK = (1n << 64n) - 1n;

/**
 * 64-bit linear congruential generator (ENGINE_SPEC §4). Identical to the
 * Cairo `Rng`. State is a u64 represented as `bigint`.
 */
export class Rng {
  #state: bigint;

  constructor(seed: bigint) {
    this.#state = BigInt.asUintN(64, seed);
  }

  get state(): bigint {
    return this.#state;
  }

  /** Next u32. */
  next(): number {
    this.#state = (this.#state * A + C) & MASK;
    return Number(this.#state >> 32n);
  }

  /** Uniform-ish integer in `[0, n)` for `n > 0`. */
  range(n: number): number {
    return this.next() % n;
  }

  clone(): Rng {
    return new Rng(this.#state);
  }
}
