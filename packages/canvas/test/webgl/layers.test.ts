/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blur, dropShadow, grayscale, outline } from "../../src/filters/index";
import { type FilterChain, filterChain, type LayerSpec } from "../../src/render/filter";
import { sobel } from "../../src/shaders/index";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl, type GlCall } from "./fake-gl";
import "../helpers/env";

let fake: FakeGl;
let renderer: WebglRenderer;

beforeEach(() => {
    fake = createFakeGl();
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    renderer = new WebglRenderer(canvas, fake.gl);
    renderer.beginFrame();
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** A group with these settings: no filter, the blend mode of the state, opaque, bounds unknown. */
function group(spec: Partial<LayerSpec> = {}): LayerSpec {
    return { filter: null, blend: null, alpha: 1, bounds: null, ...spec };
}

/** The values given to a uniform, call after call. */
function uniform(method: string, name: string): unknown[][] {
    return fake
        .named(method)
        .filter((call: GlCall): boolean => (call.args[0] as { name: string } | null)?.name === name)
        .map((call: GlCall): unknown[] => call.args.slice(1));
}

/** The fragment shaders compiled, in order. */
function fragments(): string[] {
    return fake
        .named("shaderSource")
        .map((call: GlCall): string => call.args[1] as string)
        .filter((source: string): boolean => source.includes("outColor"));
}

/** The sizes of the textures made, in order. */
function textures(): number[][] {
    return fake.named("texImage2D").map((call: GlCall): number[] => [call.args[3] as number, call.args[4] as number]);
}

describe("WebglRenderer layers of the filters", () => {
    it("draws the shapes that follow one another under a blur in one layer, then its passes", () => {
        const chain = filterChain([blur(4)]) as FilterChain;
        renderer.setFilter(chain);
        renderer.circle(50, 50, 10);
        renderer.rect(60, 40, 20, 20);
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced").map((call: GlCall): unknown => call.args[3])).toEqual([2]);
        // two reductions, the horizontal and the vertical pass, the last one put down on the canvas
        expect(fake.named("drawArrays")).toHaveLength(4);
        // what was drawn is copied out of the layer, which has the size of the canvas and its margin
        expect(renderer.stats).toEqual({ layers: 1, passes: 4, copies: 1 });
        expect(fake.named("blitFramebuffer")).toHaveLength(1);
        expect(uniform("uniform1f", "uLayerAlpha").at(-1)).toEqual([1]);
    });

    it("opens no layer for color filters, nor when the filters are off", () => {
        const shadow = dropShadow();
        renderer.setFilter(filterChain([grayscale(), shadow]));
        shadow.enabled = false;
        renderer.setFilter(filterChain([grayscale(), shadow]));
        renderer.circle(50, 50, 10);
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(0);
        expect(fake.named("drawArrays")).toHaveLength(0);
    });

    it("closes the layer when the filters change, and at a restore() under it", () => {
        const soft = filterChain([blur(2)]);
        const ring = filterChain([outline()]);
        renderer.save();
        renderer.setFilter(soft);
        renderer.circle(20, 20, 5);
        renderer.setFilter(ring);
        renderer.circle(40, 20, 5);
        renderer.restore();
        expect(renderer.stats.layers).toBe(2);
        const composed = fake.named("drawArrays").length;
        expect(composed).toBeGreaterThan(0);
        renderer.circle(60, 20, 5);
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(2);
        expect(fake.named("drawArrays")).toHaveLength(composed);
    });

    it("draws nothing for an empty layer", () => {
        renderer.beginLayer?.(group({ filter: filterChain([blur(4)]) }));
        renderer.endLayer?.();
        renderer.endFrame();
        expect(renderer.stats).toEqual({ layers: 1, passes: 0, copies: 0 });
        expect(fake.named("drawArrays")).toHaveLength(0);
    });

    it("drops what is drawn in a layer that cannot show", () => {
        renderer.beginLayer?.(group({ bounds: { x0: 300, y0: 10, x1: 340, y1: 30 } }));
        renderer.circle(320, 20, 5);
        renderer.endLayer?.();
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(1);
        expect(fake.named("drawArraysInstanced")).toHaveLength(0);
        expect(fake.named("drawArrays")).toHaveLength(0);
    });
});

describe("WebglRenderer groups", () => {
    it("makes the layer of the bounds grown by the margin of the filters, rounded up, and puts it down at its opacity", () => {
        renderer.setAlpha(0.5);
        renderer.beginLayer?.(
            group({
                filter: filterChain([outline({ width: 2 })]),
                alpha: 0.5,
                bounds: { x0: 20, y0: 30, x1: 50, y1: 40 },
            }),
        );
        expect(renderer.alpha).toBe(1);
        renderer.rect(20, 30, 30, 10);
        renderer.endLayer?.();
        expect(renderer.alpha).toBe(0.5);
        renderer.endFrame();
        // 34 × 14 pixels, rounded up to 48 × 16: no copy, the bounds were given
        expect(textures()).toContainEqual([48, 16]);
        expect(renderer.stats).toEqual({ layers: 1, passes: 1, copies: 0 });
        expect(uniform("uniform1f", "uLayerAlpha").at(-1)).toEqual([0.25]);
        // the canvas where it is in the layer: its lower-left corner at (18, 100 - 28 - 16)
        expect(fake.named("viewport").map((call: GlCall): unknown[] => call.args)).toContainEqual([-18, -56, 200, 100]);
        expect(uniform("uniform2f", "uOrigin")[0]).toEqual([18, 56]);
    });

    it("puts down a group without filter in one pass, in its blend mode", () => {
        renderer.beginLayer?.(group({ blend: "multiply" }));
        renderer.circle(50, 50, 10);
        renderer.endLayer?.();
        renderer.endFrame();
        expect(renderer.stats.passes).toBe(1);
        const source = fragments().at(-1) as string;
        expect(source).toContain("vec4 color = colorFilter(effect(vUv) * uLayerAlpha);");
        expect(fake.named("blendFuncSeparate").at(-1)?.args).toEqual(
            ["DST_COLOR", "ONE_MINUS_SRC_ALPHA", "ONE", "ONE_MINUS_SRC_ALPHA"].map(
                (name: string): unknown => (fake.gl as unknown as Record<string, unknown>)[name],
            ),
        );
    });

    it("applies the color filters of a group to its layer, and those of the state after its own", () => {
        renderer.setFilter(filterChain([grayscale()]));
        renderer.beginLayer?.(group({ filter: filterChain([outline()]) }));
        renderer.circle(50, 50, 10);
        renderer.endLayer?.();
        renderer.endFrame();
        // the circle is drawn as it is in the group; the outline, then the gray, when it is put down
        expect(uniform("uniform4f", "uColorBias")[0]).toEqual([0, 0, 0, 0]);
        expect(uniform("uniform4f", "uColorBias").at(-1)).toEqual([0, 0, 0, 1]);
        expect(renderer.stats.passes).toBe(1);
    });

    it("nests", () => {
        renderer.beginLayer?.(group({ alpha: 0.5 }));
        renderer.beginLayer?.(group({ filter: filterChain([blur(1)]) }));
        renderer.circle(50, 50, 10);
        renderer.endLayer?.();
        renderer.circle(80, 50, 10);
        renderer.endLayer?.();
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(2);
        expect(fake.named("drawArraysInstanced")).toHaveLength(2);
        expect(uniform("uniform1f", "uLayerAlpha").at(-1)).toEqual([0.5]);
    });
});

describe("WebglRenderer advanced blend modes", () => {
    it("draws them through a layer put down with a copy of the backdrop", () => {
        renderer.setBlendMode("overlay");
        renderer.circle(50, 50, 10);
        renderer.circle(60, 50, 10);
        renderer.endFrame();
        expect(renderer.stats).toEqual({ layers: 1, passes: 1, copies: 2 });
        // the copy of what was drawn, then the one of the canvas under it
        const reads = fake
            .named("bindFramebuffer")
            .filter(
                (call: GlCall): boolean =>
                    call.args[0] === (fake.gl as unknown as Record<string, unknown>).READ_FRAMEBUFFER,
            )
            .map((call: GlCall): unknown => call.args[1]);
        expect(reads.filter((read: unknown): boolean => read !== null)).toHaveLength(1);
        const source = fragments().at(-1) as string;
        expect(source).toContain("color = blendBackdrop(color);");
        expect(source).toContain("hardLight(s, b)");
    });

    it("shares the layer between the drawings in the same mode, not with the next mode", () => {
        renderer.setBlendMode("hue");
        renderer.circle(50, 50, 10);
        renderer.circle(60, 50, 10);
        renderer.setBlendMode("color");
        renderer.circle(70, 50, 10);
        renderer.setBlendMode("normal");
        renderer.circle(80, 50, 10);
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(2);
        expect(fake.named("drawArraysInstanced").map((call: GlCall): unknown => call.args[3])).toEqual([2, 1, 1]);
    });

    it("warns once for a mode neither the GPU nor a layer can do", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        renderer.setBlendMode("copy");
        renderer.setBlendMode("copy");
        expect(warn).toHaveBeenCalledTimes(1);
    });
});

describe("WebglRenderer passes", () => {
    it("runs an effect of /shaders on an object, its margin around it", () => {
        renderer.setFilter(filterChain([sobel()]));
        renderer.rect(40, 40, 20, 20);
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(1);
        expect(
            fragments().some((source: string): boolean => source.includes("colorFilter(effect(vUv) * uLayerAlpha)")),
        ).toBe(true);
        // the rectangle (2 pixels of smooth edge around it) and 1 pixel of margin, in a copy rounded up to 32
        expect(textures()).toContainEqual([32, 32]);
    });

    it("follows the contract of the programs that draw into the scene", () => {
        renderer.setFilter(filterChain([blur(2)]));
        renderer.circle(50, 50, 10);
        renderer.setBlendMode("difference");
        renderer.circle(50, 50, 10);
        renderer.endFrame();
        const passes = fragments().filter((source: string): boolean => source.includes("uLayerAlpha"));
        expect(passes.length).toBeGreaterThan(1);

        for (const source of passes) {
            const main = source.slice(source.indexOf("void main()"));
            expect(source).toContain("layout(location = 0) out vec4 outColor;");
            expect(source).toContain("#ifdef NOX_NORMALS");
            expect(main.split("outColor =")).toHaveLength(2);
            expect(main).not.toMatch(/\breturn\b/);
        }
    });

    it("lets go of its layers when the context is lost, and draws them again once it is back", () => {
        renderer.setFilter(filterChain([blur(2)]));
        renderer.circle(50, 50, 10);
        renderer.canvas.dispatchEvent(new Event("webglcontextlost"));
        renderer.circle(60, 50, 10);
        expect(() => renderer.endFrame()).not.toThrow();
        renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
        const before = fake.named("drawArrays").length;
        renderer.beginFrame();
        renderer.circle(50, 50, 10);
        renderer.endFrame();
        expect(renderer.stats.layers).toBe(1);
        expect(fake.named("drawArrays").length).toBeGreaterThan(before);
    });

    it("skips, with a warning, an effect of an object only given to the whole screen", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        const other = new WebglRenderer(canvas, fake.gl, { effects: [dropShadow()] });
        const before = fake.named("drawArrays").length;
        other.beginFrame();
        other.circle(50, 50, 10);
        other.endFrame();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"dropShadow" only applies to an object'));
        expect(fake.named("drawArrays")).toHaveLength(before);
    });

    it("applies a filter of /filters to the whole screen", () => {
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        const other = new WebglRenderer(canvas, fake.gl, { effects: [blur(2), grayscale()] });
        const before = fake.named("drawArrays").length;
        other.beginFrame();
        other.circle(50, 50, 10);
        other.endFrame();
        // the passes of the blur, the gray in the last one
        expect(fake.named("drawArrays").length - before).toBe(other.stats.passes);
        expect(uniform("uniform4f", "uColorBias").at(-1)).toEqual([0, 0, 0, 1]);
    });
});
