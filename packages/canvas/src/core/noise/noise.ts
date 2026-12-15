/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { PerlinNoise } from "./perlin";
import type { NoiseSeed } from "./permutation.helper";
import { SimplexNoise } from "./simplex";
import { WorleyNoise } from "./worley";

/** A 2D noise: `(x, y) => value`, e.g. `(x, y) => simplex(x, y)` or `noise.noise2.bind(noise)`. */
export type NoiseFunction2D = (x: number, y: number) => number;

export interface FbmOptions {
    /** Number of layers. Default 5. */
    octaves?: number;
    /** Frequency multiplier from one octave to the next. Default 2. */
    lacunarity?: number;
    /** Amplitude multiplier from one octave to the next (persistence). Default 0.5. */
    gain?: number;
}

/**
 * Fractal Brownian motion: the sum of `octaves` layers of `noise`, each one at a higher
 * frequency (× lacunarity) and a lower amplitude (× gain). Large shapes plus finer and
 * finer details. Normalized by the sum of the amplitudes: same range as `noise`.
 */
export function fbm(
    noise: NoiseFunction2D,
    x: number,
    y: number,
    { octaves = 5, lacunarity = 2, gain = 0.5 }: FbmOptions = {},
): number {
    let sum = 0;
    let norm = 0;
    let amplitude = 1;
    let frequency = 1;

    for (let i = 0; i < octaves; i++) {
        // an offset per octave: the layers do not share their lattice points
        const nx = x * frequency + i * 19.19;
        const ny = y * frequency + i * 7.13;
        sum += amplitude * noise(nx, ny);
        norm += amplitude;
        amplitude *= gain;
        frequency *= lacunarity;
    }

    if (norm === 0) {
        return 0;
    }

    return sum / norm;
}

let defaultPerlin = new PerlinNoise();
let defaultSimplex = new SimplexNoise();
let defaultWorley = new WorleyNoise();

/**
 * Perlin noise of the default generator (reseed it with `noiseSeed()`): about -1 to 1.
 * `perlin(x)` is the slice at y = 0.5: on y = 0, a grid line, the vertical gradients give 0
 * and the curve goes flat in places.
 */
export function perlin(x: number, y = 0.5, z?: number): number {
    if (z === undefined) {
        return defaultPerlin.noise2(x, y);
    }

    return defaultPerlin.noise3(x, y, z);
}

/** Simplex noise of the default generator (reseed it with `noiseSeed()`): about -1 to 1. */
export function simplex(x: number, y = 0, z?: number): number {
    if (z === undefined) {
        return defaultSimplex.noise2(x, y);
    }

    return defaultSimplex.noise3(x, y, z);
}

/**
 * Worley (cellular) noise of the default generator (reseed it with `noiseSeed()`): the distance
 * to the nearest feature point, 0 on a point and mostly below 1. See `WorleyNoise` for the cells.
 */
export function worley(x: number, y = 0, z?: number): number {
    if (z === undefined) {
        return defaultWorley.noise2(x, y);
    }

    return defaultWorley.noise3(x, y, z);
}

/** Reseeds the generators behind `perlin()`, `simplex()` and `worley()`. */
export function noiseSeed(seed: NoiseSeed): void {
    defaultPerlin = new PerlinNoise(seed);
    defaultSimplex = new SimplexNoise(seed);
    defaultWorley = new WorleyNoise(seed);
}
