/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Camera, domPlatform, Input, type SketchPointerEvent } from "../../src/index";
import { type InteractionEvent, type InteractionEventType, interaction } from "../../src/interaction/index";
import { createScene } from "../../src/scene/index";
import type { Sketch } from "../../src/sketch/sketch";
import { createWorld, type Entity, type World } from "../../src/world/index";

let canvas: HTMLCanvasElement;
let camera: Camera;
let input: Input;
let sketch: Sketch;

const square = { type: "rect", width: 20, height: 20 } as const;

/** The canvas sits at (10, 20) of the page, 200 x 100, the world origin in its middle (Y up). */
function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): void {
    canvas.dispatchEvent(
        new PointerEvent(type, {
            clientX: x + 10,
            clientY: y + 20,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            bubbles: true,
            ...init,
        }),
    );
}

/** A world point, as a canvas point. */
const at = (x: number, y: number): [number, number] => [100 + x, 50 - y];

function click(x: number, y: number): void {
    const [sx, sy] = at(x, y);
    pointer("pointerdown", sx, sy, { buttons: 1 });
    pointer("pointerup", sx, sy);
}

function install(world: World): ReturnType<typeof interaction> {
    const ix = interaction(world);
    sketch = {
        canvas,
        input,
        camera,
        get cursor(): string {
            return canvas.style.cursor;
        },
        set cursor(cursor: string) {
            canvas.style.cursor = cursor;
        },
    } as unknown as Sketch;
    ix.install(sketch);
    return ix;
}

beforeEach(() => {
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    canvas.getBoundingClientRect = (): DOMRect => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
    canvas.setPointerCapture = (): void => {};
    camera = new Camera().setScreen(200, 100, true, "center");
    input = new Input({ platform: domPlatform({ canvas }), camera, cameraAt: () => camera });
});

afterEach(() => {
    input.destroy();
    canvas.remove();
});

function record(
    ix: ReturnType<typeof interaction>,
    entity: Entity,
    types: InteractionEventType[],
    log: string[],
): void {
    for (const type of types) {
        ix.on(entity, type, (e: InteractionEvent) => {
            log.push(`${type}:${e.currentTarget.index}<-${e.target.index}`);
        });
    }
}

describe("interaction: pointer events", () => {
    it("tells when the pointer enters and leaves an entity, and sets its cursor", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const ix = install(world);
        ix.interactive(box, { cursor: "pointer" });
        const log: string[] = [];
        record(ix, box, ["pointerenter", "pointerleave"], log);
        pointer("pointermove", ...at(40, 0));
        expect(log).toEqual([]);
        expect(canvas.style.cursor).toBe("");
        pointer("pointermove", ...at(5, 0));
        expect(log).toEqual([`pointerenter:${box.index}<-${box.index}`]);
        expect(canvas.style.cursor).toBe("pointer");
        pointer("pointermove", ...at(6, 3));
        expect(log).toHaveLength(1);
        pointer("pointermove", ...at(40, 0));
        expect(log).toHaveLength(2);
        expect(canvas.style.cursor).toBe("");
    });

    it("sends a click up from the part to the actor, until a listener stops it", () => {
        const scene = createScene();
        const hero = scene.actor("hero", { parts: { body: { shape: square } } });
        const body = hero.part("body");
        const ix = install(scene.world);
        const log: string[] = [];
        record(ix, body, ["click"], log);
        record(ix, hero, ["click"], log);
        click(0, 0);
        expect(log).toEqual([`click:${body.index}<-${body.index}`, `click:${hero.index}<-${body.index}`]);
        log.length = 0;
        ix.on(body, "click", e => e.stopPropagation());
        click(0, 0);
        expect(log).toEqual([`click:${body.index}<-${body.index}`]);
    });

    it("enters the actor once when the pointer goes from a part to another", () => {
        const scene = createScene();
        const hero = scene.actor("hero", {
            parts: { body: { shape: square }, head: { shape: { type: "circle", radius: 6 }, x: 0, y: 16, layer: 1 } },
        });
        const ix = install(scene.world);
        const log: string[] = [];
        record(ix, hero, ["pointerenter", "pointerleave"], log);
        pointer("pointermove", ...at(0, 0));
        pointer("pointermove", ...at(0, 16));
        expect(log).toEqual([`pointerenter:${hero.index}<-${hero.part("body").index}`]);
        pointer("pointermove", ...at(60, 0));
        expect(log).toHaveLength(2);
    });

    it("drags what was pressed, in world units, even once the pointer left it", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const other = world.spawn({ x: 60, shape: square });
        const ix = install(world);
        const moves: [number, number][] = [];
        const log: string[] = [];

        ix.on(box, "drag", e => {
            box.x += e.dx;
            box.y += e.dy;
            moves.push([e.dx, e.dy]);
        });

        record(ix, box, ["dragstart", "dragend", "pointerup", "click"], log);
        record(ix, other, ["pointerenter", "drag"], log);
        const [sx, sy] = at(0, 0);
        pointer("pointerdown", sx, sy, { buttons: 1 });
        pointer("pointermove", sx + 30, sy - 10, { buttons: 1 });
        pointer("pointermove", sx + 60, sy, { buttons: 1 });
        pointer("pointerup", sx + 60, sy);
        // moved 60 to the right and 0 up (the first drag carries what the threshold swallowed), and the other box never heard of it
        expect(box.x).toBeCloseTo(60);
        expect(box.y).toBeCloseTo(0);
        expect(moves).toEqual([[60, 0]]);
        expect(log.filter(l => l.startsWith("dragstart")).length).toBe(1);
        expect(log.filter(l => l.startsWith("dragend")).length).toBe(1);
        expect(log.filter(l => l.startsWith("click"))).toEqual([]);
        expect(log.some(l => l.startsWith(`drag:${other.index}`))).toBe(false);
    });

    it("does not click when the pointer was released elsewhere, and removes listeners", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const ix = install(world);
        let count = 0;
        const off = ix.on(box, "click", () => {
            count++;
        });
        const once: string[] = [];
        ix.once(box, "click", () => once.push("once"));
        const [sx, sy] = at(0, 0);
        pointer("pointerdown", sx, sy, { buttons: 1 });
        pointer("pointerup", sx + 2, sy);
        expect([count, once]).toEqual([1, ["once"]]);
        click(0, 0);
        expect([count, once]).toEqual([2, ["once"]]);
        off();
        click(0, 0);
        expect(count).toBe(2);
        ix.off(box, "click", () => undefined);
    });

    it("ignores what is not interactive, and what was destroyed", () => {
        const world = createWorld();
        const decor = world.spawn({ shape: square, layer: 5 });
        const box = world.spawn({ shape: square });
        const ix = install(world);
        const log: string[] = [];
        record(ix, box, ["click"], log);
        click(0, 0);
        expect(log).toHaveLength(1);
        box.destroy();
        click(0, 0);
        expect(log).toHaveLength(1);
        expect(decor.alive).toBe(true);
    });

    it("puts the cursor back when it is removed", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const ix = install(world);
        ix.interactive(box, { cursor: "grab" });
        pointer("pointermove", ...at(0, 0));
        expect(canvas.style.cursor).toBe("grab");
        ix.dispose();
        expect(canvas.style.cursor).toBe("");
    });
});

describe("interaction: pointer claims", () => {
    it("claims a pointer pressed on an entity until its release, not one pressed on the empty space", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const ix = install(world);
        ix.interactive(box);
        const owners: unknown[] = [];

        input.on("pointerdown", (e: SketchPointerEvent) => {
            owners.push(input.owner(e.pointerId));
        });

        click(0, 0);
        click(60, 0);
        expect(owners).toEqual([ix, null]);
        expect(input.owner(1)).toBeNull();
    });

    it("leaves a pointer claimed by another plugin", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });

        input.on("pointerdown", (e: SketchPointerEvent) => {
            input.claim(e.pointerId, "touch");
        });

        const ix = install(world);
        const log: string[] = [];
        record(ix, box, ["pointerdown", "click"], log);
        click(0, 0);
        expect(log).toEqual([]);
    });
});
