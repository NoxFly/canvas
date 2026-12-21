/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import { AabbTree } from "../core/spatial/aabb-tree";
import { Body, BodyType, Collider, ColliderKind, Transform } from "./builtins";
import {
    type ConvexOutline,
    chainSegment,
    chainSegmentCount,
    colliderOutline,
    createOutline,
    outlineAabb,
} from "./collider-geometry";
import type { Columns } from "./component";
import { type ColliderFrame, colliderBody } from "./mass";
import type { Query } from "./query";
import type { World } from "./world";

/** Where a collider is: in no tree (no body carries it), with the still ones, with the moving ones. */
const OUT = 0;
const STILL = 1;
const MOVING = 2;
/** An item of the trees: `entity × PARTS + part + 1`, the part being the segment of a chain, -1 for a whole shape. */
const PARTS = 2 ** 20;
/** What a still collider is compared on, to see a write of the game: its pose, then the fields of its shape. */
const SNAP = 11;
/** The fat margin of a moving collider: a fifth of its size, plus 2 units, 16 at most. */
const MARGIN_SHARE = 0.2;
const MARGIN_BASE = 2;
const MARGIN_MOST = 16;

/** The entity of an item of the trees. */
export function itemEntity(item: number): number {
    return Math.floor(item / PARTS);
}

/** The segment of a chain of an item of the trees, -1 for a whole shape. */
export function itemPart(item: number): number {
    return item - itemEntity(item) * PARTS - 1;
}

/**
 * @internal The colliders of a query in two dynamic AABB trees: the still ones (on a static body, or on a sleeping
 * dynamic one, compared at each `sync` to see the writes of the game) and the moving ones (fat boxes, refreshed by a
 * full `sync`). A chain has one leaf per segment, and its placed points are kept (`outline`). A collider that no body
 * carries is in neither. The engine reads the still tree at each step; the queries read both.
 */
export class ColliderTree {
    public readonly still = new AabbTree<number>();
    public readonly moving = new AabbTree<number>();
    readonly #world: World;
    readonly #colliders: Query;
    readonly #t: Columns<typeof Transform.schema>;
    readonly #b: Columns<typeof Body.schema>;
    readonly #c: Columns<typeof Collider.schema>;
    readonly #undo: () => void;
    /** By entity slot: `OUT`, `STILL` or `MOVING`; its leaf (a whole shape); what its shape was. */
    #state = new Uint8Array(0);
    #proxy = new Int32Array(0);
    #snap = new Float64Array(0);
    #points: (Float64Array | undefined)[] = [];
    /** The leaves of the segments of each chain, and its points placed in the world. */
    readonly #segments = new Map<number, number[]>();
    readonly #outlines = new Map<number, ConvexOutline>();
    readonly #outline = createOutline();
    readonly #segment = createOutline();
    readonly #box = new Rect();
    readonly #frame: ColliderFrame = { x: 0, y: 0, rotation: 0 };
    /** The moving boxes may be out of date: a step, a collider added since the last full `sync`. */
    #stale = true;
    #stepCount = -1;

    public constructor(world: World, colliders: Query) {
        this.#world = world;
        this.#colliders = colliders;
        this.#t = world.fields(Transform);
        this.#b = world.fields(Body);
        this.#c = world.fields(Collider);
        this.#undo = colliders.observe({
            added: (): void => {
                this.#stale = true;
            },
            removed: (e: number): void => this.#drop(e),
        });
    }

    /** Stops following the colliders. */
    public destroy(): void {
        this.#undo();
        this.still.clear();
        this.moving.clear();
    }

    /** The world moved (an engine step): the moving boxes are checked again before the next query. */
    public touch(): void {
        this.#stale = true;
    }

    /** Whether collider `e` is in the still tree. */
    public isStill(e: number): boolean {
        return this.#state[e] === STILL;
    }

    /** The placed points of a chain collider (as of the last `sync`), `null` for another collider. */
    public outline(e: number): ConvexOutline | null {
        return this.#outlines.get(e) ?? null;
    }

    /** Before a query: a full `sync` when the world moved since the last one. */
    public refresh(): void {
        if (this.#stale || this.#stepCount !== this.#world.stepCount) {
            this.sync(true);
        }
    }

    /**
     * Brings the trees up to date: colliders in and out, between the trees when their body sleeps, wakes or changes
     * its type, and still colliders the game moved or changed (compared field by field). `full`: the moving boxes too.
     */
    public sync(full: boolean): void {
        this.#reserve(this.#world.capacity);
        const world = this.#world;
        const list = this.#colliders.entities;
        const n = this.#colliders.count;
        // the arrays at hand: a large level has thousands of still colliders to look at, at each step
        const states = this.#state;
        const snap = this.#snap;
        const x = this.#t.x;
        const y = this.#t.y;
        const rotation = this.#t.rotation;
        const type = this.#b.type;
        const sleeping = this.#b.sleeping;
        const c = this.#c;
        const kind = c.kind;
        const width = c.width;
        const height = c.height;
        const radius = c.radius;
        const offsetX = c.offsetX;
        const offsetY = c.offsetY;
        const angle = c.angle;
        const loop = c.loop;
        const points = c.points;
        const kept = this.#points;

        for (let i = 0; i < n; i++) {
            const e = list[i] as number;

            if (!world.isAlive(e)) {
                continue;
            }

            let state: number;

            if (world.has(e, Body)) {
                const still = type[e] === BodyType.Static || (type[e] === BodyType.Dynamic && sleeping[e] === 1);
                state = still ? STILL : MOVING;
            } else {
                state = colliderBody(world, e, this.#frame) >= 0 ? MOVING : OUT;
            }

            if (state !== states[e]) {
                this.#drop(e);
                this.#add(e, state);
                continue;
            }

            if (state === STILL) {
                const at = e * SNAP;
                const moved = x[e] !== snap[at] || y[e] !== snap[at + 1] || rotation[e] !== snap[at + 2];
                const changed =
                    kind[e] !== snap[at + 3]
                    || width[e] !== snap[at + 4]
                    || height[e] !== snap[at + 5]
                    || radius[e] !== snap[at + 6]
                    || offsetX[e] !== snap[at + 7]
                    || offsetY[e] !== snap[at + 8]
                    || angle[e] !== snap[at + 9]
                    || loop[e] !== snap[at + 10]
                    || points[e] !== kept[e];

                if (moved || changed) {
                    this.#drop(e);
                    this.#add(e, STILL);
                }
            } else if (state === MOVING && full) {
                this.#follow(e);
            }
        }

        if (full) {
            this.#stale = false;
            this.#stepCount = world.stepCount;
        }
    }

    /** Puts collider `e` in a tree, its shape as it is now (and remembered, for a still one). */
    #add(e: number, state: number): void {
        this.#state[e] = state;

        if (state === OUT) {
            return;
        }

        const tree = state === STILL ? this.still : this.moving;
        const outline = this.#place(e);
        const segments = chainSegmentCount(outline);
        this.#remember(e);

        if (segments === 0) {
            const box = outlineAabb(outline, this.#box);
            this.#proxy[e] = tree.insert(box, e * PARTS, this.#margin(state, box));
            return;
        }

        const leaves: number[] = [];

        for (let i = 0; i < segments; i++) {
            const box = outlineAabb(chainSegment(outline, i, this.#segment), this.#box);
            leaves.push(tree.insert(box, e * PARTS + i + 1, this.#margin(state, box)));
        }

        this.#segments.set(e, leaves);
    }

    /** Takes collider `e` out of its tree. */
    #drop(e: number): void {
        const state = this.#state[e];

        if (state === undefined || state === OUT) {
            return;
        }

        const tree = state === STILL ? this.still : this.moving;
        const leaves = this.#segments.get(e);

        if (leaves) {
            for (const leaf of leaves) {
                tree.remove(leaf);
            }

            this.#segments.delete(e);
            this.#outlines.delete(e);
        } else {
            tree.remove(this.#proxy[e] as number);
        }

        this.#state[e] = OUT;
        this.#proxy[e] = -1;
    }

    /** A moving collider: its leaves follow its shape (in again when out of their fat box, or when its shape changed). */
    #follow(e: number): void {
        if (this.#changedShape(e)) {
            this.#drop(e);
            this.#add(e, MOVING);
            return;
        }

        const outline = this.#place(e);
        const leaves = this.#segments.get(e);

        if (!leaves) {
            const box = outlineAabb(outline, this.#box);
            this.moving.move(this.#proxy[e] as number, box, this.#margin(MOVING, box));
            return;
        }

        for (let i = 0; i < leaves.length; i++) {
            const box = outlineAabb(chainSegment(outline, i, this.#segment), this.#box);
            this.moving.move(leaves[i] as number, box, this.#margin(MOVING, box));
        }
    }

    /** The outline of collider `e` in the world: kept for a chain (the queries read it), a scratch one otherwise. */
    #place(e: number): ConvexOutline {
        if (this.#c.kind[e] !== ColliderKind.Chain) {
            return colliderOutline(this.#world, e, this.#outline);
        }

        let kept = this.#outlines.get(e);

        if (!kept) {
            kept = createOutline();
            this.#outlines.set(e, kept);
        }

        return colliderOutline(this.#world, e, kept);
    }

    #margin(state: number, box: Rect): number {
        if (state === STILL) {
            return 0;
        }

        const size = Math.max(box.width, box.height);
        return Math.min(MARGIN_BASE + MARGIN_SHARE * size, MARGIN_MOST);
    }

    /** Remembers the pose and the shape of collider `e`. */
    #remember(e: number): void {
        const t = this.#t;
        const c = this.#c;
        const s = this.#snap;
        const at = e * SNAP;
        s[at] = t.x[e] as number;
        s[at + 1] = t.y[e] as number;
        s[at + 2] = t.rotation[e] as number;
        s[at + 3] = c.kind[e] as number;
        s[at + 4] = c.width[e] as number;
        s[at + 5] = c.height[e] as number;
        s[at + 6] = c.radius[e] as number;
        s[at + 7] = c.offsetX[e] as number;
        s[at + 8] = c.offsetY[e] as number;
        s[at + 9] = c.angle[e] as number;
        s[at + 10] = c.loop[e] as number;
        this.#points[e] = c.points[e];
    }

    /** Whether the shape of a collider changed since it went in. */
    #changedShape(e: number): boolean {
        const c = this.#c;
        const s = this.#snap;
        const at = e * SNAP;
        return (
            c.kind[e] !== s[at + 3]
            || c.width[e] !== s[at + 4]
            || c.height[e] !== s[at + 5]
            || c.radius[e] !== s[at + 6]
            || c.offsetX[e] !== s[at + 7]
            || c.offsetY[e] !== s[at + 8]
            || c.angle[e] !== s[at + 9]
            || c.loop[e] !== s[at + 10]
            || c.points[e] !== this.#points[e]
        );
    }

    #reserve(capacity: number): void {
        if (this.#state.length >= capacity) {
            return;
        }

        const state = new Uint8Array(capacity);
        state.set(this.#state);
        this.#state = state;
        const proxy = new Int32Array(capacity).fill(-1);
        proxy.set(this.#proxy);
        this.#proxy = proxy;
        const snap = new Float64Array(capacity * SNAP);
        snap.set(this.#snap);
        this.#snap = snap;
    }
}
