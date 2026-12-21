/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Camera, domPlatform, Input, type SketchPointerEvent } from "../../src/index";
import { boundsOf, type SelectionMove, type SelectionOptions, selection } from "../../src/interaction/index";
import { createHistory } from "../../src/save/index";
import { createScene } from "../../src/scene/index";
import type { Sketch } from "../../src/sketch/sketch";
import { createWorld, type Entity, type World } from "../../src/world/index";

let canvas: HTMLCanvasElement;
let camera: Camera;
let input: Input;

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

function click(x: number, y: number, shift = false): void {
    const [sx, sy] = at(x, y);
    pointer("pointerdown", sx, sy, { buttons: 1, shiftKey: shift });
    pointer("pointerup", sx, sy, { shiftKey: shift });
}

/** Presses at a world point, moves through the points (world), and releases at the last one. */
function drag(from: [number, number], ...through: [number, number][]): void {
    const [sx, sy] = at(...from);
    pointer("pointerdown", sx, sy, { buttons: 1 });

    for (const point of through) {
        pointer("pointermove", ...at(...point), { buttons: 1 });
    }

    const last = through[through.length - 1] ?? from;
    pointer("pointerup", ...at(...last));
}

function install(world: World, options: SelectionOptions = {}): ReturnType<typeof selection> {
    const sel = selection(world, options);
    sel.install({ canvas, input, camera } as unknown as Sketch);
    return sel;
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

describe("selection", () => {
    it("selects with a click, adds and removes with Shift, and clears on empty space", () => {
        const world = createWorld();
        const a = world.spawn({ x: -40, shape: square });
        const b = world.spawn({ x: 40, shape: square });
        const sel = install(world);
        const changes: number[] = [];
        sel.on("change", list => changes.push(list.length));
        click(-40, 0);
        expect(sel.selected).toEqual([a]);
        click(40, 0, true);
        expect(sel.selected).toEqual([a, b]);
        click(-40, 0, true);
        expect(sel.selected).toEqual([b]);
        click(-40, 0);
        expect(sel.selected).toEqual([a]);
        click(0, 40);
        expect(sel.selected).toEqual([]);
        expect(changes).toEqual([1, 2, 1, 1, 0]);
    });

    it("selects the actor, not the part under the pointer, unless asked", () => {
        const scene = createScene();
        const hero = scene.actor("hero", { parts: { body: { shape: square }, head: { shape: square, y: 20 } } });
        const sel = selection(scene.world);
        const uninstall = sel.install({ canvas, input, camera } as unknown as Sketch);
        click(0, 20);
        expect(sel.selected).toEqual([hero]);
        // one selection per pointer: the first claims it
        uninstall();
        const parts = install(scene.world, { parts: true, name: "parts" });
        click(0, 20);
        expect(parts.selected).toEqual([hero.part("head")]);
    });

    it("claims the pointer it presses with, and leaves a pointer claimed by another plugin", () => {
        const world = createWorld();
        const box = world.spawn({ shape: square });
        const sel = install(world);
        const owners: unknown[] = [];

        input.on("pointerdown", (e: SketchPointerEvent) => {
            owners.push(input.owner(e.pointerId));
        });

        click(0, 0);
        // claimed during the press, released with it
        expect(owners).toEqual([sel]);
        expect(input.owner(1)).toBeNull();
        expect(sel.selected).toEqual([box]);
    });

    it("leaves a pointer claimed by another plugin", () => {
        const world = createWorld();
        world.spawn({ shape: square });

        input.on("pointerdown", (e: SketchPointerEvent) => {
            input.claim(e.pointerId, "touch");
        });

        const sel = install(world);
        click(0, 0);
        expect(sel.selected).toEqual([]);
    });

    it("skips what the filter refuses and takes what is behind", () => {
        const world = createWorld();
        const ground = world.spawn({ shape: { type: "rect", width: 180, height: 90 }, layer: -5 });
        const box = world.spawn({ shape: square });
        const sel = install(world, { filter: (e: Entity): boolean => e !== ground });
        click(0, 0);
        expect(sel.selected).toEqual([box]);
        // the ground is refused: a click on it is a click on nothing
        click(60, 30);
        expect(sel.selected).toEqual([]);
    });

    it("moves the whole selection by a drag, pressing on one of its entities", () => {
        const world = createWorld();
        const a = world.spawn({ x: -40, shape: square });
        const b = world.spawn({ x: 40, shape: square });
        const sel = install(world);
        const moves: number[] = [];
        sel.on("move", list => moves.push(list.length));
        sel.select([a, b]);
        drag([-40, 0], [-30, 0], [-20, 10]);
        expect([a.x, a.y, b.x, b.y]).toEqual([-20, 10, 60, 10]);
        expect(moves).toEqual([2]);
        // pressing an entity that is not selected selects it alone, then moves it
        sel.clear();
        drag([60, 10], [70, 10], [80, 10]);
        expect(sel.selected).toEqual([b]);
        expect([a.x, b.x]).toEqual([-20, 80]);
    });

    it("tells where a move began, and a tracking history undoes it in one entry", () => {
        const world = createWorld();
        const a = world.spawn({ x: -40, shape: square });
        const b = world.spawn({ x: 40, y: 5, shape: square });
        const sel = install(world);
        const history = createHistory(world);
        history.track(sel);
        const starts: [number, number][] = [];

        sel.on("move", (_list: readonly Entity[], move: SelectionMove): void => {
            for (const [, from] of move.from) {
                starts.push([from.x, from.y]);
            }
        });

        sel.select([a, b]);
        drag([-40, 0], [-30, 0], [-20, 10]);
        expect(starts).toEqual([
            [-40, 0],
            [40, 5],
        ]);
        expect(history.entries.map(entry => entry.label)).toEqual(["Move 2 entities"]);
        history.undo();
        expect([a.x, a.y, b.x, b.y]).toEqual([-40, 0, 40, 5]);
        history.redo();
        expect([a.x, a.y, b.x, b.y]).toEqual([-20, 10, 60, 15]);
    });

    it("sticks to the grid and to the other entities", () => {
        const world = createWorld();
        const a = world.spawn({ x: -40, y: 0, shape: square });
        world.spawn({ x: 40, y: 30, shape: square });
        const sel = install(world, { snap: { grid: 10 } });
        drag([-40, 0], [-30, 0], [-26, 3]);
        expect([a.x, a.y]).toEqual([-30, 0]);
        sel.snap = { entities: true, distance: 8 };
        // the box of `a` is 20 wide: its right edge (x + 10) goes to the left edge of the other one (x = 30)
        drag([-30, 0], [0, 10], [18, 28]);
        expect(a.x).toBeCloseTo(20);
        expect(a.y).toBeCloseTo(30);
        sel.snap = false;
        drag([20, 30], [0, 31], [3, 36]);
        expect([a.x, a.y]).toEqual([3, 36]);
    });

    it("selects what a rectangle touches, and keeps the selection with Shift", () => {
        const world = createWorld();
        const a = world.spawn({ x: -60, y: 20, shape: square });
        const b = world.spawn({ x: 0, y: 20, shape: square });
        const c = world.spawn({ x: 60, y: -20, shape: square });
        const sel = install(world);
        drag([-80, 40], [-30, 30], [10, 5]);
        expect(sel.selected).toEqual([a, b]);
        const [sx, sy] = at(50, -5);
        pointer("pointerdown", sx, sy, { buttons: 1, shiftKey: true });
        pointer("pointermove", ...at(70, -30), { buttons: 1, shiftKey: true });
        pointer("pointerup", ...at(70, -30));
        expect(sel.selected).toEqual([a, b, c]);
        drag([-90, -45], [-85, -40]);
        expect(sel.selected).toEqual([]);
    });

    it("forgets what is destroyed", () => {
        const world = createWorld();
        const a = world.spawn({ shape: square });
        const sel = install(world);
        click(0, 0);
        a.destroy();
        sel.afterUpdate();
        expect(sel.selected).toEqual([]);
    });
});

describe("boundsOf", () => {
    it("covers an entity and its parts, turned and scaled", () => {
        const world = createWorld();
        const box = world.spawn({ x: 10, y: 5, rotation: Math.PI / 2, shape: { type: "rect", width: 20, height: 10 } });
        const b = boundsOf(box);
        expect([b?.x, b?.y, b?.width, b?.height].map(v => Math.round(v as number))).toEqual([5, -5, 10, 20]);
        const scene = createScene();
        const hero = scene.actor("hero", {
            x: 100,
            scale: 2,
            parts: { body: { shape: square }, head: { shape: { type: "circle", radius: 5 }, y: 20 } },
        });
        const whole = boundsOf(hero);
        expect(whole?.x).toBeCloseTo(80);
        expect(whole?.width).toBeCloseTo(40);
        expect(whole?.y).toBeCloseTo(-20);
        expect(whole?.height).toBeCloseTo(70);
        expect(boundsOf(scene.world.spawn({ x: 0 }))).toBeNull();
    });
});
