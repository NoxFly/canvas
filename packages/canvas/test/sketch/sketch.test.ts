/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import {
    type Camera,
    canvas2d,
    createSketch,
    createTicker,
    debugPlugin,
    type Graphics,
    type Plugin,
    type Sketch,
    type SketchOptions,
    type Ticker,
} from "../../src/index";
import { ctxLog, record } from "../helpers/env";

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

function frames(count: number, ms?: number): void {
    for (let i = 0; i < count; i++) {
        frame(ms);
    }
}

/** Signed zeros come and go with the matrix products: compare them as 0. */
function unsigned(entry: unknown[]): unknown[] {
    return entry.map(v => {
        // + 0 turns -0 into 0
        if (typeof v === "number") {
            return v + 0;
        }

        return v;
    });
}

/** The transform the context had when a callback ran. */
function lastTransform(): unknown[] {
    const last = ctxLog.filter(([name]) => name === "setTransform").at(-1);
    return last ?? [];
}

const sketches: Sketch[] = [];
const tickers: Ticker[] = [];

function make(options: SketchOptions = {}): Sketch {
    const sketch = createSketch({ size: { width: 200, height: 100 }, pixelRatio: 2, ...options });
    sketches.push(sketch);
    return sketch;
}

function setHidden(hidden: boolean): void {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
    window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        callbacks.set(nextId, cb);
        return nextId++;
    };
    window.cancelAnimationFrame = (id: number): void => {
        callbacks.delete(id);
    };

    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    for (const sketch of sketches.splice(0)) {
        sketch.destroy();
    }

    for (const ticker of tickers.splice(0)) {
        ticker.destroy();
    }

    callbacks.clear();
    vi.restoreAllMocks();
});

describe("createSketch", () => {
    it("creates its own canvas at the given size and pixel ratio", () => {
        const sketch = make();
        expect(sketch.canvas.parentElement).toBe(document.body);
        expect([sketch.width, sketch.height, sketch.pixelRatio]).toEqual([200, 100, 2]);
        expect([sketch.canvas.width, sketch.canvas.height]).toEqual([400, 200]);
        expect([sketch.canvas.style.width, sketch.canvas.style.height]).toEqual(["200px", "100px"]);
    });

    it("runs setup, then fixed steps and a draw per frame", async () => {
        const calls: string[] = [];
        const sketch = make({
            setup: () => {
                calls.push("setup");
            },
            update: (dt: number) => {
                calls.push(`update ${dt.toFixed(4)}`);
            },
            draw: (_g: Graphics, alpha: number) => {
                calls.push(`draw ${alpha.toFixed(2)}`);
            },
            drawHud: () => {
                calls.push("hud");
            },
        });
        await sketch.ready;
        expect(sketch.running).toBe(true);
        frame();
        frame();
        frame(1000 / 30);
        expect(calls).toEqual([
            "setup",
            "draw 0.00",
            "hud",
            "update 0.0167",
            "draw 0.00",
            "hud",
            "update 0.0167",
            "update 0.0167",
            "draw 0.00",
            "hud",
        ]);
        expect([sketch.frameCount, sketch.stepCount]).toEqual([3, 3]);
        expect(sketch.time).toBeCloseTo(3 / 60);
        expect(sketch.deltaTime).toBeCloseTo(1 / 30);
    });

    it("draws the world Y-up around the center, and the HUD in screen pixels", async () => {
        let world: unknown[] = [];
        let hud: unknown[] = [];
        const sketch = make({
            draw: () => {
                world = lastTransform();
            },
            drawHud: () => {
                hud = lastTransform();
            },
        });
        await sketch.ready;
        record(() => frame());
        expect(unsigned(world)).toEqual(["setTransform", 2, 0, 0, -2, 200, 100]);
        expect(hud).toEqual(["setTransform", 2, 0, 0, 2, 0, 0]);

        sketch.yUp = false;
        sketch.origin = "top-left";
        record(() => frame());
        expect(unsigned(world)).toEqual(["setTransform", 2, 0, 0, 2, 0, 0]);

        sketch.yUp = true;
        sketch.origin = "bottom-left";
        record(() => frame());
        expect(unsigned(world)).toEqual(["setTransform", 2, 0, 0, -2, 0, 200]);
    });

    it("clears each frame, or paints the background", async () => {
        const sketch = make();
        await sketch.ready;
        expect(record(() => frame())).toContainEqual(["clearRect", 0, 0, 400, 200]);
        sketch.background = "#000";
        expect(record(() => frame())).toContainEqual(["fillRect", 0, 0, 400, 200]);
    });

    it("keeps setup styles across frames, but not the ones set in draw", async () => {
        const sketch = make({
            setup: (s: Sketch) => {
                s.graphics.noStroke();
            },
            draw: (g: Graphics, _alpha: number, _camera: Camera, s: Sketch) => {
                if (s.frameCount === 0) {
                    g.noFill().push().push();
                } else {
                    g.rect(0, 0, 1, 1);
                }
            },
        });
        await sketch.ready;
        frame();
        expect(sketch.graphics.stackDepth).toBe(0);
        const log = record(() => frame());
        expect(log).toContainEqual(["fill"]);
        expect(log).not.toContainEqual(["stroke"]);
    });

    it("draws the loading screen while an async setup is pending, then over the sketch until it says it is done", async () => {
        let release!: () => void;
        const seen: boolean[] = [];
        let finished = false;
        const loading = vi.fn((_g: Graphics, _sketch: Sketch, done: boolean): boolean => {
            seen.push(done);
            return !finished;
        });
        const sketch = make({ setup: () => new Promise<void>(resolve => (release = resolve)), loading });
        frames(3);
        expect(seen).toEqual([false, false, false]);
        release();
        await sketch.ready;
        frames(2);
        expect(seen.slice(3)).toEqual([true, true]);
        finished = true;
        frames(1);
        frames(2);
        expect(seen.length).toBe(6);
    });

    it("never calls the loading screen for a setup that is not asynchronous", async () => {
        const loading = vi.fn();
        const sketch = make({ setup: () => {}, loading });
        await sketch.ready;
        frames(3);
        expect(loading).not.toHaveBeenCalled();
    });

    it("stops the loading screen when the sketch is destroyed while loading", () => {
        const loading = vi.fn();
        const sketch = make({ setup: () => new Promise<void>(() => {}), loading });
        frames(1);
        sketch.destroy();
        frames(3);
        expect(loading).toHaveBeenCalledTimes(1);
    });

    it("waits for an async setup", async () => {
        let release!: () => void;
        const update = vi.fn();
        const sketch = make({ setup: () => new Promise<void>(resolve => (release = resolve)), update });
        frames(3);
        expect(sketch.running).toBe(false);
        release();
        await sketch.ready;
        frames(3);
        expect(sketch.running).toBe(true);
        expect(update).toHaveBeenCalledTimes(2);
    });

    it("starts on demand with autoStart: false", async () => {
        const setup = vi.fn();
        const sketch = make({ autoStart: false, setup });
        expect(setup).not.toHaveBeenCalled();
        await sketch.start();
        await sketch.start();
        expect(setup).toHaveBeenCalledTimes(1);
        expect(sketch.running).toBe(true);
    });

    it("pauses and resumes without a time jump", async () => {
        const sketch = make();
        await sketch.ready;
        frames(11);
        const time = sketch.time;
        sketch.pause();
        frames(100);
        expect(sketch.time).toBe(time);
        sketch.resume();
        frame(5000);
        expect(sketch.time).toBe(time);
        frame();
        expect(sketch.time).toBeCloseTo(time + 1 / 60);
    });

    it("pauses while the page is hidden", async () => {
        const sketch = make();
        await sketch.ready;
        setHidden(true);
        expect(sketch.running).toBe(false);
        setHidden(false);
        expect(sketch.running).toBe(true);

        sketch.pause();
        setHidden(true);
        setHidden(false);
        expect(sketch.running).toBe(false);
    });

    it("caps the frame rate without changing the simulated time", async () => {
        const draw = vi.fn();
        const sketch = make({ frameRate: 20, draw });
        await sketch.ready;
        frames(61);
        expect(draw.mock.calls.length).toBeGreaterThanOrEqual(20);
        expect(draw.mock.calls.length).toBeLessThanOrEqual(22);
        expect(sketch.time).toBeCloseTo(1, 1);
    });

    it("runs independent sketches side by side", async () => {
        const a = make({ fixedStep: 1 / 60 });
        const b = make({ fixedStep: null, size: { width: 50, height: 50 } });
        await Promise.all([a.ready, b.ready]);
        expect(a.canvas).not.toBe(b.canvas);
        frames(6);
        a.pause();
        frames(6);
        expect(a.frameCount).toBe(6);
        expect(b.frameCount).toBe(12);
        expect(b.time).toBeCloseTo(11 / 60);
    });

    it("repaints on resize, after the resize callback", async () => {
        const calls: string[] = [];
        const sketch = make({
            resize: (w: number, h: number) => {
                calls.push(`resize ${w}×${h}`);
            },
            draw: () => {
                calls.push("draw");
            },
        });
        await sketch.ready;
        sketch.pause();
        sketch.setSize({ width: 300, height: 150 });
        expect(calls).toEqual(["resize 300×150", "draw"]);
        expect(sketch.canvas.width).toBe(600);
        expect(sketch.graphics.width).toBe(300);
    });

    it("calls resizeEnd once the size stops changing", async () => {
        const resizeEnd = vi.fn();
        const pluginEnd = vi.fn();
        const sketch = make({ resizeEnd, plugins: [{ name: "p", resizeEnd: pluginEnd }] });
        await sketch.ready;
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        try {
            sketch.setSize({ width: 300, height: 150 });
            vi.advanceTimersByTime(100);
            sketch.setSize({ width: 320, height: 160 });
            vi.advanceTimersByTime(100);
            expect(resizeEnd).not.toHaveBeenCalled();
            vi.advanceTimersByTime(60);
            expect(resizeEnd).toHaveBeenCalledExactlyOnceWith(320, 160, sketch);
            expect(pluginEnd).toHaveBeenCalledExactlyOnceWith(320, 160, sketch);
        } finally {
            vi.useRealTimers();
        }
    });

    it("removes its canvas and stops on destroy", async () => {
        const sketch = make();
        await sketch.ready;
        sketch.destroy();
        expect(sketch.canvas.isConnected).toBe(false);
        expect(sketch.running).toBe(false);
        expect(callbacks.size).toBe(0);
        sketch.resume();
        expect(sketch.running).toBe(false);
    });

    it("resolves its container from a selector", () => {
        const div = document.createElement("div");
        div.id = "app";
        document.body.append(div);
        const sketch = make({ container: "#app" });
        expect(sketch.canvas.parentElement).toBe(div);
        expect(() => make({ container: "#missing" })).toThrow("#missing");
        div.remove();
    });

    it("moves its canvas into another container, and fills it", () => {
        const div = document.createElement("div");
        div.id = "box";
        document.body.append(div);
        const sketch = make({ size: "fill" });
        expect(sketch.container).toBe(document.body);
        expect(sketch.width).toBe(window.innerWidth);

        Object.defineProperties(sketch.canvas, { clientWidth: { value: 120 }, clientHeight: { value: 80 } });
        expect(sketch.setContainer("#box")).toBe(sketch);
        expect([sketch.container, sketch.canvas.parentElement]).toEqual([div, div]);
        expect([sketch.canvas.style.width, sketch.canvas.style.height]).toEqual(["100%", "100%"]);
        expect([sketch.width, sketch.height]).toEqual([120, 80]);
        expect(() => sketch.setContainer("#missing")).toThrow("Sketch.setContainer");

        sketch.setContainer(document.body);
        expect(sketch.canvas.parentElement).toBe(document.body);
        expect(sketch.width).toBe(window.innerWidth);
        div.remove();
    });
});

describe("error policies", () => {
    const boom = (): never => {
        throw new Error("boom");
    };

    it("'stop' logs and stops the sketch", async () => {
        const sketch = make({ update: boom });
        await sketch.ready;
        frames(3);
        expect(sketch.running).toBe(false);
        expect((sketch.error as Error).message).toBe("boom");
        expect(console.error).toHaveBeenCalledTimes(1);
        expect(callbacks.size).toBe(0);
    });

    it("'stop' in setup never starts the loop", async () => {
        const sketch = make({ setup: boom });
        await sketch.ready;
        expect(sketch.running).toBe(false);
        const failing = make({ setup: () => Promise.reject(new Error("later")) });
        await failing.ready;
        expect((failing.error as Error).message).toBe("later");
    });

    it("'log' logs each distinct error once and carries on", async () => {
        const draw = vi.fn();
        const sketch = make({ onError: "log", update: boom, draw });
        await sketch.ready;
        frames(5);
        expect(sketch.running).toBe(true);
        expect(draw).toHaveBeenCalledTimes(5);
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it("'skip-frame' skips the rest of the frame", async () => {
        const draw = vi.fn();
        const sketch = make({ onError: "skip-frame", update: boom, draw });
        await sketch.ready;
        frames(5);
        expect(sketch.running).toBe(true);
        expect(draw).toHaveBeenCalledTimes(1);
    });

    it("a handler receives the error and its phase", async () => {
        const handler = vi.fn();
        const drawHud = vi.fn();
        const sketch = make({ onError: handler, draw: boom, drawHud });
        await sketch.ready;
        frames(2);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler.mock.calls[0]?.[1]).toBe("draw");
        expect(drawHud).not.toHaveBeenCalled();
    });

    it("rebalances push() / pop() after a throw in draw", async () => {
        const sketch = make({
            onError: "log",
            draw: (g: Graphics) => {
                g.push().push();
                boom();
            },
        });
        await sketch.ready;
        frame();
        expect(sketch.graphics.stackDepth).toBe(0);
    });
});

describe("cameras", () => {
    it("draws once per camera, clipped to its viewport", async () => {
        const seen: string[] = [];
        const sketch = make({
            draw: (_g: Graphics, _alpha: number, camera: Camera) => {
                seen.push(camera.name);
            },
        });
        sketch.camera.name = "left";
        sketch.camera.viewport.set(0, 0, 0.5, 1);
        const right = sketch.addCamera({ name: "right", viewport: { x: 0.5, y: 0, width: 0.5, height: 1 }, x: 1000 });
        await sketch.ready;
        const log = record(() => frame());
        expect(seen).toEqual(["left", "right"]);
        expect(log).toContainEqual(["rect", 0, 0, 100, 100]);
        expect(log).toContainEqual(["rect", 100, 0, 100, 100]);
        expect(log.filter(([name]) => name === "clip")).toHaveLength(2);
        expect(sketch.cameraAt(150, 50)).toBe(right);
        expect(sketch.screenToWorld(150, 50).toArray()).toEqual([1000, 0]);
        sketch.removeCamera(right);
        expect(sketch.cameras).toHaveLength(1);
        sketch.removeCamera(sketch.camera);
        expect(sketch.cameras).toHaveLength(1);
    });

    it("does not clip a full-screen camera", async () => {
        const sketch = make({ draw: () => {} });
        await sketch.ready;
        expect(record(() => frame()).filter(([name]) => name === "clip")).toHaveLength(0);
    });

    it("draws the camera HUD from the top-left of its viewport", async () => {
        let hud: unknown[] = [];
        const sketch = make({
            camera: { viewport: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 } },
            drawCameraHud: () => {
                hud = lastTransform();
            },
        });
        await sketch.ready;
        record(() => frame());
        expect(unsigned(hud)).toEqual(["setTransform", 2, 0, 0, 2, 200, 100]);
    });

    it("updates the cameras once per rendered frame", async () => {
        const target = { x: 0, y: 0 };
        const sketch = make();
        sketch.camera.follow(target);
        await sketch.ready;
        target.x = 42;
        frame();
        expect(sketch.camera.x).toBe(42);
    });
});

describe("input edges", () => {
    it("shows a press to exactly one update step", async () => {
        const seen: boolean[] = [];
        const sketch = make({
            update: (_dt: number, s: Sketch) => {
                seen.push(s.input.justPressed("Space"));
            },
        });
        await sketch.ready;
        frame();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
        frame(1000 / 20); // three steps in this frame
        frame();
        expect(seen).toEqual([true, false, false, false]);
    });

    it("shows a press to draw when there is no update", async () => {
        const seen: boolean[] = [];
        const sketch = make({
            draw: (_g: Graphics, _alpha: number, _camera: Camera, s: Sketch) => {
                seen.push(s.input.justPressed("Space"));
            },
        });
        await sketch.ready;
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
        frame();
        frame();
        expect(seen).toEqual([true, false]);
    });
});

/** A shared ticker and the update it runs. */
interface SharedTicker {
    ticker: Ticker;
    update: Mock;
}

describe("shared ticker", () => {
    const shared = (update: Mock = vi.fn()): SharedTicker => {
        const ticker = createTicker({ update });
        tickers.push(ticker);
        return { ticker, update };
    };

    it("runs the shared update once per step, then each sketch, in lockstep", async () => {
        const { ticker, update } = shared();
        const calls: string[] = [];
        const a = make({ ticker, update: () => calls.push("a"), draw: () => calls.push("draw a") });
        const b = make({ ticker, update: () => calls.push("b"), draw: () => calls.push("draw b") });
        update.mockImplementation(() => calls.push("world"));
        await Promise.all([a.ready, b.ready]);
        frame();
        calls.length = 0;
        frame(1000 / 30);
        expect(calls).toEqual(["world", "a", "b", "world", "a", "b", "draw a", "draw b"]);
        expect(a.time).toBe(b.time);
        expect(a.ticker).toBe(ticker);
    });

    it("pauses one sketch without stopping the world", async () => {
        const { ticker, update } = shared();
        const draw = vi.fn();
        const a = make({ ticker, draw });
        const b = make({ ticker });
        await Promise.all([a.ready, b.ready]);
        a.pause();
        frames(4);
        expect(draw).not.toHaveBeenCalled();
        expect(b.frameCount).toBe(4);
        expect(update).toHaveBeenCalledTimes(3);
        expect([a.running, b.running, ticker.running]).toEqual([false, true, true]);
        a.destroy();
        frames(2);
        expect(b.frameCount).toBe(6);
    });

    it("stops a sketch on its own error, not the others", async () => {
        const { ticker } = shared();
        const a = make({
            ticker,
            update: () => {
                throw new Error("a");
            },
        });
        const b = make({ ticker });
        await Promise.all([a.ready, b.ready]);
        frames(3);
        expect([a.running, b.running]).toEqual([false, true]);
        expect(b.frameCount).toBe(3);
    });

    it("stops on an error of the shared update", async () => {
        const { ticker } = shared(
            vi.fn(() => {
                throw new Error("world");
            }),
        );
        const a = make({ ticker });
        await a.ready;
        frames(3);
        expect(ticker.running).toBe(false);
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it("advances by hand, paused or not: steps, time and alpha, every sketch but a paused one", async () => {
        const { ticker, update } = shared();
        const drawn: number[] = [];
        const a = make({ ticker, draw: (_g: Graphics, alpha: number) => drawn.push(alpha) });
        const b = make({ ticker });
        await Promise.all([a.ready, b.ready]);
        ticker.pause();
        b.pause();
        ticker.advance(0.025);
        expect([update.mock.calls.length, ticker.time, ticker.stepCount]).toEqual([1, 1 / 60, 1]);
        expect(drawn).toEqual([expect.closeTo(0.5, 9)]);
        expect([a.frameCount, b.frameCount, ticker.frameCount, ticker.deltaTime]).toEqual([1, 0, 1, 0.025]);
        ticker.advance(1 / 120);
        expect([ticker.stepCount, drawn[1]]).toEqual([2, expect.closeTo(0, 9)]);
        // still paused: nothing more without a call
        frames(3);
        expect(ticker.stepCount).toBe(2);
        expect(() => ticker.advance(-1)).toThrow(RangeError);
        expect(() => ticker.advance(Number.NaN)).toThrow(RangeError);
    });

    it("stops on an error of the shared update while advancing by hand", async () => {
        const { ticker, update } = shared();
        const a = make({ ticker });
        await a.ready;

        update.mockImplementation(() => {
            throw new Error("world");
        });

        ticker.advance(0.1);
        expect([ticker.running, a.frameCount, update.mock.calls.length]).toEqual([false, 0, 1]);
    });

    it("sets the frame rate and step for every sketch of the ticker", async () => {
        const { ticker } = shared();
        const a = make({ ticker });
        a.fixedStep = 0.1;
        a.frameRate = 30;
        expect([ticker.fixedStep, ticker.frameRate]).toEqual([0.1, 30]);
    });
});

describe("renderer clock", () => {
    it("gives the renderer the simulated time of the frame, one step behind as the World draws it", async () => {
        let clock: (() => number) | null = null;
        const sketch = make({
            renderer: (canvas: HTMLCanvasElement | OffscreenCanvas) => {
                const renderer = canvas2d()(canvas);
                renderer.setClock = (given: (() => number) | null): void => {
                    clock = given;
                };
                return renderer;
            },
        });
        await sketch.ready;
        expect(clock).not.toBeNull();
        const time = clock as unknown as () => number;
        expect(time()).toBe(0);
        frame();
        frame(1000 / 40);
        // 1 step and a half done: the frame shows half a step after the first
        expect(sketch.stepCount).toBe(1);
        expect(time()).toBeCloseTo(0.5 / 60, 9);
        sketch.pause();
        frames(5);
        expect(time()).toBeCloseTo(0.5 / 60, 9);
    });
});

describe("plugins", () => {
    it("runs the hooks around update, each draw and the HUD, in order", async () => {
        const calls: string[] = [];
        const log =
            (name: string): (() => void) =>
            (): void => {
                calls.push(name);
            };
        const plugin = (name: string): Plugin => ({
            name,
            beforeUpdate: log(`${name}.beforeUpdate`),
            afterUpdate: log(`${name}.afterUpdate`),
            beforeFrame: log(`${name}.beforeFrame`),
            beforeDraw: log(`${name}.beforeDraw`),
            afterDraw: log(`${name}.afterDraw`),
            drawHud: log(`${name}.drawHud`),
            afterFrame: log(`${name}.afterFrame`),
        });
        const sketch = make({
            plugins: [plugin("a"), plugin("b")],
            update: log("update"),
            draw: log("draw"),
            drawHud: log("hud"),
        });
        await sketch.ready;
        frame();
        calls.length = 0;
        frame();
        expect(calls).toEqual([
            "a.beforeUpdate",
            "b.beforeUpdate",
            "update",
            "a.afterUpdate",
            "b.afterUpdate",
            "a.beforeFrame",
            "b.beforeFrame",
            "a.beforeDraw",
            "b.beforeDraw",
            "draw",
            "a.afterDraw",
            "b.afterDraw",
            "hud",
            "a.drawHud",
            "b.drawHud",
            "a.afterFrame",
            "b.afterFrame",
        ]);
    });

    it("runs beforeFrame once per frame with alpha, before the cameras are placed, redraw() included", async () => {
        const alphas: number[] = [];
        const zooms: number[] = [];
        const sketch = make({
            plugins: [
                {
                    name: "zoomer",
                    beforeFrame(alpha: number, s: Sketch): void {
                        alphas.push(alpha);
                        s.camera.zoom = 2;
                    },
                },
            ],
            draw(_g: Graphics, _alpha: number, camera: Camera): void {
                zooms.push(camera.zoom);
            },
        });
        await sketch.ready;
        frame();
        sketch.redraw();
        expect(alphas).toHaveLength(2);
        expect(alphas[1]).toBe(sketch.ticker.alpha);
        expect(zooms).toEqual([2, 2]);
    });

    it("runs afterFrame once the renderer has finished the frame, redraw() included, not after a skipped one", async () => {
        const calls: string[] = [];
        const sketch = make({
            plugins: [
                {
                    name: "reader",
                    afterFrame(s: Sketch): void {
                        calls.push(`after ${s.frameCount}`);
                    },
                },
            ],
            draw(): void {
                calls.push("draw");
            },
        });
        await sketch.ready;
        const endFrame = vi.spyOn(sketch.renderer, "endFrame").mockImplementation(() => {
            calls.push("endFrame");
        });
        frame();
        sketch.redraw();
        expect(calls).toEqual(["draw", "endFrame", "after 1", "draw", "endFrame", "after 2"]);
        endFrame.mockRestore();
        vi.spyOn(sketch.renderer, "beginFrame").mockReturnValue(false);
        calls.length = 0;
        sketch.redraw();
        expect(calls).toEqual([]);
    });

    it("renders the frame with another renderer at its pixel ratio, without counting it", async () => {
        const seen: string[] = [];
        const sketch = make({
            plugins: [
                {
                    name: "p",
                    afterDraw(g: Graphics): void {
                        seen.push(`plugin ${g.pixelRatio}`);
                    },
                    afterFrame(): void {
                        seen.push("afterFrame");
                    },
                },
            ],
            draw(g: Graphics, alpha: number): void {
                seen.push(`draw ${g === sketch.graphics} ${alpha}`);
            },
            drawHud(g: Graphics): void {
                seen.push(`hud ${g.width}x${g.height}`);
            },
        });
        await sketch.ready;
        frame();
        seen.length = 0;
        const canvas = document.createElement("canvas");
        const other = canvas2d()(canvas);
        const frames = sketch.frameCount;
        sketch.renderTo(other, 3);
        expect([canvas.width, canvas.height]).toEqual([600, 300]);
        expect(seen).toEqual([`draw false ${sketch.ticker.alpha}`, "plugin 3", "hud 200x100"]);
        expect(sketch.frameCount).toBe(frames);
        expect(sketch.canvas.width).toBe(400);
    });

    it("installs, finds and removes a plugin", () => {
        const uninstall = vi.fn();
        const dispose = vi.fn();
        const sketch = make();
        const plugin: Plugin = { name: "p", install: () => uninstall, dispose };
        sketch.use(plugin);
        expect(sketch.plugin("p")).toBe(plugin);
        expect(sketch.plugins).toEqual([plugin]);
        sketch.unuse("p");
        expect(uninstall).toHaveBeenCalledTimes(1);
        expect(dispose).toHaveBeenCalledWith(sketch);
        expect(sketch.plugin("p")).toBeUndefined();
    });

    it("checks the names and the dependencies", () => {
        const sketch = make();
        expect(() => sketch.use({ name: "b", dependsOn: ["a"] })).toThrow('needs "a" first');
        sketch.use({ name: "a" }).use({ name: "b", dependsOn: ["a"] });
        expect(() => sketch.use({ name: "a" })).toThrow("already used");
        expect(() => sketch.unuse("a")).toThrow('"b" depends on "a"');
        sketch.unuse("b").unuse("a");
        expect(sketch.plugins).toEqual([]);
    });

    it("disposes the plugins in reverse order on destroy", () => {
        const calls: string[] = [];
        const plugin = (name: string): Plugin => ({
            name,
            install: () => () => {
                calls.push(`${name} uninstall`);
            },
            dispose: () => {
                calls.push(`${name} dispose`);
            },
        });
        const sketch = make({ plugins: [plugin("a"), plugin("b")] });
        sketch.destroy();
        expect(calls).toEqual(["b uninstall", "b dispose", "a uninstall", "a dispose"]);
    });

    it("keeps the styles and the pushes of a hook to itself", async () => {
        let depth = -1;
        const sketch = make({
            plugins: [
                {
                    name: "messy",
                    beforeDraw: (g: Graphics) => {
                        g.fill("#ff0000").push().push();
                    },
                },
            ],
            draw: (g: Graphics) => {
                depth = g.stackDepth;
            },
        });
        await sketch.ready;
        const log = record(() => frame());
        const count = (name: string): number => log.filter(([entry]) => entry === name).length;
        // the hook ran inside a save / restore, its pushes popped before draw
        const fill = log.findIndex(([name, value]) => name === "fillStyle=" && value === "#ff0000");
        expect(log.slice(fill).some(([name]) => name === "restore")).toBe(true);
        expect(depth).toBe(3);
        expect(count("save")).toBe(count("restore"));
        expect(sketch.graphics.stackDepth).toBe(0);
    });

    it("reports a throw in a hook as the 'plugin' phase", async () => {
        const handler = vi.fn();
        const sketch = make({
            onError: handler,
            plugins: [
                {
                    name: "broken",
                    afterUpdate: () => {
                        throw new Error("plugin");
                    },
                },
            ],
            update: () => {},
        });
        await sketch.ready;
        frames(2);
        expect(handler.mock.calls[0]?.[1]).toBe("plugin");
    });

    it("tells the plugins about a resize, before the repaint", async () => {
        const calls: string[] = [];
        const sketch = make({
            plugins: [
                {
                    name: "p",
                    resize: (w: number, h: number) => {
                        calls.push(`p ${w}×${h}`);
                    },
                },
            ],
            resize: () => {
                calls.push("resize");
            },
            draw: () => {
                calls.push("draw");
            },
        });
        await sketch.ready;
        sketch.pause();
        calls.length = 0;
        sketch.setSize({ width: 300, height: 150 });
        expect(calls).toEqual(["resize", "p 300×150", "draw"]);
    });
});

describe("debugPlugin", () => {
    const texts = (): string[] => ctxLog.filter(([name]) => name === "fillText").map(([, text]) => text as string);

    it("shows the stats and the pointer guides", async () => {
        const sketch = make({ plugins: [debugPlugin()], update: () => {} });
        await sketch.ready;
        frame();
        record(() => frame());
        expect(texts().join("\n")).not.toMatch(/world/);

        sketch.canvas.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
        sketch.canvas.dispatchEvent(
            new PointerEvent("pointermove", { clientX: 50, clientY: 40, pointerType: "mouse" }),
        );
        record(() => frame());
        const shown = texts().join("\n");
        expect(shown).toMatch(/fps/);
        expect(shown).toMatch(/update .* ms · 1 step/);
        expect(shown).toMatch(/screen .*world/s);
        expect(sketch.graphics.stackDepth).toBe(0);
    });

    it("hides and shows on F3, and only shows what is asked", async () => {
        const debug = debugPlugin({ guides: false });
        const sketch = make({ plugins: [debug] });
        await sketch.ready;
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "F3", key: "F3" }));
        expect(debug.visible).toBe(false);
        record(() => frame());
        expect(texts()).toEqual([]);

        window.dispatchEvent(new KeyboardEvent("keydown", { code: "F3", key: "F3" }));
        record(() => frame());
        expect(texts().some(t => t.includes("fps"))).toBe(true);
        expect(texts().some(t => t.includes("world"))).toBe(false);
    });

    it("averages the update and draw times over its history", async () => {
        let clock = 0;
        vi.spyOn(performance, "now").mockImplementation(() => clock);
        const debug = debugPlugin();
        const sketch = make({
            plugins: [debug],
            update: () => {
                clock += 2;
            },
            draw: () => {
                clock += 5;
            },
        });
        await sketch.ready;
        // the first frame has no step; each entry is recorded once its frame is drawn
        frames(4);
        expect(debug.drawTime).toBe(5);
        expect(debug.updateTime).toBeCloseTo(4 / 3);
    });

    it("counts the plugins added after it", async () => {
        let clock = 0;
        vi.spyOn(performance, "now").mockImplementation(() => clock);
        const debug = debugPlugin();
        const slow: Plugin = {
            name: "slow",
            afterUpdate: () => {
                clock += 3;
            },
            drawHud: () => {
                clock += 7;
            },
        };
        const sketch = make({ plugins: [debug, slow], update: () => {} });
        await sketch.ready;
        frames(3);
        // entries of the first two frames: no step, then one
        expect(debug.updateTime).toBe(1.5);
        expect(debug.drawTime).toBe(7);
        expect([sketch.updateTime, sketch.frameSteps, sketch.drawTime]).toEqual([3, 1, 7]);
    });
});
