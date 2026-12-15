/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sketch } from "../src/index";
import * as L from "../src/index";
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

    for (const name of ["setup", "update", "draw", "keyDown"]) {
        delete g[name];
    }
});

describe("global mode", () => {
    it("exposes the library as globals", () => {
        expect(g.Color).toBe(L.Color);
        expect(g.Vec2).toBe(L.Vec2);
        expect(g.createSketch).toBe(L.createSketch);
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
});
