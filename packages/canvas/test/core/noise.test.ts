/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    fbm,
    noiseSeed,
    PerlinNoise,
    perlin,
    Random,
    SimplexNoise,
    simplex,
    type WorleyDistance,
    WorleyNoise,
    worley,
} from "../../src/index";

const generators = [
    ["PerlinNoise", (seed?: number | string): PerlinNoise => new PerlinNoise(seed)],
    ["SimplexNoise", (seed?: number | string): SimplexNoise => new SimplexNoise(seed)],
] as const;

// points spread over several periods, negative coordinates included
function samples(n: number, seed = 1): (readonly [number, number, number])[] {
    const r = new Random(seed);
    return Array.from({ length: n }, () => [r.float(-600, 600), r.float(-600, 600), r.float(-600, 600)] as const);
}

describe.each(generators)("%s", (_, create) => {
    it("the same seed gives the same noise, another seed another noise", () => {
        const a = create(42);
        const b = create(42);
        const c = create("other");
        const points = samples(200);
        expect(points.map(([x, y]) => a.noise2(x, y))).toEqual(points.map(([x, y]) => b.noise2(x, y)));
        expect(points.map(([x, y, z]) => a.noise3(x, y, z))).toEqual(points.map(([x, y, z]) => b.noise3(x, y, z)));
        expect(points.map(([x, y]) => a.noise2(x, y))).not.toEqual(points.map(([x, y]) => c.noise2(x, y)));
        expect(create("seed").noise2(1.5, 2.5)).toBe(create("seed").noise2(1.5, 2.5));
    });

    it("stays about in [-1, 1], finite, and uses the range", () => {
        const n = create(7);
        const v2 = samples(20000).map(([x, y]) => n.noise2(x, y));
        const v3 = samples(20000).map(([x, y, z]) => n.noise3(x, y, z));

        for (const values of [v2, v3]) {
            expect(values.every(Number.isFinite)).toBe(true);
            expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
            expect(Math.max(...values)).toBeGreaterThan(0.5);
            expect(Math.min(...values)).toBeLessThan(-0.5);
            // about centered on 0
            const mean = values.reduce((s, v) => s + v, 0) / values.length;
            expect(Math.abs(mean)).toBeLessThan(0.05);
        }
    });

    it("is continuous: close inputs give close values", () => {
        const n = create(3);
        const eps = 1e-4;

        for (const [x, y, z] of samples(2000)) {
            expect(Math.abs(n.noise2(x + eps, y) - n.noise2(x, y))).toBeLessThan(0.01);
            expect(Math.abs(n.noise3(x, y + eps, z) - n.noise3(x, y, z))).toBeLessThan(0.01);
        }

        // across integer lines, where the cells meet
        for (let x = -5; x <= 5; x++) {
            expect(Math.abs(n.noise2(x - eps, 0.37) - n.noise2(x + eps, 0.37))).toBeLessThan(0.01);
            expect(Math.abs(n.noise3(0.21, x - eps, 0.73) - n.noise3(0.21, x + eps, 0.73))).toBeLessThan(0.01);
        }
    });
});

describe("Perlin specifics", () => {
    it("is 0 on every integer point", () => {
        const n = new PerlinNoise(5);

        for (let x = -3; x <= 3; x++) {
            for (let y = -3; y <= 3; y++) {
                expect(Math.abs(n.noise2(x, y))).toBe(0);
                expect(Math.abs(n.noise3(x, y, x - y))).toBe(0);
            }
        }
    });

    it("is periodic every 256 units (simplex is not: its grid is skewed)", () => {
        const n = new PerlinNoise(9);
        expect(n.noise2(10.3 + 256, -4.7)).toBeCloseTo(n.noise2(10.3, -4.7), 9);
        expect(n.noise3(1.1, 2.2 - 256, 3.3)).toBeCloseTo(n.noise3(1.1, 2.2, 3.3), 9);
    });

    it("has a continuous slope across cells (quintic fade)", () => {
        const n = new PerlinNoise(11);
        const h = 1e-5;
        const slope = (x: number): number => (n.noise2(x + h, 0.4) - n.noise2(x - h, 0.4)) / (2 * h);

        for (let x = -3; x <= 3; x++) {
            expect(slope(x - 1e-3)).toBeCloseTo(slope(x + 1e-3), 1);
        }
    });
});

describe("default generators and fbm", () => {
    it("perlin() and simplex() use the default generators, noiseSeed() reseeds them", () => {
        noiseSeed(123);
        const p = new PerlinNoise(123);
        const s = new SimplexNoise(123);
        expect(perlin(1.5, 2.5)).toBe(p.noise2(1.5, 2.5));
        expect(perlin(1.5)).toBe(p.noise2(1.5, 0.5));
        expect(perlin(1.5, 2.5, 3.5)).toBe(p.noise3(1.5, 2.5, 3.5));
        expect(simplex(1.5, 2.5)).toBe(s.noise2(1.5, 2.5));
        expect(simplex(1.5, 2.5, 3.5)).toBe(s.noise3(1.5, 2.5, 3.5));
        const w = new WorleyNoise(123);
        expect(worley(1.5, 2.5)).toBe(w.noise2(1.5, 2.5));
        expect(worley(1.5)).toBe(w.noise2(1.5, 0));
        expect(worley(1.5, 2.5, 3.5)).toBe(w.noise3(1.5, 2.5, 3.5));

        noiseSeed("again");
        const first = perlin(0.3, 0.7);
        noiseSeed("again");
        expect(perlin(0.3, 0.7)).toBe(first);
    });

    it("fbm sums octaves and keeps the range of the noise", () => {
        const n = new SimplexNoise(1);
        const noise = (x: number, y: number): number => n.noise2(x, y);

        // one octave: the noise itself (with the first octave's zero offset)
        expect(fbm(noise, 0.3, 0.4, { octaves: 1 })).toBe(noise(0.3, 0.4));
        expect(fbm(noise, 1, 2, { octaves: 0 })).toBe(0);

        // a constant noise stays constant: the sum is normalized by the amplitudes
        expect(fbm(() => 0.5, 1, 2, { octaves: 6, gain: 0.7 })).toBeCloseTo(0.5, 12);

        const values = samples(5000).map(([x, y]) => fbm(noise, x * 0.01, y * 0.01));
        expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
        expect(values.every(Number.isFinite)).toBe(true);
    });
});

describe("WorleyNoise", () => {
    const DISTANCES: WorleyDistance[] = ["euclidean", "manhattan", "chebyshev"];

    const metric = (distance: WorleyDistance, dx: number, dy: number): number => {
        if (distance === "euclidean") {
            return Math.hypot(dx, dy);
        }

        if (distance === "manhattan") {
            return Math.abs(dx) + Math.abs(dy);
        }

        return Math.max(Math.abs(dx), Math.abs(dy));
    };

    it("the same seed gives the same noise, another seed another noise", () => {
        const a = new WorleyNoise(42);
        const b = new WorleyNoise(42);
        const c = new WorleyNoise("other");
        const points = samples(200);
        expect(points.map(([x, y]) => a.noise2(x, y))).toEqual(points.map(([x, y]) => b.noise2(x, y)));
        expect(points.map(([x, y, z]) => a.noise3(x, y, z))).toEqual(points.map(([x, y, z]) => b.noise3(x, y, z)));
        expect(points.map(([x, y]) => a.cell2(x, y))).toEqual(points.map(([x, y]) => b.cell2(x, y)));
        expect(points.map(([x, y]) => a.noise2(x, y))).not.toEqual(points.map(([x, y]) => c.noise2(x, y)));
    });

    it("is 0 on a feature point, F2 ≥ F1, finite and within the cell bounds", () => {
        const n = new WorleyNoise(7);
        const cell = { f1: 0, f2: 0, x: 0, y: 0, id: 0 };
        const f1s: number[] = [];

        for (const [x, y, z] of samples(20000)) {
            expect(n.cell2(x, y, cell)).toBe(cell);
            expect(cell.f2).toBeGreaterThanOrEqual(cell.f1);
            expect(cell.f1).toBeLessThanOrEqual(Math.SQRT2);
            expect(n.noise2(cell.x, cell.y)).toBeCloseTo(0, 12);
            expect(cell.id).toBeGreaterThanOrEqual(0);
            expect(cell.id).toBeLessThan(1);
            const f3 = n.noise3(x, y, z);
            expect(Number.isFinite(f3) && f3 >= 0 && f3 <= Math.sqrt(3)).toBe(true);
            f1s.push(cell.f1);
        }

        // mostly below 1, and spread over the range
        expect(f1s.filter(v => v < 1).length / f1s.length).toBeGreaterThan(0.99);
        expect(Math.max(...f1s)).toBeGreaterThan(0.7);
    });

    it("is continuous: close inputs give close values", () => {
        const n = new WorleyNoise(3);
        const eps = 1e-5;

        for (const [x, y, z] of samples(2000)) {
            expect(Math.abs(n.noise2(x + eps, y) - n.noise2(x, y))).toBeLessThan(1e-4);
            expect(Math.abs(n.noise3(x, y + eps, z) - n.noise3(x, y, z))).toBeLessThan(1e-4);
        }
    });

    it("is a regular grid with no jitter", () => {
        for (const distance of DISTANCES) {
            const n = new WorleyNoise(1, { distance, jitter: 0 });

            for (const [x, y] of samples(500)) {
                const fx = x - Math.floor(x) - 0.5;
                const fy = y - Math.floor(y) - 0.5;
                expect(n.noise2(x, y)).toBeCloseTo(metric(distance, fx, fy), 9);
            }
        }
    });

    it.each(DISTANCES)("finds the exact F1 and F2 (%s), even with far feature points", distance => {
        const n = new WorleyNoise(5, { distance });
        // every feature point of the area, collected from the nearest points around
        const points = new Map<string, [number, number]>();

        for (let y = -12; y <= 12; y += 0.05) {
            for (let x = -12; x <= 12; x += 0.05) {
                const c = n.cell2(x, y);
                points.set(`${c.x},${c.y}`, [c.x, c.y]);
            }
        }

        const all = [...points.values()];
        const r = new Random(9);

        for (let i = 0; i < 3000; i++) {
            const x = r.float(-6, 6);
            const y = r.float(-6, 6);
            const d = all.map(([px, py]) => metric(distance, px - x, py - y)).sort((a, b) => a - b);
            const c = n.cell2(x, y);
            expect(c.f1).toBeCloseTo(d[0] as number, 12);
            expect(c.f2).toBeCloseTo(d[1] as number, 12);
        }
    });

    it("gives the same id inside a cell, other ids to other cells", () => {
        const n = new WorleyNoise(11);
        const c = n.cell2(0.5, 0.5);
        expect(n.cell2(c.x + 0.01, c.y - 0.01).id).toBe(c.id);
        const ids = new Set(samples(500).map(([x, y]) => n.cell2(x, y).id));
        expect(ids.size).toBeGreaterThan(450);
    });

    it("clamps the jitter", () => {
        expect(new WorleyNoise(1, { jitter: 3 }).jitter).toBe(1);
        expect(new WorleyNoise(1, { jitter: -1 }).jitter).toBe(0);
    });
});
