/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Random } from "../math/random.helper";

/** A seed for the noise generators: an integer, a string, or nothing for a fresh random seed. */
export type NoiseSeed = number | string;

/**
 * The hash table of gradient noise: 0–255 shuffled by a seeded `Random`, then repeated
 * to 512 entries so that `p[p[x] + y + 1]` never needs a modulo.
 */
export function permutation(seed?: NoiseSeed): Uint8Array {
    const rng = seed === undefined ? new Random() : new Random(seed);
    const ordered = Array.from({ length: 256 }, (_, i) => i);
    const p = rng.shuffle(ordered);
    const table = new Uint8Array(512);
    table.set(p);
    table.set(p, 256);
    return table;
}
