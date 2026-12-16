/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { bloom, blur, colorGrading, crt, effect, vignette } from "../../src/webgl/effect";
import { WebglRenderer, type WebglRendererOptions } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl } from "./fake-gl";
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

describe("WebglRenderer effects and the units of the images", () => {
    it("lets go of the images it read, so that the next frame can draw into them", () => {
        const { fake, renderer } = rendererWith({ effects: [effect({ fragment: PASSTHROUGH })] });
        renderer.beginFrame();
        renderer.endFrame();
        const calls = fake.calls.map(call => call.name);
        const last = calls.lastIndexOf("drawArrays");
        const unbinds = fake.calls.slice(last).filter(call => call.name === "bindTexture" && call.args[1] === null);
        expect(unbinds).toHaveLength(2);
    });
});
