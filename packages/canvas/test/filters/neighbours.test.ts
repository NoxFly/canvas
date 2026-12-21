/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { asFilter, blur, dropShadow, glow, grayscale, outline, pixelate } from "../../src/filters/index";
import {
    FilterChain,
    type FilterContext,
    type FilterMargin,
    type FilterPass,
    type FilterSource,
    filterChain,
    joinChains,
    layerBox,
} from "../../src/render/filter";
import { sobel } from "../../src/shaders/index";
import { advancedMode, blendGlsl } from "../../src/webgl/blend-modes";
import { blur as blurEffect } from "../../src/webgl/effects";

const SCREEN: FilterContext = { pixelRatio: 1, yUp: false, width: 400, height: 300 };
const WORLD: FilterContext = { pixelRatio: 2, yUp: true, width: 400, height: 300 };

/** The passes of a filter in a context. */
function passesOf(source: FilterSource, context: FilterContext): readonly FilterPass[] {
    const passes = source.passes;
    return typeof passes === "function" ? passes(context) : (passes ?? []);
}

/** The margin of a filter, each side. */
function marginOf(source: FilterSource, context: FilterContext): FilterMargin {
    const margin = source.margin?.(source.uniforms, context) ?? 0;
    return typeof margin === "number" ? { left: margin, right: margin, top: margin, bottom: margin } : margin;
}

describe("blur()", () => {
    it("reaches three radii out, and is a CSS blur in device pixels", () => {
        const soft = blur(4);
        expect(marginOf(soft, SCREEN).left).toBe(12);
        expect(soft.canvas2d?.css?.(soft.uniforms, WORLD)).toBe("blur(8px)");
        expect(soft.scope).toBe("any");
    });

    it("halves the image as the radius grows, and gives the same passes for the same reductions", () => {
        const soft = blur(1);
        expect(passesOf(soft, SCREEN)).toHaveLength(2);
        soft.uniforms.uRadius = 4;
        const four = passesOf(soft, SCREEN);
        // two halvings, then the two passes, the last one at full size
        expect(four.map((pass: FilterPass): number => pass.scale)).toEqual([0.5, 0.25, 0.25, 1]);
        soft.uniforms.uRadius = 5;
        expect(passesOf(soft, SCREEN)).toBe(four);
        expect(passesOf(soft, WORLD).length).toBe(5);
    });

    it("leaves the blur() effect one pass shorter than before: its last pass is at full size", () => {
        expect(blurEffect({ radius: 4 }).passes.at(-1)?.scale).toBe(1);
    });
});

describe("dropShadow() and glow()", () => {
    it("reaches out on the side the shadow falls, along the Y axis of the space it is put in", () => {
        const shadow = dropShadow({ x: 4, y: -4, blur: 4 });
        // y -4 in a space whose Y goes up: down on the screen
        const world = marginOf(shadow, { ...WORLD, pixelRatio: 1 });
        expect(world.bottom).toBeGreaterThan(world.top);
        const screen = marginOf(shadow, SCREEN);
        expect(screen.top).toBeGreaterThan(screen.bottom);
        expect(world.right).toBeGreaterThan(world.left);
        expect(shadow.scope).toBe("object");
    });

    it("ends with the pass that moves the shadow up or down, as the space goes", () => {
        const shadow = dropShadow();
        const up = passesOf(shadow, WORLD).at(-1)?.fragment;
        const down = passesOf(shadow, SCREEN).at(-1)?.fragment;
        expect(up).not.toBe(down);
    });

    it("glows three radii around, under the object", () => {
        const halo = glow({ radius: 5, strength: 2 });
        expect(marginOf(halo, SCREEN).top).toBe(15);
        expect(halo.uniforms.uStrength).toBe(2);
        expect(passesOf(halo, SCREEN).at(-1)?.fragment).toContain("uStrength");
    });
});

describe("outline() and pixelate()", () => {
    it("draws a line of 8 pixels at most, around the object only", () => {
        const line = outline({ width: 20, color: "#f00" });
        expect(marginOf(line, SCREEN).left).toBe(8);
        expect(line.uniforms.uColor).toEqual([1, 0, 0, 1]);
        expect(line.scope).toBe("object");
        expect(passesOf(line, SCREEN)).toHaveLength(1);
    });

    it("aligns its blocks on the canvas, with no margin", () => {
        const blocks = pixelate(6);
        expect(blocks.margin).toBeUndefined();
        expect(passesOf(blocks, SCREEN)[0]?.fragment).toContain("uOrigin");
        expect(blocks.uniforms.uSize).toBe(6);
    });
});

describe("asFilter()", () => {
    it("shares the uniforms and enabled of the effect, and gives it a margin and a Canvas2D form", () => {
        const edges = sobel();
        const css = (): string => "contrast(2)";
        const filter = asFilter(edges, { margin: 3, canvas2d: { css } });
        expect(filter.uniforms).toBe(edges.uniforms);
        expect(filter.margin?.(filter.uniforms, SCREEN)).toBe(3);
        expect(filter.canvas2d?.css).toBe(css);
        filter.enabled = false;
        expect(edges.enabled).toBe(false);
        expect(filter.name).toBe("shaders/sobel");
    });

    it("keeps the margin of the effect without one of its own", () => {
        expect(asFilter(sobel()).margin?.(sobel().uniforms, SCREEN)).toBe(1);
    });
});

describe("FilterChain stages", () => {
    it("keeps the color filters before the first stage in the matrix, and those after as stages", () => {
        const chain = new FilterChain([grayscale(), blur(2), grayscale(0.5)]);
        expect(chain.identity).toBe(false);
        expect(chain.layered).toBe(true);
        expect(chain.stages.map((stage: { matrix: Float32Array | null }): boolean => stage.matrix === null)).toEqual([
            true,
            false,
        ]);
        // a group applies its color filters too: they are not drawn into its drawings
        expect(chain.layerStages(true)).toHaveLength(3);
        expect(chain.layerStages(false)).toHaveLength(2);
    });

    it("adds up the margins of its stages, in device pixels", () => {
        const chain = new FilterChain([blur(1), outline({ width: 2 })]);
        expect(chain.margin(WORLD)).toEqual({ left: 10, right: 10, top: 10, bottom: 10 });
    });

    it("joins the filters of a group and those of the state, in that order", () => {
        const first = filterChain([blur(1)]);
        const then = filterChain([grayscale()]);
        const joined = joinChains(first, then);
        expect(joined?.entries.map((entry: FilterSource): string | undefined => entry.name)).toEqual([
            "blur",
            "grayscale",
        ]);
        expect(joinChains(null, then)).toBe(then);
        expect(joinChains(first, null)).toBe(first);
    });
});

describe("layerBox()", () => {
    const none = { left: 0, right: 0, top: 0, bottom: 0 };

    it("is the canvas without bounds, grown by the margin of the other side", () => {
        // what spreads 3 pixels right shows from 3 pixels left of the canvas
        expect(layerBox(null, { left: 2, right: 3, top: 4, bottom: 5 }, 100, 50)).toEqual({
            x0: -3,
            y0: -5,
            x1: 102,
            y1: 54,
        });
    });

    it("is the bounds grown by the margin, inside what can show", () => {
        expect(layerBox({ x0: 10.5, y0: 10, x1: 20, y1: 20.2 }, none, 100, 50)).toEqual({
            x0: 10,
            y0: 10,
            x1: 20,
            y1: 21,
        });
        const margin = { left: 4, right: 4, top: 4, bottom: 4 };
        expect(layerBox({ x0: -50, y0: 10, x1: 2, y1: 20 }, margin, 100, 50)).toEqual({ x0: -4, y0: 6, x1: 6, y1: 24 });
    });

    it("is null when nothing of it can show", () => {
        expect(layerBox({ x0: 120, y0: 10, x1: 140, y1: 20 }, none, 100, 50)).toBeNull();
        expect(layerBox({ x0: 120, y0: 10, x1: 140, y1: 20 }, { ...none, left: 30 }, 100, 50)).not.toBeNull();
    });
});

describe("advanced blend modes", () => {
    it("gives a code to the ten modes that read the backdrop, 0 to the others", () => {
        expect(advancedMode("overlay")).toBe(1);
        expect(advancedMode("luminosity")).toBe(10);
        expect(advancedMode("multiply")).toBe(0);
    });

    it("writes blendBackdrop() with the helpers of its mode", () => {
        expect(blendGlsl(1)).toContain("hardLight(s, b)");
        expect(blendGlsl(6)).toContain("abs(b - s)");
        expect(blendGlsl(7)).toContain("setSat");
        expect(blendGlsl(7)).not.toContain("softLight");
        expect(blendGlsl(3)).toContain("vec4 blendBackdrop(vec4 src)");
    });
});
