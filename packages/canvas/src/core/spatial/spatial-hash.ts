/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../geometry/rect";

interface Bucket<T> {
    xs: number[];
    ys: number[];
    items: T[];
}

/**
 * Uniform grid of square cells over an unbounded plane: items stored at a position, found by
 * area or radius. Rebuilding it every frame is cheap, which suits many moving objects of similar size:
 * choose a cell about the size of a typical query.
 */
export class SpatialHash<T> {
    public readonly cellSize: number;
    #buckets = new Map<number, Bucket<T>>();
    #size = 0;

    public constructor(cellSize: number) {
        if (!(cellSize > 0)) {
            throw new RangeError(`SpatialHash: cellSize must be positive, got ${cellSize}`);
        }

        this.cellSize = cellSize;
    }

    public get size(): number {
        return this.#size;
    }

    public insert(x: number, y: number, item: T): void {
        const cx = Math.floor(x / this.cellSize);
        const cy = Math.floor(y / this.cellSize);
        const key = this.#key(cx, cy);
        let bucket = this.#buckets.get(key);

        if (!bucket) {
            bucket = { xs: [], ys: [], items: [] };
            this.#buckets.set(key, bucket);
        }

        bucket.xs.push(x);
        bucket.ys.push(y);
        bucket.items.push(item);
        this.#size++;
    }

    /** Items whose point is in `rect` (edges included), appended to `out`. */
    public query(rect: RectLike, out: T[] = []): T[] {
        const maxX = rect.x + rect.width;
        const maxY = rect.y + rect.height;

        this.#scan(rect.x, rect.y, maxX, maxY, (x, y, item) => {
            if (x >= rect.x && x <= maxX && y >= rect.y && y <= maxY) {
                out.push(item);
            }
        });

        return out;
    }

    /** Items within `radius` of (x, y) (boundary included), appended to `out`. */
    public queryRadius(x: number, y: number, radius: number, out: T[] = []): T[] {
        const rSq = radius * radius;

        this.#scan(x - radius, y - radius, x + radius, y + radius, (px, py, item) => {
            const dx = px - x;
            const dy = py - y;

            if (dx * dx + dy * dy <= rSq) {
                out.push(item);
            }
        });

        return out;
    }

    /** Removes every item. The cells are kept, so refilling the hash allocates little. */
    public clear(): void {
        for (const bucket of this.#buckets.values()) {
            bucket.xs.length = 0;
            bucket.ys.length = 0;
            bucket.items.length = 0;
        }

        this.#size = 0;
    }

    #scan(
        minX: number,
        minY: number,
        maxX: number,
        maxY: number,
        visit: (x: number, y: number, item: T) => void,
    ): void {
        const s = this.cellSize;
        const x0 = Math.floor(minX / s);
        const y0 = Math.floor(minY / s);
        // past 65536 cells per axis, keys wrap: clamp so that each bucket is visited once
        const x1 = Math.min(Math.floor(maxX / s), x0 + 0xffff);
        const y1 = Math.min(Math.floor(maxY / s), y0 + 0xffff);
        const cellCount = (x1 - x0 + 1) * (y1 - y0 + 1);

        // a huge area: fewer buckets than cells to look up, so walk the buckets
        if (cellCount > this.#buckets.size) {
            for (const bucket of this.#buckets.values()) {
                for (let i = 0; i < bucket.items.length; i++) {
                    visit(bucket.xs[i] as number, bucket.ys[i] as number, bucket.items[i] as T);
                }
            }

            return;
        }

        for (let cy = y0; cy <= y1; cy++) {
            for (let cx = x0; cx <= x1; cx++) {
                const bucket = this.#buckets.get(this.#key(cx, cy));

                if (!bucket) {
                    continue;
                }

                for (let i = 0; i < bucket.items.length; i++) {
                    visit(bucket.xs[i] as number, bucket.ys[i] as number, bucket.items[i] as T);
                }
            }
        }
    }

    /** Cells far apart may share a key: the position checks of the queries sort them out. */
    #key(cx: number, cy: number): number {
        return ((cx & 0xffff) << 16) | (cy & 0xffff);
    }
}
