/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Test environment for the characterization tests.
 * happy-dom has no 2D canvas: the context is a recording fake, so each test can
 * snapshot the exact sequence of calls and property writes the library makes.
 */
import { type MockInstance, vi } from "vitest";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { Graphics } from "../../src/render/graphics";

export type CtxEntry = [string, ...unknown[]];

/** Calls (`[name, ...args]`) and property writes (`['name=', value]`) made on the fake context, in order. */
export const ctxLog: CtxEntry[] = [];

const g = globalThis as Record<string, unknown>;

for (const name of ["CanvasGradient", "CanvasPattern", "CanvasRenderingContext2D", "Path2D"]) {
    g[name] ??= class {};
}

const GradientCtor = g.CanvasGradient as new () => object;
const PatternCtor = g.CanvasPattern as new () => object;
const ContextCtor = g.CanvasRenderingContext2D as new () => object;

/** Return values of the context methods that must return something. */
// biome-ignore lint/suspicious/noExplicitAny: each fake mirrors a different context method signature
const returns: Record<string, (...args: any[]) => unknown> = {
    measureText: (txt: string) => ({ width: txt.length * 6 }),
    getLineDash: () => [4, 2],
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => true,
    isPointInStroke: () => false,
    createLinearGradient: (...args: unknown[]) => {
        const gradient = Object.assign(new GradientCtor(), {
            args,
            stops: [] as unknown[][],
            addColorStop(offset: number, color: string): void {
                this.stops.push([offset, color]);
            },
        });
        return gradient;
    },
    createPattern: (_image: unknown, repetition: string) => Object.assign(new PatternCtor(), { repetition }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
    }),
};

type FakeCtxTarget = Record<string | symbol, unknown>;

export const fakeCtx = new Proxy(Object.create(ContextCtor.prototype) as FakeCtxTarget, {
    get: (target: FakeCtxTarget, key: string | symbol): unknown => {
        if (typeof key === "symbol" || Object.hasOwn(target, key)) {
            return target[key];
        }

        if (key === "constructor") {
            return ContextCtor;
        }

        return (...args: unknown[]): unknown => {
            ctxLog.push([key, ...args]);
            return returns[key]?.(...args);
        };
    },
    set: (target: FakeCtxTarget, key: string | symbol, value: unknown): boolean => {
        if (typeof key === "string") {
            ctxLog.push([`${key}=`, value]);
        }

        target[key] = value;
        return true;
    },
});

HTMLCanvasElement.prototype.getContext = (() => fakeCtx) as unknown as HTMLCanvasElement["getContext"];

/** Empties the context log. */
export function clearCtxLog(): void {
    ctxLog.length = 0;
}

/** Runs `fn` and returns only the context entries it produced; an error ends the log as `['!throws', message]`. */
export function record(fn: () => unknown): CtxEntry[] {
    clearCtxLog();

    try {
        fn();
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        ctxLog.push(["!throws", message]);
    }

    return [...ctxLog];
}

/** Result of `fn`, or the message of the error it throws: lets a snapshot pin down failures too. */
export function probe(fn: () => unknown): { value: unknown } | { throws: string } {
    try {
        return { value: fn() };
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return { throws: message };
    }
}

/** Deterministic Math.random (mulberry32), so seeds, noise and UUIDs can be snapshotted. */
export function seedRandom(seed = 42): MockInstance<() => number> {
    let a = seed >>> 0;
    return vi.spyOn(Math, "random").mockImplementation(() => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        return unit;
    });
}

/** Sets window.devicePixelRatio. */
export function setPixelRatio(ratio: number): void {
    Object.defineProperty(window, "devicePixelRatio", { value: ratio, configurable: true });
}

/** A `Graphics` over a 2D renderer on the fake context, sized in CSS pixels at `pixelRatio`. */
export function createGraphics(width = 0, height = 0, pixelRatio = 1): Graphics {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    const graphics = new Graphics(new Canvas2dRenderer(canvas), width, height);
    return graphics.setViewport(width, height, pixelRatio);
}
