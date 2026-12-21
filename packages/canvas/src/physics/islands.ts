/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * @internal The islands of the built-in engine: the dynamic bodies that touch, through contacts (and joints), form an
 * island. They are found again at each step by a union-find over the contacts of the step, sleeping pairs included:
 * an island sleeps whole, once each of its bodies has rested for `sleepTime`, and wakes whole when one of its bodies
 * is woken (a body awake touches it, the game moves it). Sleeping alone, a body of a pile would be held up by
 * neighbours still solved, and the pile would creep.
 */
export class Islands {
    /** Parent of each body record; a root is its own parent. */
    public parent = new Int32Array(64);
    /** Body records joined at the last step: `parent` holds their islands until the next one. */
    public count = 0;

    /** Each of the `n` body records alone in its island. */
    public reset(n: number): void {
        if (this.parent.length < n) {
            const size = 2 ** Math.ceil(Math.log2(n));
            this.parent = new Int32Array(size);
        }

        const parent = this.parent;

        for (let r = 0; r < n; r++) {
            parent[r] = r;
        }

        this.count = n;
    }

    /** The root of the island of record `r` (path halving: the next searches are shorter). */
    public find(r: number): number {
        const parent = this.parent;
        let at = r;

        while (parent[at] !== at) {
            const up = parent[parent[at] as number] as number;
            parent[at] = up;
            at = up;
        }

        return at;
    }

    /** Joins the islands of records `a` and `b`: the lower root stays (the same islands in the same order each run). */
    public union(a: number, b: number): void {
        const rootA = this.find(a);
        const rootB = this.find(b);

        if (rootA < rootB) {
            this.parent[rootB] = rootA;
        } else if (rootB < rootA) {
            this.parent[rootA] = rootB;
        }
    }
}

/** What the sleep of the bodies keeps from step to step, in a snapshot (structured-cloneable). */
export interface RestState {
    timer: Float64Array;
    pose: Float64Array;
    known: Uint8Array;
}

/**
 * @internal What the engine keeps of each body between steps for its sleep, by entity slot: how long it has rested,
 * and where it left a sleeping body. A write of the game to that pose wakes the body (the copy that sees every write,
 * raw ones included).
 */
export class Rest {
    /** Seconds the body has been under the sleep thresholds. */
    public timer = new Float64Array(64);
    /** Where the engine put a sleeping body to rest: x, y, rotation. */
    public pose = new Float64Array(64 * 3);
    /** 1 while `pose` holds the body: put to sleep by the engine, not created asleep. */
    public known = new Uint8Array(64);

    /** Room for `capacity` entity slots. */
    public reserve(capacity: number): void {
        if (this.known.length >= capacity) {
            return;
        }

        const timer = new Float64Array(capacity);
        const pose = new Float64Array(capacity * 3);
        const known = new Uint8Array(capacity);
        timer.set(this.timer);
        pose.set(this.pose);
        known.set(this.known);
        this.timer = timer;
        this.pose = pose;
        this.known = known;
    }

    /** The body at slot `e` starts again from awake: no rest, no pose. */
    public forget(e: number): void {
        if (e < this.known.length) {
            this.timer[e] = 0;
            this.known[e] = 0;
        }
    }

    /** The body at slot `e` sleeps at (x, y, rotation). */
    public remember(e: number, x: number, y: number, rotation: number): void {
        this.pose[e * 3] = x;
        this.pose[e * 3 + 1] = y;
        this.pose[e * 3 + 2] = rotation;
        this.known[e] = 1;
    }

    public clear(): void {
        this.timer.fill(0);
        this.known.fill(0);
    }

    /** A copy of the first `capacity` slots. */
    public save(capacity: number): RestState {
        const count = Math.min(capacity, this.known.length);
        return {
            timer: this.timer.slice(0, count),
            pose: this.pose.slice(0, count * 3),
            known: this.known.slice(0, count),
        };
    }

    public load(state: RestState): void {
        this.reserve(state.known.length);
        this.clear();
        this.timer.set(state.timer);
        this.pose.set(state.pose);
        this.known.set(state.known);
    }
}
