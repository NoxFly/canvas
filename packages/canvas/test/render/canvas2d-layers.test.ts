/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { blur, dropShadow, grayscale, outline } from "../../src/filters/index";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { filterChain, type LayerSpec } from "../../src/render/filter";
import { sobel } from "../../src/shaders/index";
import { type CtxEntry, createGraphics, record } from "../helpers/env";

let renderer: Canvas2dRenderer;

beforeEach(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    renderer = new Canvas2dRenderer(canvas);
    renderer.beginFrame();
});

/** A group with these settings: no filter, the blend mode of the state, opaque, bounds unknown. */
function group(spec: Partial<LayerSpec> = {}): LayerSpec {
    return { filter: null, blend: null, alpha: 1, bounds: null, ...spec };
}

/** The entries named `name` (a call, or `name=` for a write). */
function named(entries: CtxEntry[], name: string): CtxEntry[] {
    return entries.filter(([entry]: CtxEntry): boolean => entry === name);
}

describe("Canvas2dRenderer layers", () => {
    it("draws a group apart, then onto the canvas in one drawImage, at its opacity and in its blend mode", () => {
        renderer.setAlpha(0.5);
        const entries = record(() => {
            renderer.beginLayer(group({ blend: "multiply", alpha: 0.5 }));
            renderer.rect(10, 10, 20, 20);
            renderer.endLayer();
        });
        expect(named(entries, "drawImage")).toHaveLength(1);
        expect(named(entries, "globalAlpha=")).toContainEqual(["globalAlpha=", 0.25]);
        expect(named(entries, "globalCompositeOperation=")).toContainEqual(["globalCompositeOperation=", "multiply"]);
        expect(renderer.stats).toEqual({ layers: 1, passes: 1, copies: 0 });
        expect(renderer.depth).toBe(0);
    });

    it("draws the drawings that follow one another under a blur in one layer, through ctx.filter", () => {
        renderer.setFilter(filterChain([blur(4)]));
        const entries = record(() => {
            renderer.circle(50, 50, 10);
            renderer.rect(60, 40, 20, 20);
            renderer.endScene();
        });
        expect(named(entries, "drawImage")).toHaveLength(1);
        expect(named(entries, "filter=")).toContainEqual(["filter=", "blur(4px)"]);
        expect(renderer.stats.layers).toBe(1);
    });

    it("closes the layer at a restore() under it, when the filters change, and before clear()", () => {
        renderer.save();
        renderer.setFilter(filterChain([blur(2)]));
        renderer.circle(20, 20, 5);
        renderer.setFilter(filterChain([outline()]));
        renderer.circle(40, 20, 5);
        renderer.restore();
        expect(renderer.stats.layers).toBe(2);
        renderer.setFilter(filterChain([blur(2)]));
        renderer.circle(20, 20, 5);
        renderer.clear();
        expect(renderer.stats.layers).toBe(3);
        expect(renderer.stats.passes).toBe(3);
    });

    it("gives the drawings of a layer the transform they had, moved by its corner", () => {
        const opened = record(() => renderer.beginLayer(group({ bounds: { x0: 40, y0: 30, x1: 60, y1: 50 } })));
        // the fake context has the identity transform
        expect(opened).toContainEqual(["setTransform", 1, 0, 0, 1, -40, -30]);
        const entries = record(() => renderer.setTransform(1, 0, 0, 1, 50, 40));
        // the layer has its top-left corner at (40, 30)
        expect(entries).toContainEqual(["setTransform", 1, 0, 0, 1, 10, 10]);
        renderer.endLayer();
    });

    it("applies the color filters of a group when it puts it down, after those of the state", () => {
        renderer.setFilter(filterChain([grayscale()]));
        const entries = record(() => {
            renderer.beginLayer(group({ filter: filterChain([dropShadow()]) }));
            renderer.rect(10, 10, 20, 20);
            renderer.endLayer();
        });
        const filters = named(entries, "filter=").map((entry: CtxEntry): unknown => entry[1]);
        expect(filters.some((value: unknown): boolean => String(value).includes("grayscale"))).toBe(true);
    });

    it("skips, with one warning, a filter without a Canvas2D form", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        renderer.setFilter(filterChain([sobel()]));
        const entries = record(() => {
            renderer.rect(10, 10, 20, 20);
            renderer.rect(40, 10, 20, 20);
            renderer.endScene();
        });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain("no Canvas2D form");
        // the layer is put down as it is
        expect(named(entries, "drawImage")).toHaveLength(1);
        warn.mockRestore();
    });
});

describe("Graphics.layer()", () => {
    it("runs the drawing between beginLayer() and endLayer(), even when it throws", () => {
        const g = createGraphics(200, 100);
        const spy = vi.spyOn(g.renderer as Canvas2dRenderer, "endLayer");
        expect(() =>
            g.layer({ alpha: 0.5 }, () => {
                throw new Error("boom");
            }),
        ).toThrow("boom");
        expect(spy).toHaveBeenCalledTimes(1);
        expect(g.renderer.depth).toBe(0);
    });

    it("gives the bounds in device pixels, through the transform", () => {
        const g = createGraphics(200, 100);
        const spy = vi.spyOn(g.renderer as Canvas2dRenderer, "beginLayer");
        vi.spyOn(g.renderer, "getTransform").mockReturnValue([2, 0, 0, -2, 10, 80]);

        g.layer({ bounds: { x: 0, y: 0, width: 10, height: 5 }, filter: [blur(1), grayscale()] }, (): void => {});

        const spec = spy.mock.calls[0]?.[0] as LayerSpec;
        expect(spec.filter?.entries).toHaveLength(2);
        expect(spec.bounds).not.toBeNull();
        const bounds = spec.bounds as NonNullable<LayerSpec["bounds"]>;
        expect(bounds).toEqual({ x0: 10, y0: 70, x1: 30, y1: 80 });
    });

    it("draws the group as its drawings on a renderer without layers", () => {
        const g = createGraphics(200, 100);
        const renderer = g.renderer as unknown as Record<string, unknown>;
        renderer.beginLayer = undefined;
        g.alpha(0.8);
        let inside = 0;

        g.layer({ alpha: 0.5, blend: "screen" }, () => {
            inside = g.renderer.alpha;
        });

        expect(inside).toBeCloseTo(0.4);
        expect(g.renderer.depth).toBe(0);
    });
});
