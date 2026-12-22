/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type NoiseSeed, permutation } from "./permutation.helper";

// the 12 gradients to the middles of a cube's edges; 2D uses their (x, y)
// biome-ignore format: one gradient per group of three
const GRAD3 = new Int8Array([
    1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0,
    1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1,
    0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
]);

// skewing factors: from the square grid to the simplex grid and back
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const F3 = 1 / 3;
const G3 = 1 / 6;

// scales that bring the sum of the corner contributions to about [-1, 1]
const SCALE2 = 70;
const SCALE3 = 76; // for the 0.5 radius below (the reference code's 32 is for 0.6)

/**
 * Seeded simplex noise (Ken Perlin 2001, after Stefan Gustavson's reference code).
 * The plane is tiled with triangles (tetrahedra in 3D): n + 1 corners per cell instead of
 * 2ⁿ, so it is cheaper than Perlin in 3D and shows fewer axis-aligned artifacts.
 * Values are about -1 to 1; the same seed always gives the same noise.
 */
export class SimplexNoise {
    readonly #p: Uint8Array;
    /** `p[i] % 12`, precomputed: the gradient index of a hash. */
    readonly #mod12: Uint8Array;

    /** Seeded with `seed` (an integer or a string), or with a fresh random seed. */
    public constructor(seed?: NoiseSeed) {
        this.#p = permutation(seed);
        this.#mod12 = this.#p.map(v => v % 12);
    }

    public noise2(x: number, y: number): number {
        const p = this.#p;
        const m = this.#mod12;

        // the simplex cell: skew the input, find its square, unskew back
        const s = (x + y) * F2;
        const i = Math.floor(x + s);
        const j = Math.floor(y + s);
        const t = (i + j) * G2;
        const x0 = x - (i - t);
        const y0 = y - (j - t);

        // which of the two triangles of the square
        const i1 = x0 > y0 ? 1 : 0;
        const j1 = 1 - i1;

        const x1 = x0 - i1 + G2;
        const y1 = y0 - j1 + G2;
        const x2 = x0 - 1 + 2 * G2;
        const y2 = y0 - 1 + 2 * G2;

        const ii = i & 255;
        const jj = j & 255;

        // gradient index of each corner
        const g0 = m[ii + (p[jj] as number)] as number;
        const g1 = m[ii + i1 + (p[jj + j1] as number)] as number;
        const g2 = m[ii + 1 + (p[jj + 1] as number)] as number;
        const n0 = corner2(g0, x0, y0);
        const n1 = corner2(g1, x1, y1);
        const n2 = corner2(g2, x2, y2);
        return SCALE2 * (n0 + n1 + n2);
    }

    public noise3(x: number, y: number, z: number): number {
        const p = this.#p;
        const m = this.#mod12;

        const s = (x + y + z) * F3;
        const i = Math.floor(x + s);
        const j = Math.floor(y + s);
        const k = Math.floor(z + s);
        const t = (i + j + k) * G3;
        const x0 = x - (i - t);
        const y0 = y - (j - t);
        const z0 = z - (k - t);

        // which of the six tetrahedra of the cube: order the coordinates
        let i1: number;
        let j1: number;
        let k1: number;
        let i2: number;
        let j2: number;
        let k2: number;

        if (x0 >= y0) {
            if (y0 >= z0) {
                [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 1, 0];
            } else if (x0 >= z0) {
                [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 0, 1];
            } else {
                [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 1, 0, 1];
            }
        } else if (y0 < z0) {
            [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 0, 1, 1];
        } else if (x0 < z0) {
            [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 0, 1, 1];
        } else {
            [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 1, 1, 0];
        }

        const x1 = x0 - i1 + G3;
        const y1 = y0 - j1 + G3;
        const z1 = z0 - k1 + G3;
        const x2 = x0 - i2 + 2 * G3;
        const y2 = y0 - j2 + 2 * G3;
        const z2 = z0 - k2 + 2 * G3;
        const x3 = x0 - 1 + 3 * G3;
        const y3 = y0 - 1 + 3 * G3;
        const z3 = z0 - 1 + 3 * G3;

        const ii = i & 255;
        const jj = j & 255;
        const kk = k & 255;
        const hash = (di: number, dj: number, dk: number): number =>
            m[ii + di + (p[jj + dj + (p[kk + dk] as number)] as number)] as number;

        const n0 = corner3(hash(0, 0, 0), x0, y0, z0);
        const n1 = corner3(hash(i1, j1, k1), x1, y1, z1);
        const n2 = corner3(hash(i2, j2, k2), x2, y2, z2);
        const n3 = corner3(hash(1, 1, 1), x3, y3, z3);
        return SCALE3 * (n0 + n1 + n2 + n3);
    }
}

/** Contribution of one corner: a radial falloff (0.5 − d²)⁴ times the gradient's dot product. */
function corner2(gi: number, x: number, y: number): number {
    const t = 0.5 - x * x - y * y;

    if (t < 0) {
        return 0;
    }

    const t2 = t * t;
    const dot = (GRAD3[gi * 3] as number) * x + (GRAD3[gi * 3 + 1] as number) * y;
    return t2 * t2 * dot;
}

function corner3(gi: number, x: number, y: number, z: number): number {
    // 0.5 rather than the 0.6 of the reference code, which leaves small discontinuities
    const t = 0.5 - x * x - y * y - z * z;

    if (t < 0) {
        return 0;
    }

    const t2 = t * t;
    const dot = (GRAD3[gi * 3] as number) * x + (GRAD3[gi * 3 + 1] as number) * y + (GRAD3[gi * 3 + 2] as number) * z;
    return t2 * t2 * dot;
}
