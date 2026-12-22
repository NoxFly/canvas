/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ComponentType } from "./component";

/** Called when an entity starts or stops matching a query (see `Query.observe`). */
export interface QueryObserver {
    added?(index: number): void;
    /** Also when the entity is destroyed. */
    removed?(index: number): void;
}

/**
 * The entities that have every component of `all` and none of `none`, kept up to date by the world
 * (see `world.query`), in the order they started to match. Iterate over `entities` up to `count`:
 * ```
 * const t = world.fields(Transform);
 * for (let i = 0; i < movers.count; i++) {
 *     const e = movers.entities[i];
 *     t.x[e] += 1;
 * }
 * ```
 * Entities that leave the query while a system runs (destroyed, or a component added that the query
 * excludes) stay in `entities` until it returns (`world.isAlive(e)` is already false for the destroyed
 * ones), so that the order does not change during the loop; `for…of` and `forEach` skip them.
 */
export class Query {
    public readonly all: readonly ComponentType[];
    public readonly none: readonly ComponentType[];
    readonly #isAlive: (index: number) => boolean;
    readonly #isLocked: () => boolean;
    /** Matching entities in order, with holes where some left, up to `#end`. */
    #dense: Uint32Array;
    /**
     * By entity: its position in `#dense` while it matches; -1 when it is not there; `-2 - position`
     * when it left but its hole is still at `position` (removed at the next compaction).
     */
    #sparse: Int32Array;
    #end = 0;
    #holes = 0;
    #observers: QueryObserver[] | null = null;

    /** @internal */
    public constructor(
        all: readonly ComponentType[],
        none: readonly ComponentType[],
        capacity: number,
        isAlive: (index: number) => boolean,
        isLocked: () => boolean = (): boolean => false,
    ) {
        this.all = all;
        this.none = none;
        this.#isAlive = isAlive;
        this.#isLocked = isLocked;
        this.#dense = new Uint32Array(capacity);
        this.#sparse = new Int32Array(capacity).fill(-1);
    }

    /** Number of matching entities (while a system runs, those that left during it are counted). */
    public get count(): number {
        // no compaction here: a pass over the list at each read would make a loop of
        // "destroy one, read the count" quadratic
        if (this.#isLocked()) {
            return this.#end;
        }

        return this.#end - this.#holes;
    }

    /**
     * Matching entity indices, valid up to `count` (the array is replaced when the world grows).
     * Outside a system, the first read after a removal goes over the whole list to close the gaps:
     * to remove many entities, use `forEach` rather than reading `entities` again after each one.
     */
    public get entities(): Uint32Array {
        if (this.#holes > 0) {
            this.compact();
        }

        return this.#dense;
    }

    /** Whether `index` matches. */
    public has(index: number): boolean {
        const at = this.#sparse[index] ?? -1;
        return at >= 0;
    }

    /** @internal Where a matching entity is in `entities` (read `entities` first), or -1: the order of the query. */
    public position(index: number): number {
        const at = this.#sparse[index] ?? -1;
        return at >= 0 ? at : -1;
    }

    /**
     * Calls `added` when an entity starts to match and `removed` when it stops (a component removed or added, or the
     * entity destroyed), right when it happens; returns a function that stops observing.
     */
    public observe(observer: QueryObserver): () => void {
        const list = this.#observers ?? [];
        list.push(observer);
        this.#observers = list;
        return (): void => {
            const i = list.indexOf(observer);

            if (i >= 0) {
                list.splice(i, 1);
            }
        };
    }

    /** Calls `fn` for each matching entity that is alive, in order. */
    public forEach(fn: (index: number) => void): void {
        this.#settle();
        const dense = this.#dense;

        for (let i = 0; i < this.#end; i++) {
            const e = dense[i] as number;

            if (this.#sparse[e] === i && this.#isAlive(e)) {
                fn(e);
            }
        }
    }

    /** The matching entities that are alive, in order (`for (const e of query)`). */
    public *[Symbol.iterator](): IterableIterator<number> {
        this.#settle();

        for (let i = 0; i < this.#end; i++) {
            const e = this.#dense[i] as number;

            if (this.#sparse[e] === i && this.#isAlive(e)) {
                yield e;
            }
        }
    }

    /** @internal Appends the entity; while a system runs, one that left during it gets its place back. */
    public add(index: number): void {
        const at = this.#sparse[index] ?? -1;

        if (at >= 0) {
            return;
        }

        if (at <= -2 && this.#isLocked()) {
            // the loop that runs still sees it at its place: it never left
            this.#sparse[index] = -2 - at;
            this.#holes--;
            this.#notify(index, true);
            return;
        }

        // otherwise its hole (if any) stays a hole: `#sparse` no longer points to it

        if (this.#end === this.#dense.length) {
            this.#settle();
        }

        if (this.#end === this.#dense.length) {
            // holes kept while a system runs: room beyond the world's capacity
            this.#resizeDense(this.#dense.length * 2);
        }

        this.#sparse[index] = this.#end;
        this.#dense[this.#end++] = index;
        this.#notify(index, true);
    }

    /** @internal Leaves a hole, removed in one pass before the next read: the order is kept. */
    public delete(index: number): void {
        const at = this.#sparse[index] ?? -1;

        if (at < 0) {
            return;
        }

        this.#sparse[index] = -2 - at;
        this.#holes++;
        this.#notify(index, false);
    }

    /** @internal */
    public clear(): void {
        this.#end = 0;
        this.#holes = 0;
        this.#sparse.fill(-1);
    }

    /** @internal */
    public grow(capacity: number): void {
        if (this.#dense.length < capacity) {
            this.#resizeDense(capacity);
        }

        const sparse = new Int32Array(capacity).fill(-1);
        sparse.set(this.#sparse);
        this.#sparse = sparse;
    }

    /** @internal The matching entities in their order: a copy (snapshots). */
    public order(): Uint32Array {
        this.compact();
        return this.#dense.slice(0, this.#end);
    }

    /**
     * @internal Sets the matching entities and their order at once (a restored snapshot); the observers are told of the
     * entities that left and of those that came.
     */
    public reorder(order: ArrayLike<number>): void {
        const before = this.#observers ? this.#members() : null;

        if (this.#dense.length < order.length) {
            this.#dense = new Uint32Array(order.length);
        }

        this.#sparse.fill(-1);

        for (let i = 0; i < order.length; i++) {
            const e = order[i] as number;
            this.#dense[i] = e;
            this.#sparse[e] = i;
        }

        this.#end = order.length;
        this.#holes = 0;

        if (!before) {
            return;
        }

        for (const e of before) {
            if (!this.has(e)) {
                this.#notify(e, false);
            }
        }

        const kept = new Set(before);

        for (let i = 0; i < order.length; i++) {
            const e = order[i] as number;

            if (!kept.has(e)) {
                this.#notify(e, true);
            }
        }
    }

    /** @internal Removes the holes, in one stable pass, unless a system is running. */
    public compact(): void {
        if (this.#holes === 0 || this.#isLocked()) {
            return;
        }

        const dense = this.#dense;
        const sparse = this.#sparse;
        let kept = 0;

        for (let i = 0; i < this.#end; i++) {
            const e = dense[i] as number;
            const at = sparse[e] as number;

            if (at === i) {
                sparse[e] = kept;
                dense[kept++] = e;
            } else if (at === -2 - i) {
                sparse[e] = -1;
            }

            // otherwise a hole of an entity that came back further on: dropped
        }

        this.#end = kept;
        this.#holes = 0;
    }

    #notify(index: number, added: boolean): void {
        const observers = this.#observers;

        if (!observers) {
            return;
        }

        for (const observer of observers.slice()) {
            if (added) {
                observer.added?.(index);
            } else {
                observer.removed?.(index);
            }
        }
    }

    /** The members, alive or not: while a snapshot is restored, the world's states may already be the new ones. */
    #members(): number[] {
        const members: number[] = [];

        for (let i = 0; i < this.#end; i++) {
            const e = this.#dense[i] as number;

            if (this.#sparse[e] === i) {
                members.push(e);
            }
        }

        return members;
    }

    #settle(): void {
        if (this.#holes > 0) {
            this.compact();
        }
    }

    #resizeDense(length: number): void {
        const dense = new Uint32Array(length);
        dense.set(this.#dense.subarray(0, this.#end));
        this.#dense = dense;
    }
}
