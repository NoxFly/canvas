/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { MAX_POINTS } from "./solver";

/** What a step leaves for the next one (warm starting, events): a structured-cloneable copy. */
export interface ContactsState {
    count: number;
    a: Uint32Array;
    b: Uint32Array;
    /** Missing in the snapshots made before the chains: 0 everywhere. */
    part?: Uint32Array;
    flags?: Uint8Array;
    nx: Float64Array;
    ny: Float64Array;
    depth: Float64Array;
    px: Float64Array;
    py: Float64Array;
    sensor: Uint8Array;
    points: Uint8Array;
    id: Uint16Array;
    normalImpulse: Float64Array;
    tangentImpulse: Float64Array;
    normalTotal: Float64Array;
    tangentTotal: Float64Array;
    normalPeak: Float64Array;
    strongest: Uint8Array;
    approach: Float64Array;
}

/** Arrays of one number per pair. */
const PAIR_FIELDS = [
    "a",
    "b",
    "part",
    "flags",
    "ia",
    "ib",
    "nx",
    "ny",
    "depth",
    "px",
    "py",
    "sensor",
    "points",
    "before",
    "after",
    "normalTotal",
    "tangentTotal",
    "normalPeak",
    "strongest",
    "approach",
];
/** Arrays of one number per manifold point (`MAX_POINTS` per pair). */
const POINT_FIELDS = ["id", "x", "y", "separation", "normalImpulse", "tangentImpulse"];
const SAVED = [
    "a",
    "b",
    "part",
    "flags",
    "nx",
    "ny",
    "depth",
    "px",
    "py",
    "sensor",
    "points",
    "id",
    "normalImpulse",
    "tangentImpulse",
    "normalTotal",
    "tangentTotal",
    "normalPeak",
    "strongest",
    "approach",
] as const;

function pairHash(a: number, b: number, part: number): number {
    const h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(part, 0xc2b2ae3d);
    const mixed = h ^ (h >>> 15);
    return mixed >>> 0;
}

/**
 * @internal Contacts of a step, as typed arrays, with an open-addressing table from a pair of entities to its
 * contact: the pairs are found again from step to step without allocating. A contact is a manifold of one or two
 * points: point `i` of contact `k` is at `k * MAX_POINTS + i` in the point arrays. A pair of a chain has one
 * contact per segment it touches: its key holds the segment (`part`).
 */
export class Contacts {
    public count = 0;
    /** Contact index + 1 by hash of the pair, 0 when empty; its length is a power of 2. */
    #slots = new Int32Array(128);
    public a = new Uint32Array(64);
    public b = new Uint32Array(64);
    /** The segment of a chain the contact is with, plus 1; 0 for any other shape. */
    public part = new Uint32Array(64);
    /** What the colliders of the pair ask for (one-way, hooks, surface speed, chain): bits of the engine. */
    public flags = new Uint8Array(64);
    /** Dense indices of a and b in the collider list of the step. */
    public ia = new Uint32Array(64);
    public ib = new Uint32Array(64);
    /** Normal of the manifold, from a to b. */
    public nx = new Float64Array(64);
    public ny = new Float64Array(64);
    /** Deepest penetration of the points (negative: still apart), and the deepest point. */
    public depth = new Float64Array(64);
    public px = new Float64Array(64);
    public py = new Float64Array(64);
    public sensor = new Uint8Array(64);
    /** Points of the manifold: 1 or 2. */
    public points = new Uint8Array(64);
    /** The same pair's contact in the previous step, or -1. */
    public before = new Int32Array(64);
    /** The same pair's contact in the next step, or -1. */
    public after = new Int32Array(64);
    /** Feature key of each point (the edges or vertices that made it): warm starting follows it from step to step. */
    public id = new Uint16Array(64 * MAX_POINTS);
    /** World position of each point, halfway between the two surfaces, and its separation. */
    public x = new Float64Array(64 * MAX_POINTS);
    public y = new Float64Array(64 * MAX_POINTS);
    public separation = new Float64Array(64 * MAX_POINTS);
    /** Impulses accumulated by each point during the step. */
    public normalImpulse = new Float64Array(64 * MAX_POINTS);
    public tangentImpulse = new Float64Array(64 * MAX_POINTS);
    /**
     * What the manifold passed during the step, for the game (`EntityContact`, `ContactView`, `contactImpulse`): the
     * normal and tangent impulses summed over its points and substeps, the largest a point applied in a substep, the
     * point that passed the most, and the fastest approach of its points before the step. 0 for a sensor.
     */
    public normalTotal = new Float64Array(64);
    public tangentTotal = new Float64Array(64);
    public normalPeak = new Float64Array(64);
    public strongest = new Uint8Array(64);
    public approach = new Float64Array(64);

    public clear(): void {
        this.#slots.fill(0);
        this.count = 0;
    }

    /** A copy of the contacts. */
    public save(): ContactsState {
        const n = this.count;
        const state = { count: n } as Record<string, unknown>;

        for (const name of SAVED) {
            const length = POINT_FIELDS.includes(name) ? n * MAX_POINTS : n;
            state[name] = this[name].slice(0, length);
        }

        return state as unknown as ContactsState;
    }

    /** Takes the contacts of a copy made by `save()`. */
    public load(state: ContactsState): void {
        this.clear();

        for (let k = 0; k < state.count; k++) {
            this.add(state.a[k] as number, state.b[k] as number, state.part?.[k] ?? 0);
        }

        for (const name of SAVED) {
            const saved = state[name];

            if (saved) {
                (this[name] as Float64Array).set(saved);
            }
        }
    }

    /** A new contact for the pair (a, b) and the segment `part` of a chain (0: none), which must not have one yet. */
    public add(a: number, b: number, part = 0): number {
        if (this.count === this.a.length) {
            this.#grow(this.a.length * 2);
        }

        const k = this.count++;
        this.a[k] = a;
        this.b[k] = b;
        this.part[k] = part;
        this.flags[k] = 0;

        if (this.count * 2 > this.#slots.length) {
            this.#rehash(this.#slots.length * 2);
        } else {
            this.#insert(k);
        }

        return k;
    }

    /** The contact of the pair (a, b) and the segment `part` of a chain (0: none), or -1. */
    public find(a: number, b: number, part = 0): number {
        const slots = this.#slots;
        const mask = slots.length - 1;

        for (let h = pairHash(a, b, part) & mask; ; h = (h + 1) & mask) {
            const s = slots[h] as number;

            if (s === 0) {
                return -1;
            }

            if (this.a[s - 1] === a && this.b[s - 1] === b && this.part[s - 1] === part) {
                return s - 1;
            }
        }
    }

    #insert(k: number): void {
        const slots = this.#slots;
        const mask = slots.length - 1;
        let h = pairHash(this.a[k] as number, this.b[k] as number, this.part[k] as number) & mask;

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

        const resize = (name: string, length: number): void => {
            const old = self[name] as Float64Array;
            const next = new (old.constructor as new (n: number) => Float64Array)(length);
            next.set(old);
            self[name] = next;
        };

        for (const name of PAIR_FIELDS) {
            resize(name, size);
        }

        for (const name of POINT_FIELDS) {
            resize(name, size * MAX_POINTS);
        }
    }
}
