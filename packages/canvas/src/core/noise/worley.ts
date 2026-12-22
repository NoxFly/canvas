/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Random } from "../math/random.helper";
import type { NoiseSeed } from "./permutation.helper";

/** How the distance to a feature point is measured: round, diamond or square cells. */
export type WorleyDistance = "euclidean" | "manhattan" | "chebyshev";

export interface WorleyOptions {
    /** Default `'euclidean'`. */
    distance?: WorleyDistance;
    /** How far a feature point may stray from the middle of its cell: 0 (a regular grid) to 1 (default). */
    jitter?: number;
}

/** What `cell2` finds around a point. */
export interface WorleyCell {
    /** Distance to the nearest feature point. */
    f1: number;
    /** Distance to the second nearest: `f2 - f1` is 0 on the borders between cells. */
    f2: number;
    /** The nearest feature point. */
    x: number;
    y: number;
    /** A number in [0, 1) proper to the cell of the nearest feature point: to color the cells. */
    id: number;
}

const DISTANCES: Record<WorleyDistance, number> = { euclidean: 0, manhattan: 1, chebyshev: 2 };
/** Beyond this ring of cells, the search stops: only reached with a point at the far corner of each cell. */
const MAX_RING = 3;
const U16 = 1 / 65536;

/** Integer hash (the murmur3 finalizer): 32 well-mixed bits. */
function mix(h: number): number {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    const mixed = h ^ (h >>> 16);
    return mixed >>> 0;
}

/**
 * Seeded Worley (cellular) noise, Steven Worley 1996: one feature point per grid cell, at a
 * place drawn from the cell's hash. The value is the distance to the nearest feature point (F1):
 * 0 on a point, and mostly below 1 (cell units). `cell2` also gives the second distance (F2),
 * the nearest point and an id per cell: `f2 - f1` draws the borders, `id` colors the cells.
 * The search covers the 3 × 3 cells around, and goes further only when a nearer point could hide
 * there: the result is exact for any jitter and distance. The same seed always gives the same noise.
 */
export class WorleyNoise {
    public readonly distance: WorleyDistance;
    public readonly jitter: number;
    readonly #seed: number;
    readonly #metric: number;

    // results of the last search: no allocation per sample
    #f1 = 0;
    #f2 = 0;
    #x = 0;
    #y = 0;
    #hash = 0;

    /** Seeded with `seed` (an integer or a string), or with a fresh random seed. */
    public constructor(seed?: NoiseSeed, { distance = "euclidean", jitter = 1 }: WorleyOptions = {}) {
        const rng = seed === undefined ? new Random() : new Random(seed);
        this.#seed = rng.nextUint32();
        this.distance = distance;
        this.#metric = DISTANCES[distance];
        this.jitter = Math.min(Math.max(jitter, 0), 1);
    }

    /** F1: the distance to the nearest feature point. */
    public noise2(x: number, y: number): number {
        this.#search2(x, y, false);
        return this.#f1;
    }

    /** F1 in 3D: the third input is often time, to animate a 2D slice. */
    public noise3(x: number, y: number, z: number): number {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const zi = Math.floor(z);
        const edge = Math.min(x - xi, xi + 1 - x, y - yi, yi + 1 - y, z - zi, zi + 1 - z);
        const jitter = this.jitter;
        let f1 = Number.POSITIVE_INFINITY;

        for (let r = 0; r <= MAX_RING; r++) {
            for (let dk = -r; dk <= r; dk++) {
                for (let dj = -r; dj <= r; dj++) {
                    for (let di = -r; di <= r; di++) {
                        if (Math.max(Math.abs(di), Math.abs(dj), Math.abs(dk)) !== r) {
                            continue; // the ring only
                        }

                        const ci = xi + di;
                        const cj = yi + dj;
                        const ck = zi + dk;
                        const h = this.#hash3(ci, cj, ck);
                        const h2 = mix(h ^ 0x9e3779b9);
                        const dx = ci + 0.5 + ((h & 0xffff) * U16 - 0.5) * jitter - x;
                        const dy = cj + 0.5 + ((h >>> 16) * U16 - 0.5) * jitter - y;
                        const dz = ck + 0.5 + ((h2 & 0xffff) * U16 - 0.5) * jitter - z;
                        const d = this.#measure(dx, dy, dz);

                        if (d < f1) {
                            f1 = d;
                        }
                    }
                }
            }

            // any point further out is at least `r + edge` away
            if (f1 <= r + edge) {
                break;
            }
        }

        return f1;
    }

    /** F1, F2, the nearest feature point and the id of its cell, written into `out` (reused if given). */
    public cell2(x: number, y: number, out: WorleyCell = { f1: 0, f2: 0, x: 0, y: 0, id: 0 }): WorleyCell {
        this.#search2(x, y, true);
        out.f1 = this.#f1;
        out.f2 = this.#f2;
        out.x = this.#x;
        out.y = this.#y;
        const idBits = mix(this.#hash ^ 0x85ebca6b) >>> 8;
        out.id = idBits / 16777216;
        return out;
    }

    #search2(x: number, y: number, second: boolean): void {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const edge = Math.min(x - xi, xi + 1 - x, y - yi, yi + 1 - y);
        const jitter = this.jitter;
        let f1 = Number.POSITIVE_INFINITY;
        let f2 = Number.POSITIVE_INFINITY;

        for (let r = 0; r <= MAX_RING; r++) {
            for (let dj = -r; dj <= r; dj++) {
                for (let di = -r; di <= r; di++) {
                    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) {
                        continue; // the ring only
                    }

                    const ci = xi + di;
                    const cj = yi + dj;
                    const h = this.#hash2(ci, cj);
                    const px = ci + 0.5 + ((h & 0xffff) * U16 - 0.5) * jitter;
                    const py = cj + 0.5 + ((h >>> 16) * U16 - 0.5) * jitter;
                    const d = this.#measure(px - x, py - y, 0);

                    if (d < f1) {
                        f2 = f1;
                        f1 = d;
                        this.#x = px;
                        this.#y = py;
                        this.#hash = h;
                    } else if (d < f2) {
                        f2 = d;
                    }
                }
            }

            // any point further out is at least `r + edge` away
            const wanted = second ? f2 : f1;

            if (wanted <= r + edge) {
                break;
            }
        }

        this.#f1 = f1;
        this.#f2 = f2;
    }

    #measure(dx: number, dy: number, dz: number): number {
        if (this.#metric === 0) {
            return Math.sqrt(dx * dx + dy * dy + dz * dz);
        }

        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        const az = Math.abs(dz);

        if (this.#metric === 1) {
            return ax + ay + az;
        }

        return Math.max(ax, ay, az);
    }

    #hash2(i: number, j: number): number {
        const key = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ this.#seed;
        return mix(key);
    }

    #hash3(i: number, j: number, k: number): number {
        const key = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1) ^ this.#seed;
        return mix(key);
    }
}
