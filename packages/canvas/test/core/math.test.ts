/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import * as L from "../../src/index";

describe("angles", () => {
    it("constants and conversions", () => {
        expect([L.PI, L.TAU, L.HALF_PI]).toEqual([Math.PI, 2 * Math.PI, Math.PI / 2]);
        expect(L.toRadians(180)).toBe(Math.PI);
        expect(L.toRadians(-90)).toBe(-Math.PI / 2);
        expect(L.toDegrees(Math.PI / 2)).toBe(90);
        expect(L.toDegrees(L.toRadians(37))).toBeCloseTo(37, 12);
    });

    it("normalizeAngle maps to (-π, π]", () => {
        expect(L.normalizeAngle(0)).toBe(0);
        expect(L.normalizeAngle(Math.PI)).toBe(Math.PI);
        expect(L.normalizeAngle(-Math.PI)).toBe(Math.PI);
        expect(L.normalizeAngle(3 * Math.PI)).toBe(Math.PI);
        expect(L.normalizeAngle(L.TAU + 1)).toBeCloseTo(1, 12);
        expect(L.normalizeAngle(-L.TAU - 1)).toBeCloseTo(-1, 12);
        expect(L.normalizeAngle(1.5 * Math.PI)).toBeCloseTo(-0.5 * Math.PI, 12);
    });

    it("angleDifference is the shortest signed turn", () => {
        expect(L.angleDifference(0, Math.PI / 2)).toBe(Math.PI / 2);
        expect(L.angleDifference(L.toRadians(350), L.toRadians(10))).toBeCloseTo(L.toRadians(20), 12);
        expect(L.angleDifference(L.toRadians(10), L.toRadians(350))).toBeCloseTo(L.toRadians(-20), 12);
    });

    it("trigonometry aliases are Math, atan2 takes (y, x)", () => {
        expect(L.sin).toBe(Math.sin);
        expect(L.cosh).toBe(Math.cosh);
        expect(L.atan2(1, 0)).toBe(Math.PI / 2);
        expect(L.atan2(0, -1)).toBe(Math.PI);
    });
});

describe("scalar helpers", () => {
    it("Math aliases and pow", () => {
        expect(L.floor).toBe(Math.floor);
        expect(L.max(1, 5, 3)).toBe(5);
        expect(L.pow(3)).toBe(9);
        expect(L.pow(2, 10)).toBe(1024);
    });

    it("clamp(value, min, max)", () => {
        expect(L.clamp(5, 0, 10)).toBe(5);
        expect(L.clamp(-5, 0, 10)).toBe(0);
        expect(L.clamp(15, 0, 10)).toBe(10);
        expect(L.clamp(10, 0, 10)).toBe(10);
    });

    it("lerp, inverseLerp, remap", () => {
        expect(L.lerp(0, 10, 0.25)).toBe(2.5);
        expect(L.lerp(10, 0, 1.5)).toBe(-5);
        expect(L.inverseLerp(0, 10, 2.5)).toBe(0.25);
        expect(L.inverseLerp(5, 5, 7)).toBe(0);
        expect(L.remap(0, -1, 1, 0, 255)).toBe(127.5);
        expect(L.remap(2, 0, 1, 0, 10)).toBe(20);
        expect(L.remap(5, 0, 10, 100, 0)).toBe(50);
    });

    it("wrap into [min, max)", () => {
        expect(L.wrap(370, 0, 360)).toBe(10);
        expect(L.wrap(-1, 0, 4)).toBe(3);
        expect(L.wrap(4, 0, 4)).toBe(0);
        expect(L.wrap(7, 2, 5)).toBe(4);
        expect(L.wrap(3, 2, 2)).toBe(2);
    });

    it("approxEqual and smoothstep", () => {
        expect(L.approxEqual(0.1 + 0.2, 0.3)).toBe(true);
        expect(L.approxEqual(1, 1.1)).toBe(false);
        expect(L.approxEqual(1, 1.1, 0.2)).toBe(true);
        expect([L.smoothstep(0, 1, -1), L.smoothstep(0, 1, 0.5), L.smoothstep(0, 1, 2)]).toEqual([0, 0.5, 1]);
        expect(L.smoothstep(10, 20, 12.5)).toBe(0.15625);
    });
});

describe("Random", () => {
    it("is deterministic for a seed, numbers and strings alike", () => {
        const a = new L.Random(42);
        const b = new L.Random(42);
        const seqA = Array.from({ length: 5 }, () => a.next());
        expect(Array.from({ length: 5 }, () => b.next())).toEqual(seqA);
        expect(new L.Random(43).next()).not.toBe(seqA[0]);
        expect(new L.Random("seed").next()).toBe(new L.Random("seed").next());
        expect(new L.Random("seed").next()).not.toBe(new L.Random("seeds").next());
        expect(a.seed(42).next()).toBe(seqA[0]);
    });

    it("reads and sets its state: the same sequence goes on from there, gaussians included", () => {
        const a = new L.Random(5);
        a.next();
        a.gaussian();
        const saved = a.state;
        expect(saved).toHaveLength(5);
        expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
        const ahead = [a.gaussian(), a.next(), a.int(100)];
        const b = new L.Random(99);
        b.state = saved;
        expect([b.gaussian(), b.next(), b.int(100)]).toEqual(ahead);
        a.state = saved;
        expect(a.gaussian()).toBe(ahead[0]);
        saved[0] = 0;
        expect(a.state[0]).not.toBe(0);
        expect(new L.Random(1).state).toHaveLength(4);
    });

    it("pins the xoshiro128** sequence (cross-platform reproducibility)", () => {
        const r = new L.Random(1);
        expect(Array.from({ length: 4 }, () => r.nextUint32())).toMatchInlineSnapshot(`
            [
              393288148,
              2174103013,
              3814759091,
              2092745082,
            ]
        `);
    });

    it("ranges", () => {
        const r = new L.Random(7);

        for (let i = 0; i < 2000; i++) {
            const f = r.next();
            expect(f >= 0 && f < 1).toBe(true);
            const g = r.float(-5, 5);
            expect(g >= -5 && g < 5).toBe(true);
            const h = r.float(3);
            expect(h >= 0 && h < 3).toBe(true);
            const n = r.int(1, 6);
            expect(Number.isInteger(n) && n >= 1 && n <= 6).toBe(true);
            const m = r.int(6, 1);
            expect(m >= 1 && m <= 6).toBe(true);
            expect(r.int(3)).toBeLessThanOrEqual(3);
        }
    });

    it("int covers both bounds evenly", () => {
        const r = new L.Random(3);
        const counts = [0, 0, 0, 0, 0, 0];

        for (let i = 0; i < 60000; i++) {
            const k = r.int(1, 6) - 1;
            counts[k] = (counts[k] as number) + 1;
        }

        for (const c of counts) {
            expect(Math.abs(c - 10000)).toBeLessThan(400);
        }
    });

    it("bool, pick, shuffle, gaussian", () => {
        const r = new L.Random(5);
        expect(r.bool(0)).toBe(false);
        expect(r.bool(1)).toBe(true);
        expect(r.pick([])).toBeUndefined();
        expect(["a", "b", "c"]).toContain(r.pick(["a", "b", "c"]));
        const items = [1, 2, 3, 4, 5, 6, 7, 8];
        const shuffled = r.shuffle(items);
        expect(shuffled).toBe(items);
        expect([...items].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        const samples = Array.from({ length: 20000 }, () => r.gaussian(10, 2));
        expect(L.mean(samples)).toBeCloseTo(10, 1);
        expect(L.std(samples)).toBeCloseTo(2, 1);
    });

    it("the default generator behind random(), randomInt(), randomGaussian()", () => {
        L.randomSeed(99);
        const first = [L.random(), L.random(10), L.random(5, 6), L.randomInt(3), L.randomInt(1, 2), L.randomGaussian()];
        L.randomSeed(99);
        expect([
            L.random(),
            L.random(10),
            L.random(5, 6),
            L.randomInt(3),
            L.randomInt(1, 2),
            L.randomGaussian(),
        ]).toEqual(first);
        expect(first[1]).toBeLessThan(10);
        expect(first[2]).toBeGreaterThanOrEqual(5);
        expect(L.defaultRandom).toBeInstanceOf(L.Random);
    });

    it("an unseeded generator draws its seed from crypto", () => {
        const spy = vi.spyOn(globalThis.crypto, "getRandomValues");
        new L.Random();
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });
});

describe("stats", () => {
    it("sum, mean", () => {
        expect(L.sum([1, 2, 3])).toBe(6);
        expect(L.sum([])).toBe(0);
        expect(L.sum(new Float32Array([1, 2]))).toBe(3);
        expect(L.mean([1, 2, 3, 4])).toBe(2.5);
        expect(L.mean([])).toBeNaN();
    });

    it("median does not modify its input", () => {
        const values = [5, 1, 4];
        expect(L.median(values)).toBe(4);
        expect(values).toEqual([5, 1, 4]);
        expect(L.median([4, 1, 3, 2])).toBe(2.5);
        expect(L.median([10, 9, 100])).toBe(10);
        expect(L.median([])).toBeNaN();
    });

    it("mode keeps the first value on a tie", () => {
        expect(L.mode([1, 2, 2, 3])).toBe(2);
        expect(L.mode([1, 1, 2, 2])).toBe(1);
        expect(L.mode([2, 1, 1, 2])).toBe(2);
        expect(L.mode([7])).toBe(7);
        expect(L.mode([])).toBeNaN();
    });

    it("variance and std, population or sample", () => {
        const values = [2, 4, 4, 4, 5, 5, 7, 9];
        expect(L.variance(values)).toBe(4);
        expect(L.std(values)).toBe(2);
        expect(L.variance(values, { sample: true })).toBeCloseTo(32 / 7, 12);
        expect(L.variance([3])).toBe(0);
        expect(L.variance([3], { sample: true })).toBeNaN();
        expect(L.variance([])).toBeNaN();
        expect(L.std([])).toBeNaN();
    });

    it("handles inputs too large for spread arguments", () => {
        const big = new Float64Array(500_000).fill(1);
        expect(L.sum(big)).toBe(500_000);
        expect(L.mean(big)).toBe(1);
    });
});

describe("easings", () => {
    const entries = Object.entries(L.easings);

    it("every easing goes from 0 to 1", () => {
        expect(entries.length).toBe(28);

        for (const [name, f] of entries) {
            expect([name, f(0)]).toEqual([name, 0]);
            expect([name, f(1)]).toEqual([name, expect.closeTo(1, 12)]);
        }
    });

    it("in-out easings are symmetric around (0.5, 0.5)", () => {
        for (const [name, f] of entries.filter(([n]) => n.startsWith("inOut"))) {
            expect([name, f(0.5)]).toEqual([name, expect.closeTo(0.5, 12)]);

            for (const t of [0.1, 0.25, 0.4]) {
                expect([name, f(t) + f(1 - t)]).toEqual([name, expect.closeTo(1, 12)]);
            }
        }
    });

    it("out is the mirror of in", () => {
        for (const base of ["Quad", "Sine", "Expo", "Circ", "Cubic", "Quart", "Quint", "Back", "Elastic"]) {
            const fin = L.easings[`in${base}` as L.EasingName];
            const fout = L.easings[`out${base}` as L.EasingName];

            for (const t of [0.2, 0.5, 0.7]) {
                expect([base, fout(t)]).toEqual([base, expect.closeTo(1 - fin(1 - t), 12)]);
            }
        }
    });

    it("reference values", () => {
        expect(L.easeLinear(0.3)).toBe(0.3);
        expect(L.easeInQuad(0.5)).toBe(0.25);
        expect(L.easeOutQuad(0.5)).toBe(0.75);
        expect(L.easeInCubic(0.5)).toBe(0.125);
        expect(L.easeInBack(0.5)).toBeLessThan(0);
        expect(L.easeOutBack(0.5)).toBeGreaterThan(1);
        expect(L.easeOutElastic(0.1)).toBeGreaterThan(1);
    });
});

describe("generateUUID", () => {
    const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    it("uses crypto.randomUUID when available", () => {
        const id = L.generateUUID();
        expect(id).toMatch(UUID_V4);
        expect(L.generateUUID()).not.toBe(id);
    });

    it("falls back to crypto.getRandomValues", () => {
        // shadow the prototype method, as in an insecure context
        Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined, configurable: true });

        try {
            const ids = Array.from({ length: 50 }, () => L.generateUUID());

            for (const id of ids) {
                expect(id).toMatch(UUID_V4);
            }

            expect(new Set(ids).size).toBe(50);
        } finally {
            delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
        }

        expect(L.generateUUID()).toMatch(UUID_V4);
    });
});
