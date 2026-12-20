/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Seedable pseudo-random numbers (xoshiro128**, its state filled by a splitmix-style 32-bit mixer).
 * Same seed, same sequence,
 * on every platform. Not for security: use `crypto` for that.
 */

/** FNV-1a: turns a string seed into 32 bits. */
function hashString(s: string): number {
    let h = 0x811c9dc5;

    for (let i = 0; i < s.length; i++) {
        h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    }

    return h >>> 0;
}

function freshSeed(): number {
    const c = globalThis.crypto;

    if (c?.getRandomValues) {
        return c.getRandomValues(new Uint32Array(1))[0] as number;
    }

    return (Math.random() * 2 ** 32) >>> 0;
}

function rotl(x: number, k: number): number {
    return (x << k) | (x >>> (32 - k));
}

export class Random {
    private s0 = 0;
    private s1 = 0;
    private s2 = 0;
    private s3 = 0;
    private spareGaussian: number | null = null;

    /** Seeded with `seed` (an integer or a string), or with a fresh random seed. */
    public constructor(seed: number | string = freshSeed()) {
        this.seed(seed);
    }

    /** Restarts the sequence from `seed`. */
    public seed(seed: number | string): this {
        let a = typeof seed === "string" ? hashString(seed) : Math.trunc(seed) >>> 0;

        const splitmix32 = (): number => {
            a = (a + 0x9e3779b9) | 0;
            let t = a ^ (a >>> 16);
            t = Math.imul(t, 0x21f0aaad);
            t ^= t >>> 15;
            t = Math.imul(t, 0x735a2d97);
            const mixed = t ^ (t >>> 15);
            return mixed >>> 0;
        };

        this.s0 = splitmix32();
        this.s1 = splitmix32();
        this.s2 = splitmix32();
        this.s3 = splitmix32();
        this.spareGaussian = null;
        return this;
    }

    /**
     * Where the sequence is: the four words of the generator, and the second gaussian kept by `gaussian()` when there
     * is one. A copy, plain numbers (JSON or a snapshot): set it back to replay the same sequence from there.
     */
    public get state(): number[] {
        const state = [this.s0, this.s1, this.s2, this.s3];

        if (this.spareGaussian !== null) {
            state.push(this.spareGaussian);
        }

        return state;
    }

    public set state(state: readonly number[]) {
        this.s0 = state[0] ?? 0;
        this.s1 = state[1] ?? 0;
        this.s2 = state[2] ?? 0;
        this.s3 = state[3] ?? 0;
        this.spareGaussian = state[4] ?? null;
    }

    /** Next 32-bit unsigned integer. */
    public nextUint32(): number {
        const rotated = rotl(Math.imul(this.s1, 5), 7);
        const result = Math.imul(rotated, 9) >>> 0;
        const t = this.s1 << 9;
        this.s2 ^= this.s0;
        this.s3 ^= this.s1;
        this.s1 ^= this.s2;
        this.s0 ^= this.s3;
        this.s2 ^= t;
        this.s3 = rotl(this.s3, 11);
        return result;
    }

    /** Float in [0, 1). */
    public next(): number {
        return this.nextUint32() / 4294967296;
    }

    /** Float in [0, 1), [0, max) or [min, max). */
    public float(): number;
    public float(max: number): number;
    public float(min: number, max: number): number;
    public float(a?: number, b?: number): number {
        if (a === undefined) {
            return this.next();
        }

        const [lo, hi] = b === undefined ? [0, a] : [a, b];
        return lo + (hi - lo) * this.next();
    }

    /** Integer in [0, max] or [min, max], both bounds included. */
    public int(max: number): number;
    public int(min: number, max: number): number;
    public int(a: number, b?: number): number {
        const [lo, hi] = b === undefined ? [0, a] : [a, b];
        const from = Math.ceil(Math.min(lo, hi));
        const to = Math.floor(Math.max(lo, hi));
        const offset = Math.floor(this.next() * (to - from + 1));
        return from + offset;
    }

    /** True with probability `p`. */
    public bool(p = 0.5): boolean {
        return this.next() < p;
    }

    /** A random element, or undefined for an empty array. */
    public pick<T>(items: ArrayLike<T>): T | undefined {
        if (items.length === 0) {
            return undefined;
        }

        const index = Math.floor(this.next() * items.length);
        return items[index];
    }

    /** Shuffles `items` in place (Fisher-Yates) and returns it. */
    public shuffle<T>(items: T[]): T[] {
        for (let i = items.length - 1; i > 0; i--) {
            const j = Math.floor(this.next() * (i + 1));
            [items[i], items[j]] = [items[j] as T, items[i] as T];
        }

        return items;
    }

    /** Normally distributed number (Box-Muller). */
    public gaussian(mean = 0, std = 1): number {
        if (this.spareGaussian !== null) {
            const spare = this.spareGaussian;
            this.spareGaussian = null;
            return mean + std * spare;
        }

        let u = 0;

        while (u === 0) {
            u = this.next();
        }

        const r = Math.sqrt(-2 * Math.log(u));
        const theta = 2 * Math.PI * this.next();
        this.spareGaussian = r * Math.sin(theta);
        return mean + std * r * Math.cos(theta);
    }
}

/** Generator behind `random()`, `randomInt()` and `randomGaussian()`; reseed it with `randomSeed()`. */
export const defaultRandom = new Random();

/** Float in [0, 1), [0, max) or [min, max), from the default generator. */
export function random(): number;
export function random(max: number): number;
export function random(min: number, max: number): number;
export function random(a?: number, b?: number): number {
    if (a === undefined) {
        return defaultRandom.next();
    }

    if (b === undefined) {
        return defaultRandom.float(a);
    }

    return defaultRandom.float(a, b);
}

/** Integer in [0, max] or [min, max], both bounds included, from the default generator. */
export function randomInt(max: number): number;
export function randomInt(min: number, max: number): number;
export function randomInt(a: number, b?: number): number {
    if (b === undefined) {
        return defaultRandom.int(a);
    }

    return defaultRandom.int(a, b);
}

/** Normally distributed number from the default generator. */
export function randomGaussian(mean = 0, std = 1): number {
    return defaultRandom.gaussian(mean, std);
}

/** Reseeds the default generator: the same seed replays the same sequence. */
export function randomSeed(seed: number | string): void {
    defaultRandom.seed(seed);
}
