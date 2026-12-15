/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defaultRandom, type Random } from "../math/random.helper";
import type { RectLike } from "./rect";
import { Vec2 } from "./vec";

export interface PoissonDiskOptions {
    /** Random source (seed it for a repeatable result). Defaults to the shared generator. */
    rng?: Random;
    /** Candidates tried around each point before it is retired (Bridson's k). Defaults to 30. */
    tries?: number;
    /** Most points returned. Defaults to no limit. */
    max?: number;
}

/**
 * Poisson-disk sampling (Bridson, O(n)): points spread evenly over `bounds`,
 * no two closer than `minDistance`, none further than about twice that from its nearest neighbour.
 */
export function poissonDisk(bounds: RectLike, minDistance: number, options: PoissonDiskOptions = {}): Vec2[] {
    const { rng = defaultRandom, tries = 30, max = Infinity } = options;

    if (minDistance <= 0 || bounds.width <= 0 || bounds.height <= 0 || max <= 0) {
        return [];
    }

    const cell = minDistance / Math.SQRT2; // one point per cell at most
    const cols = Math.ceil(bounds.width / cell);
    const rows = Math.ceil(bounds.height / cell);
    const grid = new Int32Array(cols * rows).fill(-1);
    const points: Vec2[] = [];
    const active: number[] = [];
    const minSq = minDistance * minDistance;

    const add = (x: number, y: number): void => {
        const i = points.length;
        points.push(new Vec2(x, y));
        active.push(i);
        const cx = Math.floor((x - bounds.x) / cell);
        const cy = Math.floor((y - bounds.y) / cell);
        grid[cy * cols + cx] = i;
    };

    const isFree = (x: number, y: number): boolean => {
        const cx = Math.floor((x - bounds.x) / cell);
        const cy = Math.floor((y - bounds.y) / cell);

        for (let j = Math.max(0, cy - 2); j <= Math.min(rows - 1, cy + 2); j++) {
            for (let i = Math.max(0, cx - 2); i <= Math.min(cols - 1, cx + 2); i++) {
                const k = grid[j * cols + i] as number;

                if (k < 0) {
                    continue;
                }

                const p = points[k] as Vec2;
                const dx = p.x - x;
                const dy = p.y - y;

                if (dx * dx + dy * dy < minSq) {
                    return false;
                }
            }
        }

        return true;
    };

    const startX = bounds.x + rng.next() * bounds.width;
    const startY = bounds.y + rng.next() * bounds.height;
    add(startX, startY);

    while (active.length > 0 && points.length < max) {
        const slot = Math.floor(rng.next() * active.length);
        const origin = points[active[slot] as number] as Vec2;
        let found = false;

        for (let t = 0; t < tries; t++) {
            // uniform in the annulus [r, 2r]
            const angle = rng.next() * Math.PI * 2;
            const radius = minDistance * Math.sqrt(1 + rng.next() * 3);
            const x = origin.x + Math.cos(angle) * radius;
            const y = origin.y + Math.sin(angle) * radius;

            if (x < bounds.x || y < bounds.y || x >= bounds.x + bounds.width || y >= bounds.y + bounds.height) {
                continue;
            }

            if (!isFree(x, y)) {
                continue;
            }

            add(x, y);
            found = true;
            break;
        }

        if (!found) {
            active[slot] = active[active.length - 1] as number;
            active.pop();
        }
    }

    return points;
}
