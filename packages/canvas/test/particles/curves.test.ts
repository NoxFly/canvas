/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { easeInQuad } from "../../src/core/math/easing.helper";
import { compile } from "../../src/particles/config";
import { bakeColors, bakeCurve, SAMPLES, sample } from "../../src/particles/curves";

describe("bakeCurve", () => {
    it("bakes a constant: the same value everywhere, for every particle", () => {
        const table = bakeCurve(4, "size");
        expect(table.flat).toBe(true);
        expect(table.varies).toBe(false);
        expect(sample(table, 0, 0.3)).toBe(4);
        expect(sample(table, 1, 0.9)).toBe(4);
        expect(table.max).toBe(4);
    });

    it("bakes an interval: drawn per particle, the same over its life", () => {
        const table = bakeCurve([2, 6], "size");
        expect(table.flat).toBe(true);
        expect(table.varies).toBe(true);
        expect(sample(table, 0.5, 0)).toBe(2);
        expect(sample(table, 0.5, 1)).toBe(6);
        expect(sample(table, 0.5, 0.25)).toBe(3);
        expect(table.max).toBe(6);
    });

    it("bakes from / to with an easing, both ends and in between", () => {
        const table = bakeCurve({ from: 10, to: 0, easing: "inQuad" }, "size");
        expect(table.flat).toBe(false);
        expect(sample(table, 0, 0)).toBe(10);
        expect(sample(table, 1, 0)).toBe(0);
        // a sample of the table falls on t = 21 / 63
        const t = 21 / (SAMPLES - 1);
        expect(sample(table, t, 0)).toBeCloseTo(10 - 10 * easeInQuad(t), 5);
    });

    it("interpolates between two samples", () => {
        const table = bakeCurve({ from: 0, to: 63 }, "size");
        expect(sample(table, 0.5 / 63, 0)).toBeCloseTo(0.5, 5);
    });

    it("draws the two ends of from / to intervals with the same value of the particle", () => {
        const table = bakeCurve({ from: [0, 10], to: [100, 200] }, "size");
        expect(sample(table, 0, 0.5)).toBeCloseTo(5, 5);
        expect(sample(table, 1, 0.5)).toBeCloseTo(150, 5);
    });

    it("bakes keys, sorted, holding the first and the last value outside", () => {
        const table = bakeCurve(
            {
                keys: [
                    [1, 0],
                    [0.5, 10],
                    [0.25, 4],
                ],
            },
            "alpha",
        );
        expect(sample(table, 0, 0)).toBe(4);
        // a key between two samples of the table is rounded off a little
        expect(sample(table, 0.5, 0)).toBeCloseTo(10, 0);
        expect(sample(table, 1, 0)).toBe(0);
    });

    it("refuses what it cannot bake", () => {
        expect(() => bakeCurve(Number.NaN, "size")).toThrow('"size" must be a number');
        expect(() => bakeCurve({ from: 1, to: 2, easing: "wobbly" as "inQuad" }, "size")).toThrow(
            'unknown easing "wobbly"',
        );
        expect(() => bakeCurve({ keys: [] }, "size")).toThrow("is empty");
        expect(() => bakeCurve({} as never, "size")).toThrow("{ from, to } or { keys }");
    });
});

describe("bakeColors", () => {
    it("bakes one color as a flat table", () => {
        const table = bakeColors("#ff8000");
        expect(table.flat).toBe(true);
        expect(table.rgb[0]).toBe(255 | (128 << 8));
        expect(table.alpha[SAMPLES - 1]).toBe(1);
    });

    it("spreads a list of colors over the life, alpha included", () => {
        const table = bakeColors(["#ffffff", "#ff000000"]);
        expect(table.flat).toBe(false);
        expect(table.rgb[0]).toBe(0xffffff);
        expect(table.rgb[SAMPLES - 1]).toBe(255);
        expect(table.alpha[0]).toBe(1);
        expect(table.alpha[SAMPLES - 1]).toBe(0);
    });

    it("reads keys", () => {
        const table = bakeColors({
            keys: [
                [0, "#000000"],
                [0.5, "#ffffff"],
                [1, "#ffffff"],
            ],
        });
        expect(table.rgb[SAMPLES - 1]).toBe(0xffffff);
        expect(table.rgb[0]).toBe(0);
    });

    it("refuses a color it does not know, like the rest of the description", () => {
        expect(() => bakeColors("not-a-color")).toThrow('particles: unrecognized color "not-a-color"');
    });
});

describe("compile", () => {
    it("fills in the defaults", () => {
        const c = compile({ max: 10, life: 1, size: 2 });
        expect(c.direction).toBeCloseTo(Math.PI / 2);
        expect(c.spread).toBe(0);
        expect(c.shape).toBe("circle");
        expect(c.blend).toBe("source-over");
        expect(c.zone).toEqual({ type: "point" });
        expect(c.duration).toBeNull();
        expect(sample(c.rate, 0, 0)).toBe(10);
    });

    it("turns the aliases of the blend modes into composite operations", () => {
        expect(compile({ max: 1, life: 1, size: 1, blend: "add" }).blend).toBe("lighter");
        expect(compile({ max: 1, life: 1, size: 1, blend: "screen" }).blend).toBe("screen");
    });

    it("refuses a description that cannot run, saying what is wrong", () => {
        expect(() => compile({ max: 0, life: 1, size: 1 })).toThrow('"max" must be a positive integer');
        expect(() => compile({ max: 1.5, life: 1, size: 1 })).toThrow('"max"');
        expect(() => compile({ max: 1, size: 1 } as never)).toThrow('needs a "life" and a "size"');
        expect(() => compile({ max: 1, life: 1, size: 1, duration: 0 })).toThrow('"duration" must be more than 0');
        expect(() => compile({ max: 1, life: 1, size: 1, shape: "star" as "circle" })).toThrow('unknown shape "star"');
        expect(() => compile({ max: 1, life: 1, size: 1, zone: { type: "circle" } as never })).toThrow(
            'needs a "radius"',
        );
        expect(() => compile({ max: 1, life: 1, size: 1, zone: { type: "blob" } as never })).toThrow(
            'unknown zone type "blob"',
        );
        expect(() => compile({ max: 1, life: 1, size: 1, forces: [{ type: "wind" } as never] })).toThrow(
            'unknown force type "wind"',
        );
        expect(() => compile({ max: 1, life: 1, size: 1, forces: [{ type: "attract", x: 0, y: 0 } as never] })).toThrow(
            'needs a number "strength"',
        );
        expect(() => compile({ max: 1, life: [1, Number.NaN], size: 1 })).toThrow('"life"');
        expect(() => compile({ max: 1, life: 1, size: 1, drag: Number.POSITIVE_INFINITY })).toThrow('"drag"');
    });

    it("keeps a description of plain data: JSON gives it back the same", () => {
        const config = {
            max: 100,
            rate: { from: 50, to: 0 },
            life: [1, 2] as const,
            size: { keys: [[0, 1] as const, [1, 4] as const] },
            color: ["#fff", "#f000"],
            forces: [{ type: "vortex" as const, x: 0, y: 0, strength: 10 }],
        };
        const copy = JSON.parse(JSON.stringify(config));
        expect(copy).toEqual(config);
        expect(() => compile(copy)).not.toThrow();
    });
});
