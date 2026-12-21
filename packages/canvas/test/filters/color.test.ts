/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Color } from "../../src/core/color/color";
import {
    brightness,
    colorMatrix,
    contrast,
    grayscale,
    hueRotate,
    invert,
    saturate,
    sepia,
    tint,
} from "../../src/filters/index";
import type { FilterSource } from "../../src/render/filter";
import { FilterChain } from "../../src/render/filter";

/** `color` through `filter`, as the renderers apply it. */
function through(filter: FilterSource, color: Color): number[] {
    const out = new FilterChain([filter]).apply(color);
    return [out.r, out.g, out.b, out.a];
}

function close(actual: number[], expected: number[]): void {
    actual.forEach((value: number, i: number): void => {
        expect(value).toBeCloseTo(expected[i] as number, 3);
    });
}

describe("color filters of @noxfly/canvas/filters", () => {
    it("are filters of the colors only: a 4 × 5 matrix that keeps the alpha, read again from the uniforms", () => {
        const filter = grayscale(0.5);
        const out = new Float32Array(20);
        expect(filter.color?.(filter.uniforms, out)).toBe(true);
        expect(Array.from(out.slice(15))).toEqual([0, 0, 0, 1, 0]);
        expect([out[3], out[8], out[13]]).toEqual([0, 0, 0]);
        filter.uniforms.uAmount = 0;
        filter.color?.(filter.uniforms, out);
        close(Array.from(out.slice(0, 3)), [1, 0, 0]);
        expect(filter.name).toBe("grayscale");
        expect(filter.enabled).toBe(true);
    });

    it("give the CSS results: grayscale weighs the channels by their luminance", () => {
        close(through(grayscale(), new Color(1, 0, 0)), [0.2126, 0.2126, 0.2126, 1]);
        close(through(grayscale(2), new Color(0, 1, 0)), [0.7152, 0.7152, 0.7152, 1]);
        close(through(sepia(), new Color(1, 1, 1, 0.5)), [1, 1, 0.937, 0.5]);
    });

    it("saturate(0) is gray, saturate(1) unchanged; hueRotate turns red toward green", () => {
        close(through(saturate(0), new Color(1, 0, 0)), [0.213, 0.213, 0.213, 1]);
        close(through(saturate(1), new Color(0.2, 0.4, 0.6)), [0.2, 0.4, 0.6, 1]);
        close(through(hueRotate(0), new Color(0.2, 0.4, 0.6)), [0.2, 0.4, 0.6, 1]);
        const [r, g] = through(hueRotate(Math.PI / 2), new Color(1, 0, 0));
        expect(g).toBeGreaterThan(r as number);
    });

    it("invert, brightness and contrast move the colors as CSS does, clamped", () => {
        close(through(invert(), new Color(0.2, 0.4, 0.6)), [0.8, 0.6, 0.4, 1]);
        close(through(invert(0.5), new Color(0.2, 0.4, 0.6)), [0.5, 0.5, 0.5, 1]);
        close(through(brightness(2), new Color(0.2, 0.4, 0.6)), [0.4, 0.8, 1, 1]);
        close(through(contrast(2), new Color(0.75, 0.5, 0.25)), [1, 0.5, 0, 1]);
        close(through(contrast(0), new Color(0.75, 0.5, 0.25)), [0.5, 0.5, 0.5, 1]);
    });

    it("tint multiplies by a color, as the tint of a sprite; amount mixes it in", () => {
        close(through(tint("#ff8000"), new Color(1, 1, 1)), [1, 0.502, 0, 1]);
        close(through(tint(new Color(0, 0, 1), 0.5), new Color(1, 1, 1)), [0.5, 0.5, 1, 1]);
        expect(tint("#fff").canvas2d).toBeUndefined();
    });

    it("colorMatrix takes 20 numbers, as feColorMatrix", () => {
        const swap = colorMatrix([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
        close(through(swap, new Color(1, 0.5, 0)), [0, 0.5, 1, 1]);
        expect(() => colorMatrix([1, 2, 3])).toThrow(RangeError);
    });

    it("have their CSS function for ctx.filter, from their uniforms of the moment", () => {
        const context = { pixelRatio: 1, yUp: false, width: 0, height: 0 };
        const css = (filter: FilterSource): string | undefined => filter.canvas2d?.css?.(filter.uniforms, context);
        expect(css(grayscale(3))).toBe("grayscale(1)");
        expect(css(sepia(0.5))).toBe("sepia(0.5)");
        expect(css(saturate(-1))).toBe("saturate(0)");
        expect(css(hueRotate(1.5))).toBe("hue-rotate(1.5rad)");
        expect(css(invert())).toBe("invert(1)");
        expect(css(brightness(1.5))).toBe("brightness(1.5)");
        expect(css(contrast(2))).toBe("contrast(2)");
        expect(css(colorMatrix(new Array<number>(20).fill(0)))).toBeUndefined();
    });
});
