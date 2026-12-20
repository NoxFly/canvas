/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** What a step leaves for the next one (warm starting, events): a structured-cloneable copy. */
export interface ContactsState {
    count: number;
    a: Uint32Array;
    b: Uint32Array;
    nx: Float64Array;
    ny: Float64Array;
    depth: Float64Array;
    px: Float64Array;
    py: Float64Array;
    sensor: Uint8Array;
    normalImpulse: Float64Array;
    tangentImpulse: Float64Array;
}

const SAVED = ["a", "b", "nx", "ny", "depth", "px", "py", "sensor", "normalImpulse", "tangentImpulse"] as const;

function pairHash(a: number, b: number): number {
    const h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77);
    const mixed = h ^ (h >>> 15);
    return mixed >>> 0;
}

/**
 * @internal Contacts of a step, as typed arrays, with an open-addressing table from a pair of entities to its
 * contact: the pairs are found again from step to step without allocating.
 */
export class Contacts {
    public count = 0;
    /** Contact index + 1 by hash of the pair, 0 when empty; its length is a power of 2. */
    #slots = new Int32Array(128);
    public a = new Uint32Array(64);
    public b = new Uint32Array(64);
    /** Dense indices of a and b in the collider list of the step. */
    public ia = new Uint32Array(64);
    public ib = new Uint32Array(64);
    public nx = new Float64Array(64);
    public ny = new Float64Array(64);
    public depth = new Float64Array(64);
    public px = new Float64Array(64);
    public py = new Float64Array(64);
    /** Position of b relative to a when detected: the separation is updated as the bodies move. */
    public rx = new Float64Array(64);
    public ry = new Float64Array(64);
    public sensor = new Uint8Array(64);
    public normalImpulse = new Float64Array(64);
    public tangentImpulse = new Float64Array(64);
    /** The same pair's contact in the previous step, or -1. */
    public before = new Int32Array(64);
    /** The same pair's contact in the next step, or -1. */
    public after = new Int32Array(64);

    public clear(): void {
        this.#slots.fill(0);
        this.count = 0;
    }

    /** A copy of the contacts. */
    public save(): ContactsState {
        const n = this.count;
        const state = { count: n } as Record<string, unknown>;

        for (const name of SAVED) {
            state[name] = this[name].slice(0, n);
        }

        return state as unknown as ContactsState;
    }

    /** Takes the contacts of a copy made by `save()`. */
    public load(state: ContactsState): void {
        this.clear();

        for (let k = 0; k < state.count; k++) {
            this.add(state.a[k] as number, state.b[k] as number);
        }

        for (const name of SAVED) {
            (this[name] as Float64Array).set(state[name] as Float64Array);
        }
    }

    /** A new contact for the pair (a, b), which must not have one yet. */
    public add(a: number, b: number): number {
        if (this.count === this.a.length) {
            this.#grow(this.a.length * 2);
        }

        const k = this.count++;
        this.a[k] = a;
        this.b[k] = b;

        if (this.count * 2 > this.#slots.length) {
            this.#rehash(this.#slots.length * 2);
        } else {
            this.#insert(k);
        }

        return k;
    }

    /** The contact of the pair (a, b), or -1. */
    public find(a: number, b: number): number {
        const slots = this.#slots;
        const mask = slots.length - 1;

        for (let h = pairHash(a, b) & mask; ; h = (h + 1) & mask) {
            const s = slots[h] as number;

            if (s === 0) {
                return -1;
            }

            if (this.a[s - 1] === a && this.b[s - 1] === b) {
                return s - 1;
            }
        }
    }

    #insert(k: number): void {
        const slots = this.#slots;
        const mask = slots.length - 1;
        let h = pairHash(this.a[k] as number, this.b[k] as number) & mask;

        while (slots[h] !== 0) {
            h = (h + 1) & mask;
        }

        slots[h] = k + 1;
    }

    #rehash(size: number): void {
        this.#slots = new Int32Array(size);

        for (let k = 0; k < this.count; k++) {
            this.#insert(k);
        }
    }

    #grow(size: number): void {
        const self = this as unknown as Record<string, Float64Array | Uint32Array | Uint8Array>;

        for (const name of [
            "a",
            "b",
            "ia",
            "ib",
            "nx",
            "ny",
            "depth",
            "px",
            "py",
            "rx",
            "ry",
            "sensor",
            "normalImpulse",
            "tangentImpulse",
            "before",
            "after",
        ]) {
            const old = self[name] as Float64Array;
            const next = new (old.constructor as new (n: number) => Float64Array)(size);
            next.set(old);
            self[name] = next;
        }
    }
}
