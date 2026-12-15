/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ComponentType } from "./component";

/**
 * The entities that have every component of `all` and none of `none`, kept up to date by the world
 * (see `world.query`). Iterate over `entities` up to `count`:
 * ```
 * const t = world.fields(Transform);
 * for (let i = 0; i < movers.count; i++) {
 *     const e = movers.entities[i];
 *     t.x[e] += 1;
 * }
 * ```
 * Entities destroyed while a system runs stay in `entities` until it returns (`world.isAlive(e)`
 * is already false), so that the order does not change during the loop; `for…of` and `forEach`
 * skip them.
 */
export class Query {
    public readonly all: readonly ComponentType[];
    public readonly none: readonly ComponentType[];
    readonly #isAlive: (index: number) => boolean;
    #dense: Uint32Array;
    #sparse: Int32Array;
    #count = 0;

    /** @internal */
    public constructor(
        all: readonly ComponentType[],
        none: readonly ComponentType[],
        capacity: number,
        isAlive: (index: number) => boolean,
    ) {
        this.all = all;
        this.none = none;
        this.#isAlive = isAlive;
        this.#dense = new Uint32Array(capacity);
        this.#sparse = new Int32Array(capacity).fill(-1);
    }

    /** Number of matching entities. */
    public get count(): number {
        return this.#count;
    }

    /** Matching entity indices, valid up to `count` (replaced when the world grows). */
    public get entities(): Uint32Array {
        return this.#dense;
    }

    /** Whether `index` matches. */
    public has(index: number): boolean {
        const at = this.#sparse[index] ?? -1;
        return at >= 0;
    }

    /** Calls `fn` for each matching entity that is alive, in order. */
    public forEach(fn: (index: number) => void): void {
        const dense = this.#dense;

        for (let i = 0; i < this.#count; i++) {
            const e = dense[i] as number;

            if (this.#isAlive(e)) {
                fn(e);
            }
        }
    }

    /** The matching entities that are alive, in order (`for (const e of query)`). */
    public *[Symbol.iterator](): IterableIterator<number> {
        for (let i = 0; i < this.#count; i++) {
            const e = this.#dense[i] as number;

            if (this.#isAlive(e)) {
                yield e;
            }
        }
    }

    /** @internal */
    public add(index: number): void {
        if ((this.#sparse[index] ?? -1) >= 0) {
            return;
        }

        this.#sparse[index] = this.#count;
        this.#dense[this.#count++] = index;
    }

    /** @internal Swaps the last entity into the hole. */
    public delete(index: number): void {
        const at = this.#sparse[index] ?? -1;

        if (at < 0) {
            return;
        }

        const last = this.#dense[--this.#count] as number;
        this.#dense[at] = last;
        this.#sparse[last] = at;
        this.#sparse[index] = -1;
    }

    /** @internal */
    public clear(): void {
        this.#count = 0;
        this.#sparse.fill(-1);
    }

    /** @internal */
    public grow(capacity: number): void {
        const dense = new Uint32Array(capacity);
        dense.set(this.#dense);
        this.#dense = dense;
        const sparse = new Int32Array(capacity).fill(-1);
        sparse.set(this.#sparse);
        this.#sparse = sparse;
    }
}
