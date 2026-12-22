/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Body, Shape, Transform } from "./builtins";
import { Local, Parent, Scale } from "./hierarchy-components";
import type { Query } from "./query";
import type { World } from "./world";

export { Local, Parent, Scale };

/** What a child takes from its parent's transform, besides its position (which always follows). Default: both. */
export interface InheritOptions {
    rotation?: boolean;
    scale?: boolean;
}

const NONE: readonly number[] = [];

/** A growing list of children per entity. */
type Children = (number[] | undefined)[];

/**
 * Parents and children of a world: the lists of children, the order in which the transforms are
 * computed, and the computation. A world without a `Parent` pays nothing. @internal
 */
export class Hierarchy {
    readonly #world: World;
    readonly #members: Query;
    readonly #children: Children = [];
    #order: number[] = [];
    #version = 0;
    #built = -1;

    public constructor(world: World) {
        this.#world = world;
        this.#members = world.query([Parent, Local, Transform]);
    }

    /** Number of entities that have a parent. */
    public get count(): number {
        return this.#members.count;
    }

    /** The parent slot of an entity, `-1` for a root. */
    public parentOf(index: number): number {
        return this.#world.has(index, Parent) ? (this.#world.fields(Parent).parent[index] as number) : -1;
    }

    public childrenOf(index: number): readonly number[] {
        return this.#children[index] ?? NONE;
    }

    // ── structure ────────────────────────────────────────────────────────

    /**
     * Gives an entity a parent (`-1` for none). With `keepWorld`, the entity stays where it is in the world;
     * without, its `Transform` (and `Scale`) are read as relative to the new parent.
     */
    public setParent(index: number, parent: number, keepWorld: boolean, inherit: InheritOptions = {}): void {
        const world = this.#world;
        const old = this.parentOf(index);

        if (parent === index) {
            throw new Error("World.setParent: an entity cannot be its own parent");
        }

        if (parent >= 0) {
            if (!world.isAlive(parent)) {
                throw new Error(`World.setParent: parent ${parent} is not alive`);
            }

            if (world.has(index, Body)) {
                throw new Error(
                    "World.setParent: an entity with a Body must stay a root (move the body, not its parts)",
                );
            }

            for (let up = parent; up >= 0; up = this.parentOf(up)) {
                if (up === index) {
                    throw new Error("World.setParent: an entity cannot become the child of its own descendant");
                }
            }
        }

        if (old === parent) {
            if (parent >= 0 && (inherit.rotation !== undefined || inherit.scale !== undefined)) {
                this.setInherit(index, inherit);
            }

            return;
        }

        const previous = old >= 0 ? world.fields(Parent) : null;
        const takesRotation = inherit.rotation ?? (previous ? previous.inheritRotation[index] === 1 : true);
        const takesScale = inherit.scale ?? (previous ? previous.inheritScale[index] === 1 : true);

        if (old >= 0) {
            this.#unlink(index, old);
        }

        this.#version++;

        if (parent < 0) {
            // Transform and Scale already hold the world values
            world.fields(Parent).parent[index] = -1;
            world.remove(index, Parent);
            world.remove(index, Local);
            return;
        }

        if (!world.has(index, Scale)) {
            world.add(index, Scale);
        }

        const t = world.fields(Transform);
        const sc = world.fields(Scale);
        let x = t.x[index] as number;
        let y = t.y[index] as number;
        let rotation = t.rotation[index] as number;
        let scaleX = sc.x[index] as number;
        let scaleY = sc.y[index] as number;

        if (keepWorld) {
            // the world values become relative to the parent
            const pt = this.#worldOf(parent);
            const dx = x - pt.x;
            const dy = y - pt.y;
            const cos = Math.cos(pt.rotation);
            const sin = Math.sin(pt.rotation);
            x = (dx * cos + dy * sin) / pt.scaleX;
            y = (-dx * sin + dy * cos) / pt.scaleY;
            rotation = (rotation - (takesRotation ? pt.rotation : 0)) * (pt.scaleX * pt.scaleY < 0 ? -1 : 1);
            scaleX /= takesScale ? pt.scaleX : 1;
            scaleY /= takesScale ? pt.scaleY : 1;
        }

        const list = this.#children[parent] ?? [];
        list.push(index);
        this.#children[parent] = list;
        world.add(index, Local, { x, y, rotation, scaleX, scaleY });
        world.add(index, Parent, {
            parent,
            inheritRotation: takesRotation ? 1 : 0,
            inheritScale: takesScale ? 1 : 0,
        });
        this.#relink(index);
        this.placeSubtree(index, !keepWorld);
    }

    /** Changes what a child takes from its parent; the child (and its descendants) are placed again. */
    public setInherit(index: number, inherit: InheritOptions): void {
        const world = this.#world;

        if (!world.has(index, Parent) || this.parentOf(index) < 0) {
            throw new Error("World.setInherit: the entity has no parent");
        }

        const p = world.fields(Parent);

        if (inherit.rotation !== undefined) {
            p.inheritRotation[index] = inherit.rotation ? 1 : 0;
        }

        if (inherit.scale !== undefined) {
            p.inheritScale[index] = inherit.scale ? 1 : 0;
        }

        this.placeSubtree(index, false);
    }

    /**
     * A change of parent made in another world (a simulation in a worker): only the lists of children follow here,
     * the values come with the columns.
     */
    public link(index: number, old: number, parent: number): void {
        if (old >= 0) {
            this.#unlink(index, old);
        }

        if (parent >= 0) {
            const list = this.#children[parent] ?? [];
            list.push(index);
            this.#children[parent] = list;
        }

        this.#version++;
    }

    /** Sets `depth` and `root` of an entity and of its descendants. */
    #relink(index: number): void {
        const world = this.#world;
        const p = world.fields(Parent);
        const above = p.parent[index] as number;
        const aboveIsChild = world.has(above, Parent);
        p.depth[index] = aboveIsChild ? (p.depth[above] as number) + 1 : 1;
        p.root[index] = aboveIsChild ? (p.root[above] as number) : above;

        for (const child of this.#children[index] ?? []) {
            this.#relink(child);
        }
    }

    #unlink(index: number, parent: number): void {
        const list = this.#children[parent];

        if (!list) {
            return;
        }

        const i = list.indexOf(index);

        if (i >= 0) {
            list.splice(i, 1);
        }
    }

    /**
     * The lists of children as one array: `parent, count, child…` for each entity that has children (snapshots: their
     * order decides in which order a destroyed parent frees the slots of its children).
     */
    public lists(): Int32Array {
        const flat: number[] = [];

        this.#children.forEach((list: number[] | undefined, parent: number): void => {
            if (list && list.length > 0) {
                flat.push(parent, list.length, ...list);
            }
        });

        return Int32Array.from(flat);
    }

    /** After a restore: the lists of children from {@link lists}, or else from the `Parent` of each member. */
    public rebuild(lists?: ArrayLike<number>): void {
        const children = this.#children;
        children.length = 0;
        this.#version++;

        if (lists) {
            let i = 0;

            while (i < lists.length) {
                const parent = lists[i] as number;
                const end = i + 2 + (lists[i + 1] as number);
                const list: number[] = [];

                for (i += 2; i < end; i++) {
                    list.push(lists[i] as number);
                }

                children[parent] = list;
            }

            return;
        }

        const parentOf = this.#world.fields(Parent).parent;

        for (const index of this.#members) {
            const parent = parentOf[index] as number;
            const list = children[parent] ?? [];
            list.push(index);
            children[parent] = list;
        }
    }

    /** Before an entity is destroyed: its children go with it, and it leaves its parent's list. */
    public onDestroy(index: number): void {
        const children = this.#children[index];

        if (children) {
            for (const child of children.slice()) {
                this.#world.destroy(child);
            }
        }
    }

    /** When the slot of an entity is freed. */
    public onRelease(index: number): void {
        const parent = this.parentOf(index);

        if (parent >= 0) {
            this.#unlink(index, parent);
        }

        this.#children[index] = undefined;
        this.#version++;
    }

    // ── transforms ───────────────────────────────────────────────────────

    /** The world transform of an entity, scale included (1 without `Scale`). */
    #worldOf(index: number): { x: number; y: number; rotation: number; scaleX: number; scaleY: number } {
        const world = this.#world;
        const t = world.fields(Transform);
        const hasScale = world.has(index, Scale);
        const sc = world.fields(Scale);
        return {
            x: t.x[index] as number,
            y: t.y[index] as number,
            rotation: t.rotation[index] as number,
            scaleX: hasScale ? (sc.x[index] as number) : 1,
            scaleY: hasScale ? (sc.y[index] as number) : 1,
        };
    }

    /**
     * Computes the world transform of a child from its parent's and its `Local`. With `snap`, the previous
     * transform follows: a jump, not a motion.
     */
    public place(index: number, snap: boolean): void {
        const world = this.#world;
        const p = world.fields(Parent);
        const above = p.parent[index] as number;
        const t = world.fields(Transform);
        const local = world.fields(Local);
        const sc = world.fields(Scale);
        const aboveIsChild = world.has(above, Parent);
        const hasScale = world.has(above, Scale);
        const sx = hasScale ? (sc.x[above] as number) : 1;
        const sy = hasScale ? (sc.y[above] as number) : 1;
        const rotation = t.rotation[above] as number;
        const cos = Math.cos(rotation);
        const sin = Math.sin(rotation);
        const lx = (local.x[index] as number) * sx;
        const ly = (local.y[index] as number) * sy;

        t.x[index] = (t.x[above] as number) + lx * cos - ly * sin;
        t.y[index] = (t.y[above] as number) + lx * sin + ly * cos;
        const takesRotation = p.inheritRotation[index] === 1;
        const takesScale = p.inheritScale[index] === 1;
        // under a mirrored parent (a negative scale on one axis only) the turns are mirrored too: a limb that swings forward
        // in its own space swings forward in the world, whichever way the actor faces
        t.rotation[index] = (takesRotation ? rotation : 0) + (local.rotation[index] as number) * (sx * sy < 0 ? -1 : 1);
        sc.x[index] = (takesScale ? sx : 1) * (local.scaleX[index] as number);
        sc.y[index] = (takesScale ? sy : 1) * (local.scaleY[index] as number);
        const own = world.has(index, Shape) ? (world.fields(Shape).layer[index] as number) : 0;
        p.layer[index] = (aboveIsChild ? (p.layer[above] as number) : 0) + own;

        if (snap) {
            t.prevX[index] = t.x[index] as number;
            t.prevY[index] = t.y[index] as number;
            t.prevRotation[index] = t.rotation[index] as number;
        }
    }

    /** Computes the transforms of the descendants of an entity (parents first). */
    public placeChildren(index: number, snap: boolean): void {
        for (const child of this.#children[index] ?? []) {
            this.place(child, snap);
            this.placeChildren(child, snap);
        }
    }

    /** Computes the transform of an entity that has a parent, then its descendants'. */
    public placeSubtree(index: number, snap: boolean): void {
        if (this.#world.has(index, Parent)) {
            this.place(index, snap);
        }

        this.placeChildren(index, snap);
    }

    /**
     * Moves a child to a position, rotation or scale given in the world: they become relative to its parent
     * (`NaN` keeps a value).
     */
    public moveWorld(index: number, x: number, y: number, rotation: number, snap: boolean): void {
        const world = this.#world;
        const above = this.parentOf(index);

        if (above < 0) {
            return;
        }

        const pt = this.#worldOf(above);
        const local = world.fields(Local);
        const t = world.fields(Transform);
        const wx = Number.isNaN(x) ? (t.x[index] as number) : x;
        const wy = Number.isNaN(y) ? (t.y[index] as number) : y;
        const dx = wx - pt.x;
        const dy = wy - pt.y;
        const cos = Math.cos(pt.rotation);
        const sin = Math.sin(pt.rotation);
        local.x[index] = (dx * cos + dy * sin) / pt.scaleX;
        local.y[index] = (-dx * sin + dy * cos) / pt.scaleY;

        if (!Number.isNaN(rotation)) {
            const turn = rotation - (world.fields(Parent).inheritRotation[index] === 1 ? pt.rotation : 0);
            local.rotation[index] = pt.scaleX * pt.scaleY < 0 ? -turn : turn;
        }

        this.placeSubtree(index, snap);
    }

    /** Sets the scale of a child as given in the world (`NaN` keeps a value). */
    public scaleWorld(index: number, x: number, y: number): void {
        const above = this.parentOf(index);

        if (above < 0) {
            return;
        }

        const pt = this.#worldOf(above);
        const local = this.#world.fields(Local);
        const takesScale = this.#world.fields(Parent).inheritScale[index] === 1;

        if (!Number.isNaN(x)) {
            local.scaleX[index] = x / (takesScale ? pt.scaleX : 1);
        }

        if (!Number.isNaN(y)) {
            local.scaleY[index] = y / (takesScale ? pt.scaleY : 1);
        }

        this.placeSubtree(index, false);
    }

    /** The system: computes every child's transform, parents before children. Runs at the end of each step. */
    public update(): void {
        const members = this.#members;

        if (members.count === 0) {
            return;
        }

        if (this.#built !== this.#version || this.#order.length !== members.count) {
            this.#buildOrder();
        }

        const world = this.#world;
        const parent = world.fields(Parent).parent;

        for (const index of this.#order) {
            if (world.isAlive(index) && (parent[index] as number) >= 0) {
                this.place(index, false);
            }
        }
    }

    #buildOrder(): void {
        const members = this.#members;
        const depth = this.#world.fields(Parent).depth;
        const list: number[] = [];

        for (let i = 0; i < members.count; i++) {
            list.push(members.entities[i] as number);
        }

        list.sort((a, b) => (depth[a] as number) - (depth[b] as number));
        this.#order = list;
        this.#built = this.#version;
    }
}
