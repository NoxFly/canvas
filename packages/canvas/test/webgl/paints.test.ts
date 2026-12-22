/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Gradient } from "../../src/render/gradient";
import { PaintBinding, PaintKind, RAMP_ROWS, RAMP_WIDTH, rampBytes, rampKey, sourceSize } from "../../src/webgl/paints";
import type { TextureEntry } from "../../src/webgl/textures";

const IDENTITY = [1, 0, 0, 1, 0, 0];

function texel(bytes: Uint8Array, index: number): number[] {
    return Array.from(bytes.subarray(index * 4, index * 4 + 4));
}

describe("rampBytes", () => {
    it("goes from one stop to the next", () => {
        const bytes = rampBytes([
            [0, "#ff0000"],
            [1, "#0000ff"],
        ]);
        expect(bytes).toHaveLength(RAMP_WIDTH * 4);
        expect(texel(bytes, 0)).toEqual([255, 0, 0, 255]);
        expect(texel(bytes, RAMP_WIDTH - 1)).toEqual([0, 0, 255, 255]);
        const middle = texel(bytes, RAMP_WIDTH / 2);
        expect(middle[0]).toBeCloseTo(127, -1);
        expect(middle[2]).toBeCloseTo(128, -1);
    });

    it("keeps the colors of the ends outside the stops", () => {
        const bytes = rampBytes([
            [0.25, "#00ff00"],
            [0.75, "#ffffff"],
        ]);
        expect(texel(bytes, 0)).toEqual([0, 255, 0, 255]);
        expect(texel(bytes, RAMP_WIDTH - 1)).toEqual([255, 255, 255, 255]);
    });

    it("sorts the stops and clamps their offsets", () => {
        const bytes = rampBytes([
            [2, "#0000ff"],
            [-1, "#ff0000"],
        ]);
        expect(texel(bytes, 0)).toEqual([255, 0, 0, 255]);
        expect(texel(bytes, RAMP_WIDTH - 1)).toEqual([0, 0, 255, 255]);
    });

    it("keeps the alpha of the stops, not multiplied into the colors", () => {
        const bytes = rampBytes([
            [0, "rgba(255, 0, 0, 0)"],
            [1, "rgba(255, 0, 0, 1)"],
        ]);
        expect(texel(bytes, 0)).toEqual([255, 0, 0, 0]);
        expect(texel(bytes, RAMP_WIDTH - 1)).toEqual([255, 0, 0, 255]);
        expect(texel(bytes, RAMP_WIDTH / 2)[0]).toBe(255);
    });

    it("makes a hard edge of two stops at the same place", () => {
        const bytes = rampBytes([
            [0, "#ff0000"],
            [0.5, "#ff0000"],
            [0.5, "#0000ff"],
            [1, "#0000ff"],
        ]);
        expect(texel(bytes, 100)).toEqual([255, 0, 0, 255]);
        expect(texel(bytes, 400)).toEqual([0, 0, 255, 255]);
    });

    it("is transparent without stops, and skips a color it cannot read", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(texel(rampBytes([]), 10)).toEqual([0, 0, 0, 0]);
        expect(
            texel(
                rampBytes([
                    [0, "not a color"],
                    [1, "#0f0"],
                ]),
                0,
            ),
        ).toEqual([0, 255, 0, 255]);
        warn.mockRestore();
    });

    it("gives the same key to the same stops", () => {
        expect(
            rampKey([
                [0, "red"],
                [1, "blue"],
            ]),
        ).toBe(
            rampKey([
                [0, "red"],
                [1, "blue"],
            ]),
        );
        expect(
            rampKey([
                [0, "red"],
                [1, "blue"],
            ]),
        ).not.toBe(
            rampKey([
                [0, "red"],
                [0.9, "blue"],
            ]),
        );
        expect(RAMP_ROWS).toBeGreaterThan(0);
    });
});

describe("PaintBinding", () => {
    it("inverts the matrix: from the device to the space of the paint", () => {
        const binding = new PaintBinding();
        expect(binding.setInverse([2, 0, 0, 4, 10, 20])).toBe(true);
        expect(Array.from(binding.values.subarray(0, 6)).map(value => value + 0)).toEqual([0.5, 0, 0, 0.25, -5, -5]);
        expect(binding.setInverse([1, 1, 2, 2, 0, 0])).toBe(false);
    });

    it("lays out a linear gradient: start, direction and the inverse of its squared length", () => {
        const binding = new PaintBinding();
        const gradient = new Gradient("linear", [10, 20, 40, 60], []);
        expect(binding.setGradient(gradient, IDENTITY, 3)).toBe(true);
        expect(binding.kind).toBe(PaintKind.Linear);
        expect(Array.from(binding.values.subarray(8, 13))).toEqual([10, 20, 30, 40, 1 / 2500]);
        expect(binding.values[6]).toBeCloseTo(3.5 / RAMP_ROWS);
        // a gradient that goes nowhere paints nothing
        binding.setGradient(new Gradient("linear", [5, 5, 5, 5], []), IDENTITY, 0);
        expect(binding.values[12]).toBe(0);
    });

    it("lays out a radial gradient and a conic one", () => {
        const binding = new PaintBinding();
        binding.setGradient(new Gradient("radial", [1, 2, 3, 4, 6, 8], []), IDENTITY, 0);
        expect(binding.kind).toBe(PaintKind.Radial);
        expect(Array.from(binding.values.subarray(8, 14))).toEqual([1, 2, 3, 5, 3, 4]);
        binding.setGradient(new Gradient("conic", [0.5, 7, 9], []), IDENTITY, 0);
        expect(binding.kind).toBe(PaintKind.Conic);
        expect(Array.from(binding.values.subarray(8, 11))).toEqual([7, 9, 0.5]);
    });

    it("lays out a pattern: the size of a tile and where it repeats", () => {
        const binding = new PaintBinding();
        const texture = { texture: {}, linear: true, frame: 0, dynamic: false } as TextureEntry;
        expect(binding.setPattern("repeat-y", IDENTITY, texture, 4, 8)).toBe(true);
        expect(binding.kind).toBe(PaintKind.Pattern);
        expect(binding.texture).toBe(texture);
        expect(Array.from(binding.values.subarray(8, 12))).toEqual([0.25, 0.125, 0, 1]);
        expect(binding.setPattern("repeat", IDENTITY, texture, 0, 8)).toBe(false);
    });

    it("compares, copies and resets", () => {
        const a = new PaintBinding();
        const b = new PaintBinding();
        const gradient = new Gradient("linear", [0, 0, 1, 0], []);
        a.setGradient(gradient, IDENTITY, 1);
        expect(a.equals(b)).toBe(false);
        b.copyFrom(a);
        expect(a.equals(b)).toBe(true);
        b.setGradient(gradient, [1, 0, 0, 1, 5, 0], 1);
        expect(a.equals(b)).toBe(false);
        b.reset();
        expect(b.kind).toBe(PaintKind.Solid);
    });
});

describe("sourceSize", () => {
    it("reads the size of a canvas, an image or a video", () => {
        expect(sourceSize({ width: 4, height: 5 } as unknown as CanvasImageSource)).toEqual({ width: 4, height: 5 });
        expect(
            sourceSize({ naturalWidth: 7, naturalHeight: 8, width: 1, height: 1 } as unknown as CanvasImageSource),
        ).toEqual({
            width: 7,
            height: 8,
        });
        expect(sourceSize({ videoWidth: 2, videoHeight: 3 } as unknown as CanvasImageSource)).toEqual({
            width: 2,
            height: 3,
        });
        expect(sourceSize({} as unknown as CanvasImageSource)).toEqual({ width: 0, height: 0 });
    });
});
