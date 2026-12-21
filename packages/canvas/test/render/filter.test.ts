/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { Color } from "../../src/core/color/color";
import { brightness, contrast, grayscale, hueRotate, invert, sepia, tint } from "../../src/filters/index";
import { compositeOf, FilterChain, type FilterSource, filterChain } from "../../src/render/filter";

afterEach(() => {
    vi.restoreAllMocks();
});

/** A premultiplied color `[r, g, b, a]` through the matrix of `chain`, as the shader of WebGL applies it. */
function shade(chain: FilterChain, c: readonly number[]): number[] {
    const m = chain.matrix;
    const a = c[3] as number;
    const out = [0, 1, 2].map((row: number): number => {
        const at = row * 5;
        const value =
            (m[at] as number) * (c[0] as number)
            + (m[at + 1] as number) * (c[1] as number)
            + (m[at + 2] as number) * (c[2] as number)
            + (m[at + 4] as number) * a;
        return value;
    });
    return [...out, a];
}

/** `source` over `backdrop`, premultiplied. */
function over(source: readonly number[], backdrop: readonly number[]): number[] {
    const a = source[3] as number;
    return backdrop.map((value: number, i: number): number => (source[i] as number) + value * (1 - a));
}

describe("FilterChain", () => {
    it("composes the matrices in the order of the list: first one, then the next", () => {
        const grayThenInvert = new FilterChain([grayscale(), invert()]).apply(new Color(1, 0, 0));
        const invertThenGray = new FilterChain([invert(), grayscale()]).apply(new Color(1, 0, 0));
        expect(grayThenInvert.r).toBeCloseTo(1 - 0.2126, 3);
        expect(invertThenGray.r).toBeCloseTo(0.7874, 3);
        const twice = new FilterChain([brightness(0.5), brightness(0.5)]).apply(new Color(1, 1, 1));
        expect(twice.g).toBeCloseTo(0.25, 5);
    });

    it("commutes with source-over: filtering each shape is filtering the group (premultiplied, linear)", () => {
        const chain = new FilterChain([sepia(0.7), hueRotate(1.2), contrast(0.8)]);
        const source = [0.3, 0.1, 0.25, 0.5];
        const backdrop = [0.2, 0.6, 0.1, 0.8];
        const apart = over(shade(chain, source), shade(chain, backdrop));
        const together = shade(chain, over(source, backdrop));

        apart.forEach((value: number, i: number): void => {
            expect(value).toBeCloseTo(together[i] as number, 6);
        });
    });

    it("reads the uniforms again on refresh, and counts the changes of the matrix", () => {
        const amount = grayscale(0);
        const chain = new FilterChain([amount]);
        expect(chain.identity).toBe(true);
        const version = chain.version;
        chain.refresh();
        expect(chain.version).toBe(version);
        amount.uniforms.uAmount = 1;
        chain.refresh();
        expect(chain.version).toBe(version + 1);
        expect(chain.identity).toBe(false);
        amount.enabled = false;
        chain.refresh();
        expect(chain.identity).toBe(true);
    });

    it("joins the CSS functions, or has none when a filter has none", () => {
        expect(new FilterChain([grayscale(), contrast(2)]).css).toBe("grayscale(1) contrast(2)");
        expect(new FilterChain([grayscale(), tint("#f00")]).css).toBe("");
    });

    it("leaves out, with one warning each, a filter of the whole screen and a filter without passes nor Canvas2D form", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const screen: FilterSource = { name: "test/vignette", enabled: true, scope: "screen", uniforms: {} };
        const blur: FilterSource = { name: "test/blur", enabled: true, uniforms: {} };
        const negative = invert();
        const chain = new FilterChain([screen, blur, negative]);
        expect(chain.entries).toEqual([blur, negative]);
        expect(chain.apply(new Color(1, 1, 1)).r).toBeCloseTo(0, 5);
        chain.refresh();
        expect(warn).toHaveBeenCalledTimes(2);
        expect(String(warn.mock.calls[0]?.[0])).toContain("whole screen");
        expect(String(warn.mock.calls[1]?.[0])).toContain("neither passes nor a Canvas2D form");
    });

    it("refuses a matrix whose colors read the alpha: it would need a layer", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});

        const reads: FilterSource = {
            name: "test/reads-alpha",
            enabled: true,
            uniforms: {},
            color(_uniforms: unknown, out: Float32Array): boolean {
                out.set([1, 0, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
                return true;
            },
        };
        expect(new FilterChain([reads]).identity).toBe(true);
    });
});

describe("filterChain", () => {
    it("makes one chain for the same filter or the same list, frame after frame", () => {
        const gray = grayscale();
        const list = [gray, invert()];
        expect(filterChain([gray])).toBe(filterChain([gray]));
        expect(filterChain([list])).toBe(filterChain([list]));
        expect(filterChain([])).toBeNull();
        expect(filterChain([[]])).toBeNull();
    });

    it("makes it again when the list changed", () => {
        const list = [grayscale()];
        const first = filterChain([list]);
        list.push(invert());
        const second = filterChain([list]);
        expect(second).not.toBe(first);
        expect(second?.entries).toHaveLength(2);
    });
});

describe("compositeOf", () => {
    it("reads the aliases normal and add", () => {
        expect(compositeOf("normal")).toBe("source-over");
        expect(compositeOf("add")).toBe("lighter");
        expect(compositeOf("multiply")).toBe("multiply");
    });
});
