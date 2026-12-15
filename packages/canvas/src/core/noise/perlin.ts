/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type NoiseSeed, permutation } from "./permutation.helper";

/** Quintic fade 6t⁵ − 15t⁴ + 10t³: its first and second derivatives are 0 at 0 and 1. */
function fade(t: number): number {
    const polynomial = t * (t * 6 - 15) + 10;
    return t * t * t * polynomial;
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

/** Dot product of one of 8 gradients (4 diagonals, 4 axes) with (x, y). */
function grad2(hash: number, x: number, y: number): number {
    switch (hash & 7) {
        case 0:
            return x + y;
        case 1:
            return -x + y;
        case 2:
            return x - y;
        case 3:
            return -x - y;
        case 4:
            return x;
        case 5:
            return -x;
        case 6:
            return y;
        default:
            return -y;
    }
}

/**
 * Dot product of one of the 12 gradients to the middles of a cube's edges, (±1, ±1, 0)…,
 * with (x, y, z). 16 cases: 4 of the 12 are repeated, which avoids a modulo 12.
 */
function grad3(hash: number, x: number, y: number, z: number): number {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    let v = z;

    if (h < 4) {
        v = y;
    } else if (h === 12 || h === 14) {
        v = x;
    }

    const signedU = h & 1 ? -u : u;
    const signedV = h & 2 ? -v : v;
    return signedU + signedV;
}

/**
 * Seeded Perlin gradient noise ("Improving Noise", Ken Perlin 2002): quintic fade and a
 * fixed set of gradients. Values are about -1 to 1, smooth, and 0 on every integer point.
 * The same seed always gives the same noise. Periodic every 256 units on each axis.
 */
export class PerlinNoise {
    readonly #p: Uint8Array;

    /** Seeded with `seed` (an integer or a string), or with a fresh random seed. */
    public constructor(seed?: NoiseSeed) {
        this.#p = permutation(seed);
    }

    public noise2(x: number, y: number): number {
        const p = this.#p;
        const fx = Math.floor(x);
        const fy = Math.floor(y);
        const X = fx & 255;
        const Y = fy & 255;
        x -= fx;
        y -= fy;
        const u = fade(x);
        const v = fade(y);

        const a = p[X] as number;
        const b = p[X + 1] as number;

        // corner contributions, then interpolated along x, then along y
        const n00 = grad2(p[a + Y] as number, x, y);
        const n10 = grad2(p[b + Y] as number, x - 1, y);
        const n01 = grad2(p[a + Y + 1] as number, x, y - 1);
        const n11 = grad2(p[b + Y + 1] as number, x - 1, y - 1);
        const nx0 = lerp(n00, n10, u);
        const nx1 = lerp(n01, n11, u);
        return lerp(nx0, nx1, v);
    }

    public noise3(x: number, y: number, z: number): number {
        const p = this.#p;
        const fx = Math.floor(x);
        const fy = Math.floor(y);
        const fz = Math.floor(z);
        const X = fx & 255;
        const Y = fy & 255;
        const Z = fz & 255;
        x -= fx;
        y -= fy;
        z -= fz;
        const u = fade(x);
        const v = fade(y);
        const w = fade(z);

        // hashes of the 8 corners
        const a = (p[X] as number) + Y;
        const aa = (p[a] as number) + Z;
        const ab = (p[a + 1] as number) + Z;
        const b = (p[X + 1] as number) + Y;
        const ba = (p[b] as number) + Z;
        const bb = (p[b + 1] as number) + Z;

        // corner contributions, then interpolated along x, y and z in turn
        const n000 = grad3(p[aa] as number, x, y, z);
        const n100 = grad3(p[ba] as number, x - 1, y, z);
        const n010 = grad3(p[ab] as number, x, y - 1, z);
        const n110 = grad3(p[bb] as number, x - 1, y - 1, z);
        const n001 = grad3(p[aa + 1] as number, x, y, z - 1);
        const n101 = grad3(p[ba + 1] as number, x - 1, y, z - 1);
        const n011 = grad3(p[ab + 1] as number, x, y - 1, z - 1);
        const n111 = grad3(p[bb + 1] as number, x - 1, y - 1, z - 1);
        const nx00 = lerp(n000, n100, u);
        const nx10 = lerp(n010, n110, u);
        const nx01 = lerp(n001, n101, u);
        const nx11 = lerp(n011, n111, u);
        const nxy0 = lerp(nx00, nx10, v);
        const nxy1 = lerp(nx01, nx11, v);
        return lerp(nxy0, nxy1, w);
    }
}
