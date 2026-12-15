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
export const fbm = (
    noise: NoiseFunction2D,
    x: number,
    y: number,
    { octaves = 5, lacunarity = 2, gain = 0.5 }: FbmOptions = {},
): number => {
    let sum = 0;
    let norm = 0;
    let amplitude = 1;
    let frequency = 1;

    for (let i = 0; i < octaves; i++) {
        // an offset per octave: the layers do not share their lattice points
        sum += amplitude * noise(x * frequency + i * 19.19, y * frequency + i * 7.13);
        norm += amplitude;
        amplitude *= gain;
        frequency *= lacunarity;
    }

    return norm === 0 ? 0 : sum / norm;
};

let defaultPerlin = new PerlinNoise();
let defaultSimplex = new SimplexNoise();
let defaultWorley = new WorleyNoise();

/**
 * Perlin noise of the default generator (reseed it with `noiseSeed()`): about -1 to 1.
 * `perlin(x)` is the slice at y = 0.5: on y = 0, a grid line, the vertical gradients give 0
 * and the curve goes flat in places.
 */
export const perlin = (x: number, y = 0.5, z?: number): number =>
    z === undefined ? defaultPerlin.noise2(x, y) : defaultPerlin.noise3(x, y, z);

/** Simplex noise of the default generator (reseed it with `noiseSeed()`): about -1 to 1. */
export const simplex = (x: number, y = 0, z?: number): number =>
    z === undefined ? defaultSimplex.noise2(x, y) : defaultSimplex.noise3(x, y, z);

/**
 * Worley (cellular) noise of the default generator (reseed it with `noiseSeed()`): the distance
 * to the nearest feature point, 0 on a point and mostly below 1. See `WorleyNoise` for the cells.
 */
export const worley = (x: number, y = 0, z?: number): number =>
    z === undefined ? defaultWorley.noise2(x, y) : defaultWorley.noise3(x, y, z);

/** Reseeds the generators behind `perlin()`, `simplex()` and `worley()`. */
export const noiseSeed = (seed: NoiseSeed): void => {
    defaultPerlin = new PerlinNoise(seed);
    defaultSimplex = new SimplexNoise(seed);
    defaultWorley = new WorleyNoise(seed);
};
