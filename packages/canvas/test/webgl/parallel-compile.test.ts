/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyCanvas } from "../../src/render/canvas-factory";
import type { Graphics } from "../../src/render/graphics";
import { shader } from "../../src/render/shader";
import { createSketch, type Sketch } from "../../src/sketch/sketch";
import { vignette } from "../../src/webgl/index";
import { packRgba } from "../../src/webgl/instance-batch";
import { createTarget } from "../../src/webgl/passes";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

/** `COMPLETION_STATUS_KHR`: far from the numbers the fake gives the other constants. */
const COMPLETION = 0x91b1;

/**
 * A fake context with `KHR_parallel_shader_compile`: the driver is done when `driver.done` says so. With `fences`, it
 * has fences too, signaled when `driver.caughtUp` says so.
 */
interface ParallelGl {
    fake: FakeGl;
    gl: WebGL2RenderingContext;
    driver: { done: boolean; caughtUp: boolean };
    /** The queries that wait for the driver: whether a shader compiled, whether a program linked. */
    statusQueries(): number;
}

/** `fail`: the shaders whose source holds it do not compile. */
function parallelGl(fail: string | null = null, fences = false): ParallelGl {
    const fake = createFakeGl();
    const driver = { done: false, caughtUp: false };
    const sources = new WeakMap<object, string>();
    const broken = new WeakSet<object>();
    const gl = new Proxy(fake.gl, {
        get(target: WebGL2RenderingContext, key: string | symbol): unknown {
            const original = Reflect.get(target, key) as unknown;

            if (typeof original !== "function") {
                return original;
            }

            const call = original as (...args: unknown[]) => unknown;

            if (key === "getExtension") {
                return (name: string): unknown => {
                    call(name);
                    return name === "KHR_parallel_shader_compile"
                        ? { COMPLETION_STATUS_KHR: COMPLETION }
                        : { loseContext: (): void => {} };
                };
            }

            if (key === "shaderSource") {
                return (object: object, source: string): void => {
                    call(object, source);
                    sources.set(object, source);
                };
            }

            if (key === "attachShader") {
                return (program: object, object: object): void => {
                    call(program, object);

                    if (fail !== null && sources.get(object)?.includes(fail)) {
                        broken.add(program);
                    }
                };
            }

            if (key === "fenceSync" && fences) {
                return (...args: unknown[]): object => {
                    call(...args);
                    return { fence: true };
                };
            }

            if (key === "getSyncParameter") {
                return (...args: unknown[]): number => {
                    call(...args);
                    return driver.caughtUp ? fake.gl.SIGNALED : fake.gl.UNSIGNALED;
                };
            }

            if (key === "getShaderParameter") {
                return (object: object, name: number): boolean => {
                    call(object, name);
                    return fail === null || !sources.get(object)?.includes(fail);
                };
            }

            if (key === "getShaderInfoLog") {
                return (): string => `ERROR: 0:200: '${fail}' : undeclared identifier`;
            }

            if (key === "getProgramParameter") {
                return (object: object, name: number): boolean => {
                    call(object, name);
                    return name === COMPLETION ? driver.done : !broken.has(object);
                };
            }

            return call;
        },
    });
    const statusQueries = (): number =>
        fake.named("getShaderParameter").length
        + fake.named("getProgramParameter").filter(entry => entry.args[1] !== COMPLETION).length;
    return { fake, gl, driver, statusQueries };
}

function canvasOf(width = 200, height = 100): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** The color word of the first instance of the last batch sent. */
function lastColor(fake: FakeGl): number | undefined {
    const data = fake.uploads.at(-1);
    return data ? new Uint32Array(data.buffer)[14] : undefined;
}

/** How many times `uTime` was set: only a shader paint drawn with its own program sets it. */
function timeUploads(fake: FakeGl): number {
    return fake.named("uniform1f").filter(entry => (entry.args[0] as { name?: string } | null)?.name === "uTime")
        .length;
}

/** requestAnimationFrame stepped by hand. */
const callbacks = new Map<number, FrameRequestCallback>();
let nextId = 1;

function frame(): void {
    const pending = [...callbacks.values()];
    callbacks.clear();

    for (const cb of pending) {
        cb(performance.now());
    }
}

beforeEach(() => {
    window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        callbacks.set(nextId, cb);
        return nextId++;
    };
    window.cancelAnimationFrame = (id: number): void => {
        callbacks.delete(id);
    };
});

afterEach(() => {
    callbacks.clear();
    vi.restoreAllMocks();
});

describe("WebglRenderer with KHR_parallel_shader_compile", () => {
    it("starts the programs of the scene without waiting for the driver", () => {
        const { fake, gl, statusQueries } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        expect(renderer.parallelCompile).toBe(true);
        expect(fake.named("linkProgram")).toHaveLength(2);
        expect(statusQueries()).toBe(0);
        expect(renderer.compiling).toBe(2);
    });

    it("draws nothing while they compile, asks the driver once a frame without waiting, and clears to the background", () => {
        const { fake, gl, statusQueries } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        renderer.beginFrame();
        renderer.background("#ff0000");
        renderer.circle(10, 20, 5);
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced")).toHaveLength(0);
        expect(statusQueries()).toBe(0);
        // one question to the driver for each of the two programs
        expect(fake.named("getProgramParameter").map(entry => entry.args[1])).toEqual([COMPLETION, COMPLETION]);
        expect(fake.named("clearColor").at(-1)?.args).toEqual([1, 0, 0, 1]);
        expect(fake.named("clear")).toHaveLength(1);
    });

    it("draws once the driver is done", () => {
        const { fake, gl, driver, statusQueries } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        expect(statusQueries()).toBeGreaterThan(0);
        expect(renderer.compiling).toBe(0);
        renderer.circle(10, 20, 5);
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
    });

    it("asks only whether a program linked, and the shaders only when it did not", () => {
        const { fake, gl, driver } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        expect(renderer.compiling).toBe(0);
        expect(fake.named("getShaderParameter")).toHaveLength(0);
        expect(fake.named("getProgramParameter").filter(entry => entry.args[1] !== COMPLETION)).toHaveLength(2);
    });

    it("reads the programs that are done once the GPU process went through a fence", () => {
        const { fake, gl, driver, statusQueries } = parallelGl(null, true);
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        renderer.endFrame();
        // done, but the GPU process may still be busy: a fence is put, nothing is read
        expect(fake.named("fenceSync")).toHaveLength(1);
        expect(statusQueries()).toBe(0);
        expect(renderer.compiling).toBe(2);

        renderer.beginFrame();
        renderer.endFrame();
        expect(fake.named("getSyncParameter")).toHaveLength(1);
        expect(statusQueries()).toBe(0);

        driver.caughtUp = true;
        renderer.beginFrame();
        renderer.circle(10, 20, 5);
        renderer.endFrame();
        expect(fake.named("deleteSync")).toHaveLength(1);
        expect(statusQueries()).toBeGreaterThan(0);
        expect(renderer.compiling).toBe(0);
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
    });

    it("reads a few programs a frame, the first ones started first", () => {
        const { fake, gl, driver } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl, { effects: [vignette()] });
        const programs = fake.named("linkProgram").map(entry => entry.args[0]);
        expect(programs.length).toBeGreaterThan(2);
        driver.done = true;
        // each read takes longer than the budget of a frame
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
        renderer.beginFrame();
        renderer.endFrame();
        const read = (): unknown[] =>
            fake
                .named("getProgramParameter")
                .filter(entry => entry.args[1] !== COMPLETION)
                .map(entry => entry.args[0]);
        expect(read()).toEqual([programs[0]]);
        expect(renderer.compiling).toBe(programs.length - 1);

        renderer.beginFrame();
        renderer.endFrame();
        expect(read()).toEqual([programs[0], programs[1]]);
    });

    it("draws a shader paint with its fallback color while it compiles, then with its program", () => {
        const { fake, gl, driver } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        driver.done = false;
        const water = shader({
            fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 1.0, 1.0); }",
            fallback: "#336699",
        });
        renderer.setStroke(null);
        renderer.setFill(water);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(lastColor(fake)).toBe(packRgba(51, 102, 153, 255));
        expect(renderer.compiling).toBe(2);
        expect(timeUploads(fake)).toBe(0);

        // the fill set while it compiled takes the shader once it is built
        driver.done = true;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(lastColor(fake)).toBe(0xffffffff);
        expect(timeUploads(fake)).toBe(1);
    });

    it("reports a shader that does not compile once the driver is done, with the message of the compiler", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { fake, gl, driver } = parallelGl("nope");
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        driver.done = false;
        const bad = shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return nope; }", fallback: "#336699" });
        renderer.setStroke(null);
        renderer.setFill(bad);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(warn).not.toHaveBeenCalled();

        driver.done = true;
        renderer.beginFrame();
        renderer.setFill(bad);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain("undeclared identifier");
        expect(lastColor(fake)).toBe(packRgba(51, 102, 153, 255));
        expect(fake.named("deleteProgram").length).toBeGreaterThanOrEqual(2);
    });

    it("reports a program of the scene that does not link, and draws nothing", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const { fake, gl, driver } = parallelGl("uViewport");
        const renderer = new WebglRenderer(canvasOf(), gl);
        driver.done = true;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        renderer.beginFrame();
        renderer.endFrame();
        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]?.[0])).toContain("vertex shader");
        expect(fake.named("drawArraysInstanced")).toHaveLength(0);
    });

    it("starts the effects with the renderer, and draws the frames without them until they are built", () => {
        const { fake, gl, driver } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl, { effects: [vignette()] });
        expect(fake.named("createProgram").length).toBeGreaterThan(2);

        renderer.beginFrame();
        renderer.endFrame();
        expect(renderer.stats.passes).toBe(0);

        driver.done = true;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(renderer.stats.passes).toBeGreaterThan(0);
    });

    it("starts a shader paint or an effect handed to precompile()", () => {
        const { fake, gl } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        const before = fake.named("createProgram").length;
        renderer.precompile(shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(1.0); }" }));
        renderer.precompile(vignette());
        expect(fake.named("createProgram").length).toBeGreaterThan(before + 2);
    });

    it("resolves whenCompiled() once the driver is done with every program", async () => {
        const { gl, driver } = parallelGl();
        const renderer = new WebglRenderer(canvasOf(), gl);
        let resolved = false;
        const compiled = renderer.whenCompiled().then(() => {
            resolved = true;
        });
        frame();
        await Promise.resolve();
        expect(resolved).toBe(false);

        driver.done = true;
        // no frame of the sketch is needed: it asks the driver at each frame of the page
        frame();
        await compiled;
        expect(resolved).toBe(true);
    });
});

describe("WebglRenderer without KHR_parallel_shader_compile", () => {
    it("builds every program at once, as before", async () => {
        const fake = createFakeGl();
        const renderer = new WebglRenderer(canvasOf(), fake.gl, { effects: [vignette()] });
        expect(renderer.parallelCompile).toBe(false);
        expect(renderer.compiling).toBe(0);
        // the program of the shapes and the one of the mesh, each asked whether it linked
        expect(fake.named("getProgramParameter")).toHaveLength(2);
        // the effects are built at the first frame, as before
        expect(fake.named("createProgram")).toHaveLength(2);
        renderer.precompile(shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(1.0); }" }));
        expect(fake.named("createProgram")).toHaveLength(2);
        await renderer.whenCompiled();

        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced").length).toBeGreaterThan(0);
    });
});

describe("Sketch compiled", () => {
    const sketches: Sketch[] = [];

    afterEach(() => {
        for (const sketch of sketches.splice(0)) {
            sketch.destroy();
        }
    });

    it("starts the shader paints of setup at once, and resolves after the first frame once nothing compiles", async () => {
        const { fake, gl, driver } = parallelGl();
        let made = 0;
        const sketch = createSketch({
            size: { width: 100, height: 50 },
            pixelRatio: 1,
            renderer: (canvas: AnyCanvas): WebglRenderer => new WebglRenderer(canvas, gl),
            setup: () => {
                made = fake.named("createProgram").length;
                shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }" });
                made = fake.named("createProgram").length - made;
            },
        });
        sketches.push(sketch);
        // its two programs: for the shapes and for the triangles
        expect(made).toBe(2);
        await sketch.ready;

        let resolved = false;
        const compiled = sketch.compiled.then(() => {
            resolved = true;
        });
        frame();
        await Promise.resolve();
        await Promise.resolve();
        expect(sketch.frameCount).toBe(1);
        expect(resolved).toBe(false);

        driver.done = true;
        frame();
        await compiled;
        expect(resolved).toBe(true);
    });

    it("draws a paused sketch again once its programs are built", async () => {
        const { fake, gl, driver } = parallelGl();
        const sketch = createSketch({
            size: { width: 100, height: 50 },
            pixelRatio: 1,
            autoStart: false,
            renderer: (canvas: AnyCanvas): WebglRenderer => new WebglRenderer(canvas, gl),
            draw: (g: Graphics): void => {
                g.fill("#ff0000").circle(0, 0, 10);
            },
        });
        sketches.push(sketch);
        await sketch.start();
        sketch.pause();
        sketch.redraw();
        expect(fake.named("drawArraysInstanced")).toHaveLength(0);

        driver.done = true;
        frame();
        await sketch.compiled;
        expect(fake.named("drawArraysInstanced").length).toBeGreaterThan(0);
    });

    it("does not hand the shader paints made outside setup", () => {
        const { gl } = parallelGl();
        let renderer: WebglRenderer | null = null;
        const sketch = createSketch({
            size: { width: 100, height: 50 },
            renderer: (canvas: AnyCanvas): WebglRenderer => {
                renderer = new WebglRenderer(canvas, gl);
                return renderer;
            },
        });
        sketches.push(sketch);
        const precompile = vi.spyOn(renderer as unknown as WebglRenderer, "precompile");
        shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(1.0); }" });
        expect(precompile).not.toHaveBeenCalled();
    });
});

describe("WebGL work that waits for the GPU process on the first frame", () => {
    it("does not ask whether a target is complete", () => {
        const fake = createFakeGl();
        const target = createTarget(fake.gl, 4, 4, { stencil: true, normals: true });
        expect(target).not.toBeNull();
        expect(fake.named("checkFramebufferStatus")).toHaveLength(0);
    });

    it("does not make the drawing buffer again for the size it has", () => {
        const fake = createFakeGl();
        const canvas = canvasOf(200, 100);
        const renderer = new WebglRenderer(canvas, fake.gl);
        let sizes = 0;
        const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width");

        Object.defineProperty(canvas, "width", {
            get: (): number => width?.get?.call(canvas) as number,
            set: (value: number): void => {
                sizes++;
                width?.set?.call(canvas, value);
            },
        });

        renderer.resize(200, 100);
        expect(sizes).toBe(0);
        expect(fake.named("viewport").at(-1)?.args).toEqual([0, 0, 200, 100]);
        renderer.resize(300, 100);
        expect(sizes).toBe(1);
        expect(canvas.width).toBe(300);
    });

    it("sizes the canvas before the renderer makes its context", () => {
        const seen: number[][] = [];
        const sketch = createSketch({
            size: { width: 120, height: 60 },
            pixelRatio: 2,
            autoStart: false,
            renderer: (canvas: AnyCanvas): WebglRenderer => {
                seen.push([canvas.width, canvas.height]);
                return new WebglRenderer(canvas, createFakeGl().gl);
            },
        });
        expect(seen).toEqual([[240, 120]]);
        expect([sketch.canvas.width, sketch.canvas.height]).toEqual([240, 120]);
        sketch.destroy();
    });
});
