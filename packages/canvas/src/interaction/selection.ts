/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Graphics } from "../render/graphics";
import type { Camera } from "../sketch/camera";
import type { Input, SketchDragEvent, SketchPointerEvent } from "../sketch/input";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import { Shape, Transform } from "../world/builtins";
import type { Entity } from "../world/entity";
import { Parent } from "../world/hierarchy";
import type { World } from "../world/world";
import { boundsOf } from "./bounds";
import { pickAll } from "./pick";

/** How a moved selection sticks to a grid and to the other entities. */
export interface SnapOptions {
    /** Cell size of the grid in world units: the position of the entity under the pointer lands on its lines. */
    grid?: number;
    /** Aligns the edges and the center of the selection with those of the other entities. Default `false`. */
    entities?: boolean;
    /** How close, in screen pixels, a line must be to attract. Default 8. */
    distance?: number;
}

/** Settings of {@link selection}. */
export interface SelectionOptions {
    /** Plugin name, unique within a sketch. Default `"selection"`. */
    name?: string;
    /** What can be selected (a ground that must stay put, a background): receives the entity, which is an actor, not a part. */
    filter?: (entity: Entity) => boolean;
    /** Selects the part under the pointer instead of its actor. Default `false`. */
    parts?: boolean;
    /** A press on an entity then a drag moves the selection. Default `true`. */
    move?: boolean;
    /** A drag on empty space draws a rectangle that selects what it touches. Default `true`. */
    marquee?: boolean;
    snap?: SnapOptions | false;
    /** Color of the outline and of the rectangle. Default `"#4dabf7"`. */
    color?: string;
}

export type SelectionEventType = "change" | "move";

/** What a `"move"` event adds: where the moved entities were when the drag began (an undoable move, see `history.track`). */
export interface SelectionMove {
    /** The position of each moved entity before the drag. */
    readonly from: ReadonlyMap<Entity, Vec2Like>;
}

/** Gets the selection; a `"move"` listener also gets {@link SelectionMove}. */
export type SelectionListener = (selected: readonly Entity[], move?: SelectionMove) => void;

/** A press, from the button going down until the click or the end of the drag. */
interface Press {
    hit: Entity | null;
    additive: boolean;
    wasSelected: boolean;
    camera: Camera;
    /** Where it began: canvas pixels, and the world. */
    sx: number;
    sy: number;
    wx: number;
    wy: number;
    mode: "none" | "move" | "marquee";
    /** Positions of the selection when the move began. */
    starts: Map<Entity, { x: number; y: number }>;
    /** Box of the selection when the move began. */
    box: Rect | null;
    /** Boxes of what the selection can stick to. */
    others: Rect[];
    /** The selection before the rectangle began (kept with Shift). */
    before: Entity[];
    /** What the rectangle can reach, with the world box of each. */
    reach: { entity: Entity; box: Rect }[];
    /** The corner opposite to the press, in canvas pixels. */
    px: number;
    py: number;
}

/** The topmost ancestor: the actor that a part belongs to. */
function rootOf(entity: Entity): Entity {
    let e = entity;

    for (let up = e.parent; up; up = e.parent) {
        e = up;
    }

    return e;
}

/**
 * Selecting and moving entities with the mouse, the way an editor does: a click selects one, Shift adds or removes, a drag on
 * empty space draws a rectangle that selects what it touches, and a drag on a selected entity moves the whole selection, sticking to
 * a grid and to the other entities. The selection is outlined, and its entities move by `x` and `y` (no gizmo: no rotation or scale
 * handles). It is a plugin of the sketch; it needs no other: it reads the pointer itself.
 * ```
 * const sel = selection(world, { snap: { grid: 16, entities: true } });
 * createSketch({ plugins: [world, sel] });
 * sel.on("change", list => console.log(list.length));
 * ```
 */
export class Selection implements Plugin {
    public readonly name: string;
    public readonly world: World;
    public snap: SnapOptions | false;
    public color: string;

    readonly #options: SelectionOptions;
    readonly #selected: Entity[] = [];
    readonly #listeners = new Map<SelectionEventType, Set<SelectionListener>>();
    /** Lines drawn while a move sticks to something: the value, on the X axis or the Y axis. */
    readonly #guides: { axis: "x" | "y"; value: number }[] = [];
    #press: Press | null = null;
    #marquee: Rect | null = null;
    #input: Input | null = null;

    public constructor(world: World, options: SelectionOptions = {}) {
        this.world = world;
        this.name = options.name ?? "selection";
        this.snap = options.snap ?? false;
        this.color = options.color ?? "#4dabf7";
        this.#options = options;
    }

    /** The selected entities, in the order they were selected. */
    public get selected(): readonly Entity[] {
        return this.#selected;
    }

    public has(entity: Entity): boolean {
        return this.#selected.includes(entity);
    }

    /** Selects entities (`add`: keeps the current selection). */
    public select(entities: Entity | readonly Entity[], options: { add?: boolean } = {}): void {
        const list = Array.isArray(entities) ? (entities as readonly Entity[]) : [entities as Entity];
        const next = options.add ? [...this.#selected] : [];

        for (const entity of list) {
            if (entity.alive && !next.includes(entity)) {
                next.push(entity);
            }
        }

        this.#replace(next);
    }

    public deselect(entity: Entity): void {
        this.#replace(this.#selected.filter(e => e !== entity));
    }

    public clear(): void {
        this.#replace([]);
    }

    /**
     * Listens to `"change"` (the selection is not the same) or `"move"` (a drag moved it, with where each entity began:
     * `from`); returns the function that removes the listener.
     */
    public on(type: "move", listener: (selected: readonly Entity[], move: SelectionMove) => void): () => void;
    public on(type: SelectionEventType, listener: SelectionListener): () => void;
    public on(
        type: SelectionEventType,
        listener: (selected: readonly Entity[], move: SelectionMove) => void,
    ): () => void {
        // a "move" listener is only called with its move
        const stored = listener as SelectionListener;
        const set = this.#listeners.get(type) ?? new Set();
        set.add(stored);
        this.#listeners.set(type, set);
        return (): boolean => set.delete(stored);
    }

    #emit(type: SelectionEventType, move?: SelectionMove): void {
        for (const listener of [...(this.#listeners.get(type) ?? [])]) {
            listener(this.#selected, move);
        }
    }

    #replace(next: Entity[]): void {
        const same = next.length === this.#selected.length && next.every((e, i) => e === this.#selected[i]);

        if (!same) {
            this.#selected.splice(0, this.#selected.length, ...next);
            this.#emit("change");
        }
    }

    // ── what is under the pointer ────────────────────────────────────────

    #accepts(entity: Entity): boolean {
        const filter = this.#options.filter;
        return !filter || filter(entity);
    }

    /** The entity to select at a world point: the topmost one that the filter lets through. */
    #hitAt(x: number, y: number): Entity | null {
        for (const under of pickAll(this.world, x, y)) {
            const target = this.#options.parts ? under : rootOf(under);

            if (this.#accepts(target)) {
                return target;
            }
        }

        return null;
    }

    /** The selectable entities (actors, or parts) and their world boxes, but for the selected ones when asked. */
    #candidates(skipSelected: boolean): { entity: Entity; box: Rect }[] {
        const world = this.world;
        const parents = world.fields(Parent).root;
        const query = world.query([Transform, Shape]);
        const seen = new Set<number>();
        const list: { entity: Entity; box: Rect }[] = [];

        for (let i = 0; i < query.count; i++) {
            const e = query.entities[i] as number;
            const top = world.has(e, Parent) ? (parents[e] as number) : e;
            const index = this.#options.parts ? e : top;

            if (seen.has(index) || !world.isAlive(index)) {
                continue;
            }

            seen.add(index);
            const entity = world.entity(index);
            const box = boundsOf(entity);

            if (box && this.#accepts(entity) && !(skipSelected && this.has(entity))) {
                list.push({ entity, box });
            }
        }

        return list;
    }

    // ── the pointer ──────────────────────────────────────────────────────

    readonly #onDown = (e: SketchPointerEvent): void => {
        const owner = this.#input?.owner(e.pointerId) ?? null;

        if (e.button !== 0 || (owner !== null && owner !== this)) {
            return;
        }

        const hit = this.#hitAt(e.world.x, e.world.y);

        // the press is ours until released: camera controls do not pan with it
        if (hit || this.#options.marquee !== false) {
            this.#input?.claim(e.pointerId, this);
        }

        const additive = e.original?.shiftKey === true;
        const wasSelected = hit !== null && this.has(hit);

        if (hit && !wasSelected) {
            this.select(hit, { add: additive });
        }

        this.#press = {
            hit,
            additive,
            wasSelected,
            camera: e.camera,
            sx: e.x,
            sy: e.y,
            wx: e.world.x,
            wy: e.world.y,
            mode: "none",
            starts: new Map(),
            box: null,
            others: [],
            before: [],
            reach: [],
            px: e.x,
            py: e.y,
        };
    };

    readonly #onClick = (_e: SketchPointerEvent): void => {
        const press = this.#press;
        this.#press = null;

        if (!press) {
            return;
        }

        if (press.hit) {
            if (press.additive && press.wasSelected) {
                this.deselect(press.hit);
            } else if (!press.additive) {
                this.select(press.hit);
            }
        } else if (!press.additive) {
            this.clear();
        }
    };

    readonly #onDragStart = (e: SketchDragEvent): void => {
        const press = this.#press;

        if (!press) {
            return;
        }

        if (press.hit && this.#options.move !== false) {
            press.mode = "move";

            for (const entity of this.#selected) {
                press.starts.set(entity, { x: entity.x, y: entity.y });
            }

            press.box = this.#unionBox();
            press.others = this.#candidates(true).map(c => c.box);
        } else if (!press.hit && this.#options.marquee !== false) {
            press.mode = "marquee";
            press.before = press.additive ? [...this.#selected] : [];
            press.reach = this.#candidates(false);
        }

        // the move that crossed the threshold counts too
        this.#onDrag(e);
    };

    readonly #onDrag = (e: SketchDragEvent): void => {
        const press = this.#press;

        if (!press) {
            return;
        }

        if (press.mode === "move") {
            this.#move(press, e);
        } else if (press.mode === "marquee") {
            this.#sweep(press, e);
        }
    };

    readonly #onDragEnd = (_e: SketchDragEvent): void => {
        const press = this.#press;
        this.#press = null;
        this.#marquee = null;
        this.#guides.length = 0;

        if (press?.mode === "move") {
            this.#emit("move", { from: press.starts });
        }
    };

    #unionBox(): Rect | null {
        let union: Rect | null = null;

        for (const entity of this.#selected) {
            const box = boundsOf(entity);

            if (box) {
                union = union ? union.union(box) : box;
            }
        }

        return union;
    }

    /** Moves the selection to where the pointer says, pulled by the grid and by the others. */
    #move(press: Press, e: SketchDragEvent): void {
        const now = press.camera.screenToWorld(e.x, e.y);
        let dx = now.x - press.wx;
        let dy = now.y - press.wy;
        this.#guides.length = 0;
        const snap = this.snap;

        if (snap) {
            const first = press.hit ? press.starts.get(press.hit) : undefined;

            if (snap.grid && first) {
                dx = Math.round((first.x + dx) / snap.grid) * snap.grid - first.x;
                dy = Math.round((first.y + dy) / snap.grid) * snap.grid - first.y;
            }

            if (snap.entities && press.box) {
                const reach = (snap.distance ?? 8) / press.camera.zoom;
                dx += this.#stick(press.box, press.others, "x", dx, reach);
                dy += this.#stick(press.box, press.others, "y", dy, reach);
            }
        }

        for (const [entity, start] of press.starts) {
            if (entity.alive) {
                entity.x = start.x + dx;
                entity.y = start.y + dy;
            }
        }
    }

    /** How far to shift the moved box along an axis to line one of its edges or its center up with a line of another box; adds the guide. */
    #stick(box: Rect, others: readonly Rect[], axis: "x" | "y", moved: number, reach: number): number {
        const from = axis === "x" ? box.x : box.y;
        const size = axis === "x" ? box.width : box.height;
        const mine = [from + moved, from + moved + size / 2, from + moved + size];
        let best = reach;
        let shift = 0;
        let line: number | null = null;

        for (const other of others) {
            const start = axis === "x" ? other.x : other.y;
            const length = axis === "x" ? other.width : other.height;

            for (const target of [start, start + length / 2, start + length]) {
                for (const value of mine) {
                    const gap = target - value;

                    if (Math.abs(gap) < best) {
                        best = Math.abs(gap);
                        shift = gap;
                        line = target;
                    }
                }
            }
        }

        if (line !== null) {
            this.#guides.push({ axis, value: line });
        }

        return shift;
    }

    /** Grows the rectangle to the pointer and selects what it touches. */
    #sweep(press: Press, e: SketchDragEvent): void {
        press.px = e.x;
        press.py = e.y;
        const x = Math.min(press.sx, e.x);
        const y = Math.min(press.sy, e.y);
        const rect = new Rect(x, y, Math.abs(e.x - press.sx), Math.abs(e.y - press.sy));
        this.#marquee = rect;
        const touched: Entity[] = [];

        for (const { entity, box } of press.reach) {
            const corners = [
                press.camera.worldToScreen(box.x, box.y),
                press.camera.worldToScreen(box.x + box.width, box.y),
                press.camera.worldToScreen(box.x, box.y + box.height),
                press.camera.worldToScreen(box.x + box.width, box.y + box.height),
            ];
            const minX = Math.min(...corners.map(c => c.x));
            const maxX = Math.max(...corners.map(c => c.x));
            const minY = Math.min(...corners.map(c => c.y));
            const maxY = Math.max(...corners.map(c => c.y));

            if (maxX >= rect.x && minX <= rect.x + rect.width && maxY >= rect.y && minY <= rect.y + rect.height) {
                touched.push(entity);
            }
        }

        const next = [...press.before];

        for (const entity of touched) {
            if (!next.includes(entity)) {
                next.push(entity);
            }
        }

        this.#replace(next);
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): () => void {
        const input = sketch.input;
        this.#input = input;
        const offs = [
            input.on("pointerdown", this.#onDown),
            input.on("click", this.#onClick),
            input.on("dragstart", this.#onDragStart),
            input.on("drag", this.#onDrag),
            input.on("dragend", this.#onDragEnd),
        ];

        return (): void => {
            for (const off of offs) {
                off();
            }
        };
    }

    /** What was destroyed leaves the selection. @internal */
    public afterUpdate(): void {
        if (this.#selected.some(e => !e.alive)) {
            this.#replace(this.#selected.filter(e => e.alive));
        }
    }

    /** The outline of each selected entity and the lines a move sticks to, in world space. @internal */
    public afterDraw(g: Graphics, camera: Camera): void {
        const unit = 1 / camera.zoom;
        const pad = 3 * unit;
        const handle = 5 * unit;
        const view = camera.visibleBounds();

        for (const entity of this.#selected) {
            const box = boundsOf(entity);

            if (!box) {
                continue;
            }

            const x = box.x - pad;
            const y = box.y - pad;
            const width = box.width + pad * 2;
            const height = box.height + pad * 2;
            g.push();
            g.noStroke().fill(this.color).alpha(0.1).rect(x, y, width, height);
            g.pop();
            g.noFill()
                .stroke(this.color)
                .strokeWeight(1.5 * unit)
                .rect(x, y, width, height);
            g.noStroke().fill("#ffffff");

            for (const [cx, cy] of [
                [x, y],
                [x + width, y],
                [x, y + height],
                [x + width, y + height],
            ] as const) {
                g.rect(cx - handle / 2, cy - handle / 2, handle, handle);
            }
        }

        g.noFill()
            .stroke("#ff4fa3")
            .strokeWeight(1.5 * unit);

        for (const guide of this.#guides) {
            if (guide.axis === "x") {
                g.line(guide.value, view.y, guide.value, view.y + view.height);
            } else {
                g.line(view.x, guide.value, view.x + view.width, guide.value);
            }
        }
    }

    /** The rectangle being drawn, in canvas pixels. @internal */
    public drawHud(g: Graphics): void {
        const rect = this.#marquee;

        if (!rect) {
            return;
        }

        g.push();
        g.noStroke().fill(this.color).alpha(0.14).rect(rect.x, rect.y, rect.width, rect.height);
        g.pop();
        g.noFill().stroke(this.color).strokeWeight(1).rect(rect.x, rect.y, rect.width, rect.height);
    }

    /** @internal */
    public dispose(): void {
        this.#selected.length = 0;
        this.#press = null;
        this.#marquee = null;
        this.#guides.length = 0;
    }
}

/** Creates the {@link Selection} of a world: a plugin of the sketch that draws it. */
export function selection(world: World, options: SelectionOptions = {}): Selection {
    return new Selection(world, options);
}
