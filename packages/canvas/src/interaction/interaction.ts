/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Camera } from "../sketch/camera";
import type { SketchDragEvent, SketchPointerEvent } from "../sketch/input";
import type { Plugin } from "../sketch/plugin";
import type { Sketch } from "../sketch/sketch";
import type { Entity } from "../world/entity";
import type { World } from "../world/world";
import {
    type Handlers,
    type InteractionEvent,
    type InteractionEventType,
    type InteractionListener,
    Interactive,
    type InteractiveOptions,
} from "./interactive";
import { type PickOptions, pick } from "./pick";

/** Settings of {@link interaction}. */
export interface InteractionOptions {
    /** Plugin name, unique within a sketch. Default `"interaction"`. */
    name?: string;
}

/** Where the pointer is, for one event. */
interface Pointing {
    x: number;
    y: number;
    screenX: number;
    screenY: number;
    button: number;
    camera: Camera;
}

/** A press that has not ended: the entity under it keeps the pointer until the release. */
interface Press {
    target: Entity;
    camera: Camera;
    /** The last world point of the pointer, to measure the movement of a drag. */
    x: number;
    y: number;
}

function handlersOf(entity: Entity): Handlers | undefined {
    return entity.has(Interactive) ? entity.world.fields(Interactive).handlers[entity.index] : undefined;
}

/** The entity and its ancestors, from the inside out. */
function lineOf(entity: Entity): Entity[] {
    const line: Entity[] = [];

    for (let e: Entity | null = entity; e; e = e.parent) {
        line.push(e);
    }

    return line;
}

/**
 * Makes the entities of a world answer to the pointer: `pointerenter`, `pointerleave`, `pointerdown`, `pointerup`, `click`,
 * `dragstart`, `drag` and `dragend`, with the cursor of the entity under the pointer. It is a plugin of the sketch
 * (`plugins: [interaction(world)]`).
 *
 * The target of an event is the topmost entity under the pointer (see {@link pick}) among those that have `Interactive`
 * and their parts. The event goes up from the target to its ancestors until a listener calls `stopPropagation()`; `pointerenter` and
 * `pointerleave` reach each entity that the pointer enters or leaves. While a press lasts, the drag events go to the entity that was
 * pressed, wherever the pointer goes.
 * ```
 * const ix = interaction(world);
 * ix.on(hero, "click", e => select(e.currentTarget));
 * ix.on(hero, "drag", e => { hero.x += e.dx; hero.y += e.dy; });
 * ```
 */
export class Interaction implements Plugin {
    public readonly name: string;
    public readonly world: World;

    #sketch: Sketch | null = null;
    #hover: Entity[] = [];
    #press: Press | null = null;
    #baseCursor = "";

    public constructor(world: World, options: InteractionOptions = {}) {
        this.world = world;
        this.name = options.name ?? "interaction";
    }

    // ── entities ─────────────────────────────────────────────────────────

    /** Makes an entity interactive (without listeners yet), with a test area, a priority or a cursor. */
    public interactive(entity: Entity, options: InteractiveOptions = {}): Entity {
        if (!entity.has(Interactive)) {
            entity.add(Interactive);
        }

        const values = entity.get(Interactive);

        if (options.hit) {
            values.hit = options.hit;
        }

        if (options.priority !== undefined) {
            values.priority = options.priority;
        }

        if (options.cursor !== undefined) {
            values.cursor = options.cursor;
        }

        return entity;
    }

    /** Listens to an event of an entity (making it interactive); returns the function that removes the listener. */
    public on(entity: Entity, type: InteractionEventType, listener: InteractionListener): () => void {
        this.interactive(entity);
        const values = entity.get(Interactive);
        const handlers: Handlers = values.handlers ?? new Map();
        values.handlers = handlers;
        const list = handlers.get(type) ?? [];
        list.push(listener);
        handlers.set(type, list);
        return (): void => this.off(entity, type, listener);
    }

    /** Like {@link on}, for the next event only. */
    public once(entity: Entity, type: InteractionEventType, listener: InteractionListener): () => void {
        const off = this.on(entity, type, event => {
            off();
            listener(event);
        });
        return off;
    }

    public off(entity: Entity, type: InteractionEventType, listener: InteractionListener): void {
        const list = handlersOf(entity)?.get(type);
        const i = list ? list.indexOf(listener) : -1;

        if (list && i >= 0) {
            list.splice(i, 1);
        }
    }

    /** The interactive entity under a world point (see {@link pick}). */
    public pick(x: number, y: number, options: PickOptions = { interactive: true }): Entity | null {
        return pick(this.world, x, y, options);
    }

    // ── events ───────────────────────────────────────────────────────────

    /** Sends an event up a line of entities, from the target; stops when a listener asks. */
    #send(type: InteractionEventType, line: readonly Entity[], at: Pointing, dx = 0, dy = 0, top = line[0]): void {
        const target = top;

        if (!target) {
            return;
        }

        const world = at.camera.screenToWorld(at.screenX, at.screenY);
        let stopped = false;
        const event: InteractionEvent = {
            type,
            target,
            currentTarget: target,
            x: world.x,
            y: world.y,
            screenX: at.screenX,
            screenY: at.screenY,
            dx,
            dy,
            button: at.button,
            camera: at.camera,
            stopPropagation: (): void => {
                stopped = true;
            },
        };

        for (const current of line) {
            const list = current.alive ? handlersOf(current)?.get(type) : undefined;

            if (list && list.length > 0) {
                event.currentTarget = current;

                for (const listener of list.slice()) {
                    listener(event);
                }

                if (stopped) {
                    return;
                }
            }
        }
    }

    /** The target under a canvas point, through a camera. */
    #targetAt(screenX: number, screenY: number, camera: Camera): Entity | null {
        const world = camera.screenToWorld(screenX, screenY);
        return pick(this.world, world.x, world.y, { interactive: true });
    }

    /** Moves the pointer over another entity: leave, enter, and the cursor. */
    #hoverOver(target: Entity | null, at: Pointing): void {
        const next = target ? lineOf(target) : [];
        const previous = this.#hover;
        const left = previous.filter(e => !next.includes(e));
        const entered = next.filter(e => !previous.includes(e));
        this.#hover = next;

        for (const e of left) {
            this.#send("pointerleave", [e], at, 0, 0, previous[0]);
        }

        for (const e of entered) {
            this.#send("pointerenter", [e], at, 0, 0, next[0]);
        }

        this.#showCursor();
    }

    #showCursor(): void {
        const canvas = this.#sketch?.canvas;

        if (!canvas) {
            return;
        }

        // the entity pressed keeps its cursor during a drag
        const line = this.#press ? lineOf(this.#press.target) : this.#hover;
        let cursor = this.#baseCursor;

        for (const e of line) {
            const own = e.alive && e.has(Interactive) ? e.get(Interactive).cursor : undefined;

            if (own) {
                cursor = own;
                break;
            }
        }

        canvas.style.cursor = cursor;
    }

    readonly #onMove = (e: SketchPointerEvent): void => {
        if (!this.#press) {
            this.#hoverOver(this.#targetAt(e.x, e.y, e.camera), this.#pointing(e));
        }
    };

    readonly #onDown = (e: SketchPointerEvent): void => {
        const input = this.#sketch?.input;
        const owner = input?.owner(e.pointerId) ?? null;

        // a pointer another plugin holds (touch controls…) is not for the entities
        if (owner !== null && owner !== this) {
            return;
        }

        const target = this.#targetAt(e.x, e.y, e.camera);
        const at = this.#pointing(e);
        this.#press = target ? { target, camera: e.camera, x: e.world.x, y: e.world.y } : null;
        this.#hoverOver(target, at);

        if (target) {
            // the press is ours until released: camera controls do not pan with it
            input?.claim(e.pointerId, this);
            this.#send("pointerdown", lineOf(target), at);
        }
    };

    readonly #onUp = (e: SketchPointerEvent): void => {
        if (this.#press) {
            this.#send("pointerup", lineOf(this.#press.target), this.#pointing(e));
        }
    };

    readonly #onClick = (e: SketchPointerEvent): void => {
        const press = this.#press;
        this.#press = null;

        if (!press) {
            return;
        }

        const under = this.#targetAt(e.x, e.y, e.camera);
        const at = this.#pointing(e);

        // a click ends on the entity where it began; the pointer may have slid off it
        if (under && lineOf(under).includes(press.target)) {
            this.#send("click", lineOf(press.target), at);
        }

        this.#hoverOver(under, at);
    };

    #onDrag(type: "dragstart" | "drag" | "dragend", e: SketchDragEvent): void {
        const press = this.#press;

        if (!press) {
            return;
        }

        const world = press.camera.screenToWorld(e.x, e.y);
        let dx = world.x - press.x;
        let dy = world.y - press.y;

        // the first drag carries the distance covered since the press: nothing is lost to the threshold
        if (type === "dragstart") {
            dx = 0;
            dy = 0;
        } else {
            press.x = world.x;
            press.y = world.y;
        }

        this.#send(type, lineOf(press.target), { ...this.#pointing(e), camera: press.camera }, dx, dy);

        if (type === "dragend") {
            this.#press = null;
            this.#hoverOver(this.#targetAt(e.x, e.y, e.camera), this.#pointing(e));
        }
    }

    #pointing(e: SketchPointerEvent): Pointing {
        return { x: e.world.x, y: e.world.y, screenX: e.x, screenY: e.y, button: e.button, camera: e.camera };
    }

    // ── plugin ───────────────────────────────────────────────────────────

    /** @internal */
    public install(sketch: Sketch): () => void {
        this.#sketch = sketch;
        this.#baseCursor = sketch.canvas.style.cursor;
        const input = sketch.input;
        const leave = (): void => this.#hoverOver(null, this.#pointing(this.#lastPointer(sketch)));
        sketch.canvas.addEventListener("pointerleave", leave);
        const offs = [
            input.on("pointermove", this.#onMove),
            input.on("pointerdown", this.#onDown),
            input.on("pointerup", this.#onUp),
            input.on("click", this.#onClick),
            input.on("dragstart", e => this.#onDrag("dragstart", e)),
            input.on("drag", e => this.#onDrag("drag", e)),
            input.on("dragend", e => this.#onDrag("dragend", e)),
        ];

        return (): void => {
            sketch.canvas.removeEventListener("pointerleave", leave);

            for (const off of offs) {
                off();
            }
        };
    }

    #lastPointer(sketch: Sketch): SketchPointerEvent {
        const pointer = sketch.input.pointer;
        const camera = pointer.camera;
        return {
            x: pointer.x,
            y: pointer.y,
            world: camera.screenToWorld(pointer.x, pointer.y),
            camera,
            pointerId: pointer.id,
            pointerType: pointer.type,
            button: 0,
            buttons: pointer.buttons,
            original: undefined as unknown as PointerEvent,
        };
    }

    /** Entities move under a pointer that does not: the target is tested again after each step. @internal */
    public afterUpdate(_dt: number, sketch: Sketch): void {
        const pointer = sketch.input.pointer;

        if (!this.#press && pointer.over) {
            const camera = pointer.camera;
            this.#hoverOver(this.#targetAt(pointer.x, pointer.y, camera), this.#pointing(this.#lastPointer(sketch)));
        }
    }

    /** Puts the cursor back. @internal */
    public dispose(): void {
        if (this.#sketch) {
            this.#sketch.canvas.style.cursor = this.#baseCursor;
        }

        this.#hover = [];
        this.#press = null;
        this.#sketch = null;
    }
}

/** Creates the {@link Interaction} of a world: a plugin of the sketch that draws it. */
export function interaction(world: World, options: InteractionOptions = {}): Interaction {
    return new Interaction(world, options);
}
