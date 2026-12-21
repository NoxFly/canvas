/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import type { FilterSource } from "../../src/render/filter";
import { type Effect, effect } from "../../src/webgl/effect";
import { bloom, blur, chromaticAberration, colorGrading, crt, pixelate, vignette } from "../../src/webgl/effects";
import { createTarget } from "../../src/webgl/post-process";
import { SCRATCH_UNIT } from "../../src/webgl/shaders";
import { WebglRenderer, type WebglRendererOptions } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl, type GlCall } from "./fake-gl";
import "../helpers/env";

const PASSTHROUGH = "vec4 effect(vec2 uv) { return texture(uScene, uv); }";

function rendererWith(options: WebglRendererOptions): { fake: FakeGl; renderer: WebglRenderer } {
    const fake = createFakeGl();
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    return { fake, renderer: new WebglRenderer(canvas, fake.gl, options) };
}

/** The framebuffers bound, in order (`null` is the canvas). */
function bound(fake: FakeGl): unknown[] {
    return fake.named("bindFramebuffer").map(call => call.args[1]);
}

describe("effect()", () => {
    it("makes an effect that is on, with its uniforms", () => {
        const e = effect({ fragment: PASSTHROUGH, uniforms: { uAmount: 2 } });
        expect(e.enabled).toBe(true);
        expect(e.uniforms).toEqual({ uAmount: 2 });
        expect(e.passes).toHaveLength(1);
    });

    it("refuses a fragment without effect(vec2), and the reserved names", () => {
        expect(() => effect({ fragment: "void main() {}" })).toThrow("vec4 effect(vec2 uv)");
        expect(() => effect({ fragment: PASSTHROUGH, uniforms: { uScene: 1 } })).toThrow('"uScene"');
        expect(() => effect({ fragment: PASSTHROUGH, uniforms: { uTexel: 1 } })).toThrow('"uTexel"');
        expect(() => effect({ fragment: PASSTHROUGH, uniforms: { v: [1] } })).toThrow("2, 3 or 4");
    });
});

describe("provided effects", () => {
    it("blurs in two passes at the size of the canvas for a small radius, and on a smaller image for a large one", () => {
        expect(blur({ radius: 1 }).passes.map(pass => pass.scale)).toEqual([1, 1]);
        const large = blur({ radius: 12 }).passes.map(pass => pass.scale);
        expect(large[0]).toBe(0.5);
        expect(large.at(-1)).toBe(1);
        expect(Math.min(...large)).toBeLessThan(0.5);
    });

    it("makes bloom of a bright pass, a blur and a pass that adds the result to the image", () => {
        const e = bloom();
        expect(e.passes[0]?.scale).toBe(0.5);
        expect(e.passes.at(-1)?.scale).toBe(1);
        expect(e.passes.at(-1)?.fragment).toContain("uSource");
        expect(Object.keys(e.uniforms)).toEqual(["uThreshold", "uIntensity"]);
    });

    it("gives the options as uniforms", () => {
        expect(vignette({ intensity: 0.9 }).uniforms.uIntensity).toBe(0.9);
        expect(colorGrading({ saturation: 0 }).uniforms.uSaturation).toBe(0);
        expect(crt().uniforms.uScanlines).toBe(0.3);
    });
});

describe("WebglRenderer effects", () => {
    it("draws the world into an image, then the effects on the canvas", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        // the world goes to the image, the last pass to the canvas
        expect(bound(fake).at(-1)).toBeNull();
        expect(bound(fake).filter(framebuffer => framebuffer !== null).length).toBeGreaterThan(0);
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
        expect(fake.named("drawArrays")).toHaveLength(1);
    });

    it("draws nothing more without effects, or when they are all off", () => {
        const off = effect({ fragment: PASSTHROUGH });
        off.enabled = false;

        for (const effects of [[], [off]]) {
            const { fake, renderer } = rendererWith({ effects });
            renderer.beginFrame();
            renderer.circle(0, 0, 5);
            renderer.endFrame();
            expect(fake.named("bindFramebuffer").filter(call => call.args[1] !== null)).toHaveLength(0);
            expect(fake.named("drawArrays")).toHaveLength(0);
        }
    });

    it("runs every pass of every effect, the last one on the canvas", () => {
        const { fake, renderer } = rendererWith({ effects: [bloom(), vignette()] });
        const passes = bloom().passes.length + 1;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("drawArrays")).toHaveLength(passes);
        // only the last pass is drawn on the canvas
        const toCanvas = fake.calls.filter(call => call.name === "bindFramebuffer" && call.args[1] === null);
        expect(toCanvas.length).toBeGreaterThanOrEqual(1);
    });

    it("applies the effects at endScene(), so that what follows is drawn over their result", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endScene();
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        const order = fake.calls
            .filter(call => call.name === "drawArraysInstanced" || call.name === "drawArrays")
            .map(call => call.name);
        expect(order).toEqual(["drawArraysInstanced", "drawArrays", "drawArraysInstanced"]);
    });

    it("leaves the HUD to the effects with effectsOnHud", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })], effectsOnHud: true });
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endScene();
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        const order = fake.calls
            .filter(call => call.name === "drawArraysInstanced" || call.name === "drawArrays")
            .map(call => call.name);
        expect(order).toEqual(["drawArraysInstanced", "drawArrays"]);
    });

    it("makes the images again when the canvas changes size, and not before", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.endFrame();
        const made = fake.named("createFramebuffer").length;
        renderer.beginFrame();
        renderer.endFrame();
        expect(fake.named("createFramebuffer")).toHaveLength(made);
        renderer.resize(300, 150);
        renderer.beginFrame();
        renderer.endFrame();
        expect(fake.named("createFramebuffer").length).toBeGreaterThan(made);
        expect(fake.named("deleteFramebuffer").length).toBeGreaterThan(0);
    });

    it("skips an effect that does not compile, with a warning, and draws the world as it is", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const sources = new WeakMap<object, string>();
        const fake = createFakeGl();
        const gl = new Proxy(fake.gl, {
            get(target: WebGL2RenderingContext, key: string | symbol): unknown {
                if (key === "shaderSource") {
                    return (object: object, source: string): void => {
                        sources.set(object, source);
                    };
                }

                if (key === "getShaderParameter") {
                    return (object: object): boolean => !sources.get(object)?.includes("nope");
                }

                if (key === "getShaderInfoLog") {
                    return (): string => "ERROR: 0:100: 'nope' : undeclared identifier";
                }

                return Reflect.get(target, key) as unknown;
            },
        });
        const bad = effect({ fragment: "vec4 effect(vec2 uv) { return nope; }" });
        const canvas = document.createElement("canvas");
        const renderer = new WebglRenderer(canvas, gl, { effects: [bad] });
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(fake.named("drawArrays")).toHaveLength(0);
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
        warn.mockRestore();
    });

    it("builds its programs again after a lost context, and lets go of them on destroy", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.endFrame();
        const programs = fake.named("createProgram").length;
        renderer.canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
        renderer.beginFrame();
        renderer.endFrame();
        // the two programs of the renderer, and the one of the effect
        expect(fake.named("createProgram")).toHaveLength(programs + 3);
        renderer.destroy();
        expect(fake.named("deleteTexture").length).toBeGreaterThan(0);
    });
});

describe("effects as filters (FilterSource)", () => {
    const context = { pixelRatio: 2, yUp: true, width: 200, height: 100 };

    it("is a FilterSource, with typed uniforms", () => {
        const sources: FilterSource[] = [bloom(), blur(), vignette(), effect({ fragment: PASSTHROUGH })];
        expect(sources).toHaveLength(4);
        const glow = bloom();
        glow.uniforms.uIntensity = 2;
        // @ts-expect-error: a misspelled uniform does not compile
        glow.uniforms.uIntensty = 2;
        const typed: Effect<{ uAmount: number }> = effect({ fragment: PASSTHROUGH, uniforms: { uAmount: 1 } });
        expect(typed.uniforms.uAmount).toBe(1);
    });

    it("names each provided effect, and says which ones only make sense on the whole screen", () => {
        const all = [blur(), bloom(), vignette(), colorGrading(), chromaticAberration(), pixelate(), crt()];
        expect(all.map(e => e.name)).toEqual([
            "blur",
            "bloom",
            "vignette",
            "colorGrading",
            "chromaticAberration",
            "pixelate",
            "crt",
        ]);
        expect(all.map(e => e.scope)).toEqual(["any", "any", "screen", "any", "screen", "any", "screen"]);
        expect(effect({ fragment: PASSTHROUGH }).name).toBe("effect");
        expect(effect({ fragment: PASSTHROUGH, name: "sepia", scope: "object" }).scope).toBe("object");
    });

    it("gives the margin of a blur in CSS pixels, three times its radius, and its Canvas2D filter", () => {
        const soft = blur({ radius: 6 });
        expect(soft.margin?.(soft.uniforms, context)).toBe(9);
        expect(soft.canvas2d?.css?.(soft.uniforms, context)).toBe("blur(6px)");
        const glow = bloom({ radius: 4 });
        expect(glow.margin?.(glow.uniforms, context)).toBe(6);
        expect(vignette().margin).toBeUndefined();
    });

    it("gives the color grade as a matrix equal to its GLSL", () => {
        const grade = colorGrading({ exposure: 1.2, contrast: 1.3, saturation: 0.6, tint: [1, 0.9, 0.8] });
        const matrix = new Float32Array(20);
        expect(grade.color?.(grade.uniforms, matrix)).toBe(true);
        const luma = (c: number[]): number =>
            0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);

        // the GLSL of colorGrading, in JavaScript (without the clamp)
        const glsl = (c: number[]): number[] => {
            const u = grade.uniforms;
            const exposed = c.map(v => (v * u.uExposure - 0.5) * u.uContrast + 0.5);
            const grey = luma(exposed);
            return exposed.map((v, i) => (grey + (v - grey) * u.uSaturation) * (u.uTint[i] as number));
        };

        for (const color of [
            [0.2, 0.5, 0.9],
            [1, 0, 0],
            [0.4, 0.4, 0.4],
        ]) {
            const expected = glsl(color);

            for (let row = 0; row < 3; row++) {
                const r = row * 5;
                const value =
                    (matrix[r] as number) * (color[0] as number)
                    + (matrix[r + 1] as number) * (color[1] as number)
                    + (matrix[r + 2] as number) * (color[2] as number)
                    + (matrix[r + 4] as number);
                expect(value).toBeCloseTo(expected[row] as number, 5);
            }
        }

        // the alpha row keeps the alpha, the color rows do not read it
        expect(Array.from(matrix.slice(15))).toEqual([0, 0, 0, 1, 0]);
        expect([matrix[3], matrix[8], matrix[13]]).toEqual([0, 0, 0]);
    });

    it("refuses uOrigin and uPixelRatio as uniforms, and aligns pixelate on uOrigin", () => {
        expect(() => effect({ fragment: PASSTHROUGH, uniforms: { uOrigin: [0, 0] } })).toThrow('"uOrigin"');
        expect(() => effect({ fragment: PASSTHROUGH, uniforms: { uPixelRatio: 1 } })).toThrow('"uPixelRatio"');
        expect(pixelate().passes[0]?.fragment).toContain("uOrigin + uv * uResolution");
    });

    it("refuses an #include left in the code", () => {
        const code = `#include <fbm>\n${PASSTHROUGH}`;
        expect(() => effect({ fragment: code })).toThrow("resolveIncludes()");
    });
});

describe("WebglRenderer effects: uOrigin, uPixelRatio and shared programs", () => {
    it("sends uOrigin (0, 0) to every pass and to the shapes, and uPixelRatio to every pass", () => {
        const { fake, renderer } = rendererWith({ effects: [bloom()] });
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        const named = (method: string, name: string): unknown[][] =>
            fake
                .named(method)
                .filter(call => (call.args[0] as { name: string } | null)?.name === name)
                .map(call => call.args.slice(1));
        const passes = fake.named("drawArrays").length;
        // the passes, and the batch of the circle
        expect(named("uniform2f", "uOrigin")).toEqual(Array.from({ length: passes + 1 }, () => [0, 0]));
        expect(named("uniform1f", "uPixelRatio")).toHaveLength(passes);
        const sources = fake.named("shaderSource").map(call => call.args[1] as string);
        expect(sources.some(source => source.includes("uniform vec2 uOrigin;"))).toBe(true);
    });

    it("compiles one program for two effects with the same code, and deletes it once", () => {
        const { fake, renderer } = rendererWith({ effects: [vignette(), vignette({ intensity: 0.9 })] });
        const before = fake.named("createProgram").length;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(before + 1);
        expect(fake.named("drawArrays")).toHaveLength(2);
        const deleted = fake.named("deleteProgram").length;
        renderer.destroy();
        // the two programs of the renderer, and the one of the two vignettes
        expect(fake.named("deleteProgram")).toHaveLength(deleted + 3);
    });
});

describe("WebglRenderer effects and the units of the images", () => {
    it("lets go of the images it read, so that the next frame can draw into them", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.endFrame();
        const calls = fake.calls.map(call => call.name);
        const last = calls.lastIndexOf("drawArrays");
        const unbinds = fake.calls.slice(last).filter(call => call.name === "bindTexture" && call.args[1] === null);
        // the image of the scene, the source of the pass, the normals of the scene, the backdrop of a blend mode
        expect(unbinds).toHaveLength(4);
    });

    it("makes the images on the scratch unit and leaves them unbound, whatever unit a batch left active", () => {
        const fake = createFakeGl();
        const gl = fake.gl;
        gl.activeTexture(gl.TEXTURE0 + 1);
        fake.calls.length = 0;
        createTarget(gl, 4, 4, { normals: true });
        const units = fake.named("activeTexture").map((call: GlCall) => call.args[0]);
        const binds = fake.named("bindTexture").map((call: GlCall) => call.args[1]);
        // bound on unit 1, the image of the scene would be read by the batch drawn into it: a feedback loop
        expect(new Set(units)).toEqual(new Set([gl.TEXTURE0 + SCRATCH_UNIT]));
        expect(binds.at(-1)).toBeNull();
        expect(binds.filter((texture: unknown) => texture === null)).toHaveLength(2);
    });
});
