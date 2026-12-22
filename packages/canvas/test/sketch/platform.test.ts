/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import "../helpers/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createSketch,
    createTicker,
    type Sketch,
    type SketchOptions,
    type SketchPointerEvent,
    type SketchWheelEvent,
    type Ticker,
} from "../../src/index";
import { interaction } from "../../src/interaction/index";
import { createWorld } from "../../src/world/index";
import { type FakePlatform, fakePlatform } from "../helpers/platform";

/** requestAnimationFrame stepped by hand. */
const callbacks = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 1000;

function frame(ms = 1000 / 60): void {
    now += ms;
    const pending = [...callbacks.values()];
    callbacks.clear();

    for (const cb of pending) {
        cb(now);
    }
}

const sketches: Sketch[] = [];
const tickers: Ticker[] = [];
let platform: FakePlatform;

function make(options: SketchOptions = {}): Sketch {
    const sketch = createSketch({ platform, ...options });
    sketches.push(sketch);
    return sketch;
}

beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback): number => {
        callbacks.set(nextId, cb);
        return nextId++;
    });

    vi.stubGlobal("cancelAnimationFrame", (id: number): void => {
        callbacks.delete(id);
    });
});

afterEach(() => {
    for (const sketch of sketches.splice(0)) {
        sketch.destroy();
    }

    for (const ticker of tickers.splice(0)) {
        ticker.destroy();
    }

    vi.unstubAllGlobals();
    callbacks.clear();
});

describe("a sketch on a platform, without the page", () => {
    beforeEach(() => {
        platform = fakePlatform({ canvas: document.createElement("canvas"), width: 300, height: 150, pixelRatio: 2 });

        // nothing of the browser is left: an access the platform does not make for the sketch throws
        for (const name of ["window", "document", "navigator", "matchMedia", "ResizeObserver"]) {
            vi.stubGlobal(name, undefined);
        }
    });

    it("runs, sized and resized by the platform", async () => {
        expect([typeof window, typeof document, typeof navigator]).toEqual(["undefined", "undefined", "undefined"]);
        const draw = vi.fn();
        const resize = vi.fn();
        const sketch = make({ draw, resize });
        await sketch.ready;
        expect([sketch.width, sketch.height, sketch.pixelRatio]).toEqual([300, 150, 2]);
        expect([sketch.canvas.width, sketch.canvas.height]).toEqual([600, 300]);
        frame();
        expect(draw).toHaveBeenCalledTimes(1);

        platform.resize(400, 200);
        expect([sketch.width, sketch.height, sketch.canvas.width]).toEqual([400, 200, 800]);
        expect(resize).toHaveBeenLastCalledWith(400, 200, sketch);

        platform.setPixelRatio(1);
        expect([sketch.pixelRatio, sketch.canvas.width]).toEqual([1, 400]);

        sketch.setPixelRatio(3);
        platform.setPixelRatio(2);
        expect(sketch.pixelRatio).toBe(3);

        sketch.setSize({ width: 50, height: 40 });
        platform.resize(500, 500);
        expect([sketch.width, sketch.height]).toEqual([50, 40]);
    });

    it("reads the pointers, the wheel and the keys of the platform", async () => {
        const sketch = make({ input: { contextMenu: false } });
        await sketch.ready;
        const clicks: SketchPointerEvent[] = [];
        const wheels: SketchWheelEvent[] = [];
        sketch.input.on("click", (e: SketchPointerEvent) => clicks.push(e));
        sketch.input.on("wheel", (e: SketchWheelEvent) => wheels.push(e));

        platform.pointer("pointerdown", 150, 75, { buttons: 1 });
        expect([sketch.input.pointer.x, sketch.input.pointer.y, sketch.input.pointer.over]).toEqual([150, 75, true]);
        expect([sketch.input.isDown("Mouse0"), platform.captured]).toEqual([true, [1]]);
        platform.pointer("pointerup", 150, 75);
        expect(clicks).toHaveLength(1);
        expect([clicks[0]?.world.x, clicks[0]?.world.y]).toEqual([0, 0]);

        platform.pointer("pointermove", 310, 10);
        expect(sketch.input.pointer.over).toBe(false);

        platform.pointer("wheel", 0, 0, { deltaY: 2, deltaMode: 2 });
        expect(wheels[0]?.deltaY).toBe(300);
        platform.pointer("contextmenu", 10, 10);
        expect(platform.prevented).toEqual(["wheel", "contextmenu"]);

        platform.key("keydown", "KeyW", "w");
        expect([sketch.input.isDown("KeyW"), sketch.input.isDown("w")]).toEqual([true, true]);
        platform.blur();
        expect([sketch.input.isDown("KeyW"), sketch.input.justReleased("w")]).toEqual([false, true]);
    });

    it("takes the keyboard layout and the gamepads from the platform", async () => {
        platform.layout = new Map([["KeyW", "z"]]);
        const sketch = make();
        await sketch.ready;
        expect(sketch.input.keyLabel("KeyW")).toBe("Z");

        const button = { pressed: true, touched: true, value: 1 };
        platform.pads = [{ id: "pad", connected: true, axes: [0.5, 0.1], buttons: [button] } as unknown as Gamepad];
        frame();
        const pad = sketch.input.gamepad(0);
        expect([pad?.id, pad?.axes, pad?.isDown(0)]).toEqual(["pad", [0.5, 0], true]);
    });

    it("pauses while the platform says the page is hidden", async () => {
        const sketch = make();
        await sketch.ready;
        platform.hide(true);
        expect(sketch.running).toBe(false);
        platform.hide(false);
        expect(sketch.running).toBe(true);

        const still = make({ autoPause: false });
        await still.ready;
        platform.hide(true);
        expect([sketch.running, still.running]).toEqual([false, true]);
    });

    it("tells where the pointer left the canvas", async () => {
        const sketch = make();
        await sketch.ready;
        const left: SketchPointerEvent[] = [];
        sketch.input.on("pointerleave", (e: SketchPointerEvent) => left.push(e));
        platform.pointer("pointermove", 100, 50);
        expect(sketch.input.pointer.over).toBe(true);
        platform.pointer("pointerleave", 305, 20);
        expect(sketch.input.pointer.over).toBe(false);
        expect(left.map((e: SketchPointerEvent) => [e.x, e.y, e.pointerId])).toEqual([[305, 20, 1]]);
    });

    it("lets interaction set the cursor through the sketch, and leave on pointerleave", async () => {
        const world = createWorld();
        const box = world.spawn({ shape: { type: "rect", width: 40, height: 40 } });
        const ix = interaction(world);
        ix.interactive(box, { cursor: "pointer" });
        const log: string[] = [];
        ix.on(box, "pointerenter", () => log.push("enter"));
        ix.on(box, "pointerleave", () => log.push("leave"));
        platform.cursor = "crosshair";
        const sketch = make({ plugins: [world, ix] });
        await sketch.ready;

        platform.pointer("pointermove", 150, 75);
        expect([sketch.cursor, platform.cursor, log]).toEqual(["pointer", "pointer", ["enter"]]);
        platform.pointer("pointerleave", 305, 75);
        expect([platform.cursor, log]).toEqual(["crosshair", ["enter", "leave"]]);

        platform.pointer("pointermove", 150, 75);
        sketch.unuse(ix.name);
        expect(platform.cursor).toBe("crosshair");
    });

    it("destroys the platform with the sketch, without a listener left", async () => {
        const sketch = make({ input: { keyboard: "focus" } });
        await sketch.ready;
        expect(platform.listeners).toBeGreaterThan(0);
        sketch.input.configure({ keyboard: "window" });
        sketch.destroy();
        expect([platform.destroyed, platform.listeners]).toEqual([true, 0]);
    });
});

describe("domPlatform: the page", () => {
    beforeEach(() => {
        Object.defineProperty(document, "hidden", { value: false, configurable: true });
    });

    it("is the platform of a sketch by default, and holds its cursor in the style of the canvas", async () => {
        const sketch = createSketch({ size: { width: 200, height: 100 } });
        sketches.push(sketch);
        await sketch.ready;
        expect(sketch.platform.canvas).toBe(sketch.canvas);
        expect([sketch.platform.container, sketch.canvas.style.display]).toEqual([document.body, "block"]);
        sketch.cursor = "grab";
        expect([sketch.canvas.style.cursor, sketch.cursor]).toEqual(["grab", "grab"]);
    });

    it("gives the point where the pointer left the canvas", async () => {
        const sketch = createSketch({ size: { width: 200, height: 100 } });
        sketches.push(sketch);
        await sketch.ready;
        sketch.canvas.getBoundingClientRect = (): DOMRect =>
            ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
        const left: SketchPointerEvent[] = [];
        sketch.input.on("pointerleave", (e: SketchPointerEvent) => left.push(e));
        sketch.canvas.dispatchEvent(new PointerEvent("pointerleave", { clientX: 215, clientY: 30, pointerId: 1 }));
        expect(left.map((e: SketchPointerEvent) => [e.x, e.y])).toEqual([[205, 10]]);
    });

    it("pauses a shared ticker while the page of its sketches is hidden", async () => {
        const ticker = createTicker();
        tickers.push(ticker);
        const a = createSketch({ size: { width: 10, height: 10 }, ticker });
        const b = createSketch({ size: { width: 10, height: 10 }, ticker });
        sketches.push(a, b);
        await Promise.all([a.ready, b.ready]);
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
        expect(ticker.running).toBe(false);
        Object.defineProperty(document, "hidden", { value: false, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
        expect(ticker.running).toBe(true);
    });

    it("leaves no canvas in the page when the renderer cannot be made", () => {
        const count = document.querySelectorAll("canvas").length;

        const fail = (): never => {
            throw new Error("no renderer");
        };

        expect(() => createSketch({ renderer: fail })).toThrow("no renderer");
        expect(document.querySelectorAll("canvas").length).toBe(count);
    });
});
