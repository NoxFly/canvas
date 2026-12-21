/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as captureModule from "../src/capture/index";
import * as character from "../src/character/index";
import * as controls from "../src/controls/index";
import type { Sketch } from "../src/index";
import * as L from "../src/index";
import * as particles from "../src/particles/index";
import * as pathfinding from "../src/pathfinding/index";
import * as steering from "../src/steering/index";
import * as text from "../src/text/index";
import * as tween from "../src/tween/index";
import * as vehicle from "../src/vehicle/index";
import { ctxLog, record } from "./helpers/env";

const g = globalThis as unknown as Record<string, unknown> & {
    sketch: Sketch | null;
    width: number;
    height: number;
    frameCount: number;
    mouseX: number;
    mouseY: number;
    mouseScreenX: number;
    mouseIsOver: boolean;
    fill: (...args: unknown[]) => unknown;
    circle: (...args: unknown[]) => unknown;
    createCanvas: (w?: number | null, h?: number | null, options?: object) => void;
    frameRate: (rate?: number | null) => number | null;
    isKeyDown: (key: string) => boolean;
    keyAxis: (negative: string, positive: string) => number;
};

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

const calls: string[] = [];

beforeAll(async () => {
    window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        callbacks.set(nextId, cb);
        return nextId++;
    };
    window.cancelAnimationFrame = (id: number): void => {
        callbacks.delete(id);
    };
    Object.assign(g, {
        setup: () => {
            calls.push("setup");
            g.createCanvas(300, 200, { background: "#111", frameRate: 30 });
            // event hooks defined once the sketch exists are called too
            g.click = (): void => {
                calls.push("click");
            };
            g.wheel = (): void => {
                calls.push("wheel");
            };
        },
        update: (dt: number) => {
            calls.push(`update ${dt.toFixed(3)}`);
        },
        draw: (alpha: number, camera: unknown) => {
            calls.push(`draw ${typeof alpha} ${camera === g.sketch?.camera}`);
            g.fill("#ff0000");
            g.circle(0, 0, 10);
        },
        keyDown: (e: KeyboardEvent) => {
            calls.push(`keyDown ${e.code}`);
        },
    });
    await import("../src/global");
    await new Promise(resolve => setTimeout(resolve)); // the default sketch starts after the page is parsed
    await g.sketch?.ready;
});

afterAll(() => {
    g.sketch?.destroy();

    for (const name of ["setup", "update", "draw", "keyDown", "click", "wheel", "pointerDown"]) {
        delete g[name];
    }
});

describe("global mode", () => {
    it("exposes the library as globals", () => {
        expect(g.Color).toBe(L.Color);
        expect(g.Vec2).toBe(L.Vec2);
        expect(g.createSketch).toBe(L.createSketch);
        expect(g.actionMap).toBe(controls.actionMap);
        expect(g.WASD).toBe(controls.WASD);
        expect(g.createParticles).toBe(particles.createParticles);
        expect(g.emitter).toBe(particles.emitter);
        expect(g.textBlock).toBe(text.textBlock);
        expect(g.textTemplate).toBe(text.textTemplate);
        // the DOM class Text stays
        expect(g.Text).toBe(window.Text);
        expect(g.findPath).toBe(pathfinding.findPath);
        expect(g.NavGrid).toBe(pathfinding.NavGrid);
        expect(g.tweens).toBe(tween.tweens);
        expect(g.component).toBe(tween.component);
        expect(g.Crowd).toBe(steering.Crowd);
        expect(g.seek).toBe(steering.seek);
        expect(g.capture).toBe(captureModule.capture);
        expect(g.download).toBe(captureModule.download);
        expect(g.textEffect).toBe(text.textEffect);
        expect(g.spawnText).toBe(text.spawnText);
        expect(g.Label).toBe(text.Label);
        expect(g.BitmapFont).toBe(text.BitmapFont);
        expect(g.loadFont).toBe(text.loadFont);
        // Label, not Text: the DOM class stays
        expect(g.Text).toBe(window.Text);
        expect(g.createCharacter).toBe(character.createCharacter);
        expect(g.Character).toBe(character.Character);
        expect(g.createVehicle).toBe(vehicle.createVehicle);
        expect(g.createCar).toBe(vehicle.createCar);
        expect(g.Wheel).toBe(vehicle.Wheel);
    });

    it("creates a default sketch from the page hooks, sized by createCanvas", () => {
        expect(g.sketch).toBeInstanceOf(L.Sketch);
        expect(calls[0]).toBe("setup");
        expect([g.width, g.height]).toEqual([300, 200]);
        expect(g.sketch?.background).toBe("#111");
        expect(g.frameRate()).toBe(30);
    });

    it("runs update and draw, and draws through the global Graphics methods", () => {
        calls.length = 0;
        const log = record(() => {
            frame(1000 / 30);
            frame(1000 / 30);
        });
        expect(calls).toContain("update 0.017");
        expect(calls).toContain("draw number true");
        expect(log).toContainEqual(["fillStyle=", "#ff0000"]);
        expect(log.some(([name]) => name === "arc")).toBe(true);
        expect(g.frameCount).toBeGreaterThan(0);
        ctxLog.length = 0;
    });

    it("keeps the values live and forwards the input hooks", () => {
        const canvas = g.sketch?.canvas as HTMLCanvasElement;
        canvas.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 300, height: 200 }) as DOMRect;
        canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 50, pointerType: "mouse" }));
        expect([g.mouseScreenX, g.mouseX, g.mouseY, g.mouseIsOver]).toEqual([200, 50, 50, true]);

        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ", key: "a" }));
        expect(calls.at(-1)).toBe("keyDown KeyQ");
        expect(g.isKeyDown("a")).toBe(true);
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyQ", key: "a" }));

        g.createCanvas();
        expect(g.width).toBe(window.innerWidth);
    });

    it("calls the event hooks defined in setup or later, and blocks the scroll for a wheel hook", () => {
        const canvas = g.sketch?.canvas as HTMLCanvasElement;
        canvas.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 300, height: 200 }) as DOMRect;
        canvas.setPointerCapture = (): void => {};
        g.pointerDown = (): void => {
            calls.push("pointerDown");
        };
        calls.length = 0;
        const at = { clientX: 10, clientY: 10, pointerType: "mouse", isPrimary: true };
        canvas.dispatchEvent(new PointerEvent("pointerdown", at));
        canvas.dispatchEvent(new PointerEvent("pointerup", at));
        const wheel = new WheelEvent("wheel", { deltaY: 3, cancelable: true });
        canvas.dispatchEvent(wheel);
        expect(calls).toEqual(["pointerDown", "click", "wheel"]);
        expect(wheel.defaultPrevented).toBe(true);
    });

    it("reads an axis from two keys", () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", key: "d" }));
        expect([g.keyAxis("KeyA", "KeyD"), g.keyAxis("KeyD", "KeyA")]).toEqual([1, -1]);
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d" }));
        expect(g.keyAxis("KeyA", "KeyD")).toBe(0);
    });

    it("validates the size given to createCanvas", () => {
        expect(() => g.createCanvas(100)).toThrow(RangeError);
        expect(() => g.createCanvas(null, 100)).toThrow("both the width and the height");
        expect(() => g.createCanvas(0, 100)).toThrow("positive and finite");
        expect(() => g.createCanvas(100, -1)).toThrow(RangeError);
        expect(() => g.createCanvas(Number.NaN, 100)).toThrow(RangeError);
        expect(() => g.createCanvas(100, Number.POSITIVE_INFINITY)).toThrow(RangeError);
        expect(g.width).toBe(window.innerWidth);
        g.createCanvas(null, null);
        expect(g.width).toBe(window.innerWidth);
    });

    it("takes a background as background() does, a container and input settings", () => {
        const sketch = g.sketch as Sketch;
        const div = document.createElement("div");
        div.id = "stage";
        document.body.append(div);
        Object.defineProperties(sketch.canvas, { clientWidth: { value: 150 }, clientHeight: { value: 90 } });
        g.createCanvas(null, null, { container: "#stage", background: 30, input: { keyboard: "focus" } });
        expect(sketch.canvas.parentElement).toBe(div);
        expect([g.width, g.height]).toEqual([150, 90]);
        expect(record(() => frame(1000 / 30))).toContainEqual(["fillStyle=", L.Color.rgb(30, 30, 30).toCss()]);

        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w" }));
        expect(g.isKeyDown("KeyW")).toBe(false);
        sketch.canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w" }));
        expect(g.isKeyDown("KeyW")).toBe(true);

        g.createCanvas(300, 200, { container: document.body, background: [10, 20, 30], input: { keyboard: "window" } });
        expect(sketch.canvas.parentElement).toBe(document.body);
        expect([g.width, g.height]).toEqual([300, 200]);
        expect(record(() => frame(1000 / 30))).toContainEqual(["fillStyle=", L.Color.rgb(10, 20, 30).toCss()]);
        div.remove();
    });

    it("saves the canvas and an SVG of the default sketch, adding the capture plugin once", async () => {
        const names: string[] = [];
        vi.stubGlobal("URL", { createObjectURL: (): string => "blob:test", revokeObjectURL: (): void => undefined });

        vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement): void {
            names.push(this.download);
        });

        vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done: BlobCallback): void => {
            done(new Blob(["png"], { type: "image/png" }));
        });

        const save = g.saveCanvas as (name?: string) => Promise<void>;
        const saveSvg = g.saveSvg as (name?: string) => Promise<void>;
        const saved = save("shot");
        frame(1000 / 30);
        await saved;
        await saveSvg("art");
        expect(names).toEqual(["shot.png", "art.svg"]);
        const plugins = (g.sketch as Sketch).plugins.filter((p: { name: string }) => p.name.startsWith("capture"));
        expect(plugins).toHaveLength(1);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("records a GIF and a zip of frames of the default sketch", async () => {
        const names: string[] = [];
        vi.stubGlobal("URL", { createObjectURL: (): string => "blob:test", revokeObjectURL: (): void => undefined });

        vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement): void {
            names.push(this.download);
        });

        vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done: BlobCallback): void => {
            done(new Blob(["png"], { type: "image/png" }));
        });

        const run = async (saving: Promise<void>): Promise<void> => {
            for (let i = 0; i < 10; i++) {
                await new Promise(resolve => {
                    setTimeout(resolve, 0);
                });

                frame();
            }

            await saving;
        };

        const saveGif = g.saveGif as (name: string, seconds: number, options: object) => Promise<void>;
        const saveFrames = g.saveFrames as (name: string, frames: number) => Promise<void>;
        await run(saveGif("loop", 0.1, { width: 4 }));
        await run(saveFrames("shots", 2));
        expect(names).toEqual(["loop.gif", "shots.zip"]);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
});
