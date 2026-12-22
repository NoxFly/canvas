/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/index";
import {
    type ConvexOutline,
    createOutline,
    type DistanceResult,
    type ShapeGeometry,
    shapeDistance,
    shapeOutline,
} from "../../src/world/index";

const KINDS = ["circle", "box", "polygon", "capsule", "segment"] as const;

type Kind = (typeof KINDS)[number];

function result(): DistanceResult {
    return { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
}

function randomShape(kind: Kind, rng: Random): ShapeGeometry {
    switch (kind) {
        case "circle":
            return { type: "circle", radius: rng.float(3, 12) };
        case "box":
            return { type: "box", width: rng.float(4, 24), height: rng.float(4, 24) };
        case "capsule": {
            const radius = rng.float(2, 6);
            return { type: "capsule", radius, height: 2 * radius + rng.float(0, 20) };
        }
        case "segment":
            return {
                type: "segment",
                a: { x: rng.float(-15, 15), y: rng.float(-15, 15) },
                b: { x: rng.float(-15, 15), y: rng.float(-15, 15) },
            };
        default: {
            const count = rng.int(3, 8);
            const angles: number[] = [];

            for (let i = 0; i < count; i++) {
                angles.push(rng.float(0, Math.PI * 2));
            }

            angles.sort((a: number, b: number) => a - b);
            const points = angles.map((angle: number) => {
                const radius = rng.float(5, 14);
                return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
            });
            return { type: "polygon", points };
        }
    }
}

const probe = result();

/** How far b must move along the unit (nx, ny) to stop overlapping a (bisection on the sign of the distance). */
function separatingMove(a: ConvexOutline, b: ConvexOutline, nx: number, ny: number): number {
    let low = 0;
    let high = 1;

    while (shapeDistance(b, a, probe, nx * high, ny * high) < 0) {
        high *= 2;
    }

    for (let i = 0; i < 50; i++) {
        const middle = (low + high) / 2;

        if (shapeDistance(b, a, probe, nx * middle, ny * middle) < 0) {
            low = middle;
        } else {
            high = middle;
        }
    }

    return high;
}

/** The shortest move that parts a and b, over 720 directions: the reference of EPA. */
function referenceDepth(a: ConvexOutline, b: ConvexOutline): number {
    let best = Infinity;

    for (let i = 0; i < 720; i++) {
        const angle = (i / 720) * Math.PI * 2;
        best = Math.min(best, separatingMove(a, b, Math.cos(angle), Math.sin(angle)));
    }

    return best;
}

describe("GJK", () => {
    it("solves the simplex after each new vertex: a vertex of little gain leaves no stale weight", () => {
        const out = result();
        const point = shapeOutline({ type: "circle", radius: 0 }, { x: 0, y: 10 });
        // a first call that ends on a segment, weights 0.5 and 0.5
        const wide = shapeOutline({ type: "segment", a: { x: -10, y: 0 }, b: { x: 10, y: 0 } }, { x: 0, y: 0 });
        expect(shapeDistance(point, wide, out)).toBeCloseTo(10, 9);
        // the far end of this segment is barely higher than its near end: adding it to the simplex gains almost
        // nothing, and its weight would be the one left by the previous call (the witness went to (500, 15))
        const long = shapeOutline({ type: "segment", a: { x: 0, y: 0 }, b: { x: 1000, y: 1e-10 } }, { x: 0, y: 0 });
        expect(shapeDistance(point, long, out)).toBeCloseTo(10, 6);
        expect(out.ax).toBeCloseTo(0, 6);
        expect(out.ay).toBeCloseTo(10, 6);
        expect(out.bx).toBeCloseTo(0, 6);
        expect(out.by).toBeCloseTo(0, 6);
    });

    it("measures a segment along the edge of a square cell: outside, collinear, tangent", () => {
        const out = result();
        const cell = shapeOutline({ type: "box", width: 10, height: 10 }, { x: 5, y: 5 });
        const wide = shapeOutline({ type: "segment", a: { x: -10, y: 30 }, b: { x: 10, y: 30 } }, { x: 0, y: 0 });
        const point = shapeOutline({ type: "circle", radius: 0 }, { x: 0, y: 40 });
        // [segment from, segment to, distance]: along each edge of the cell (0 to 10 on both axes)
        const cases: [number, number, number, number, number][] = [
            // collinear with the top edge, beyond its end (the old GJK said 5.83: a stale weight)
            [12, 10, 20, 10, 2],
            [-20, 10, -0.01, 10, 0.01],
            [10, 10.5, 10, 20, 0.5],
            // parallel, just outside
            [0, 10.5, 10, 10.5, 0.5],
            [-3, 10.001, 13, 10.001, 0.001],
            [10.25, -5, 10.25, 15, 0.25],
            [-5, -0.75, 15, -0.75, 0.75],
            // tangent: on the edge, along it past both ends, from a corner outward
            [0, 10, 10, 10, 0],
            [2, 10, 8, 10, 0],
            [-5, 10, 15, 10, 0],
            [10, 10, 20, 10, 0],
            [10, -5, 10, 15, 0],
            [0, 0, 0, -8, 0],
        ];

        for (const [x0, y0, x1, y1, expected] of cases) {
            const segment = shapeOutline({ type: "segment", a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }, { x: 0, y: 0 });

            // after calls that leave weights behind, both ways round
            for (const [a, b] of [
                [segment, cell],
                [cell, segment],
            ] as const) {
                shapeDistance(point, wide, out);
                const distance = shapeDistance(a, b, out);
                expect(Math.abs(distance - expected)).toBeLessThan(1e-9);
                expect(out.bx - out.ax).toBeCloseTo(out.normalX * distance, 9);
                expect(out.by - out.ay).toBeCloseTo(out.normalY * distance, 9);
            }
        }
    });
});

describe("EPA", () => {
    it("gives the depth and the way out of two overlapping outlines, as the shortest move over 720 directions", () => {
        const out = result();
        const rng = new Random("epa");
        let checked = 0;

        for (const kindA of KINDS) {
            for (const kindB of KINDS) {
                for (let trial = 0; trial < 6; trial++) {
                    const a = shapeOutline(randomShape(kindA, rng), { x: 0, y: 0, rotation: rng.float(0, 7) });
                    const at = { x: rng.float(-6, 6), y: rng.float(-6, 6), rotation: rng.float(0, 7) };
                    const b = shapeOutline(randomShape(kindB, rng), at, createOutline());
                    const distance = shapeDistance(a, b, out);

                    if (distance >= 0) {
                        continue;
                    }

                    checked++;
                    const depth = -distance;
                    const { normalX, normalY } = out;
                    expect(Math.hypot(normalX, normalY)).toBeCloseTo(1, 9);
                    // the closest points: b - a = normal × distance
                    expect(out.bx - out.ax).toBeCloseTo(normalX * distance, 6);
                    expect(out.by - out.ay).toBeCloseTo(normalY * distance, 6);
                    // b moved out along the normal by the depth touches a; a little less, it still overlaps
                    const parted = shapeDistance(a, b, probe, -normalX * (depth + 1e-6), -normalY * (depth + 1e-6));
                    expect(parted).toBeGreaterThanOrEqual(-1e-6);
                    const still = shapeDistance(a, b, probe, -normalX * depth * 0.98, -normalY * depth * 0.98);
                    expect(still).toBeLessThan(0);
                    // and no shorter move exists
                    const reference = referenceDepth(a, b);
                    expect(depth).toBeLessThanOrEqual(reference + 1e-6);
                    expect(depth).toBeGreaterThan(reference * (1 - 1e-4) - 1e-6);
                }
            }
        }

        expect(checked).toBeGreaterThan(80);
    });

    it("parts shapes that share their center or lie on one line", () => {
        const out = result();
        const box = shapeOutline({ type: "box", width: 20, height: 8 }, { x: 0, y: 0 });
        // the same box at the same place: out by its height, the thinner way
        expect(shapeDistance(box, box, out)).toBeCloseTo(-8, 9);
        expect(Math.abs(out.normalY)).toBeCloseTo(1, 9);
        // two circles on one center: the sum of the radii
        const small = shapeOutline({ type: "circle", radius: 3 }, { x: 5, y: 5 });
        const large = shapeOutline({ type: "circle", radius: 4 }, { x: 5, y: 5 });
        expect(shapeDistance(small, large, out)).toBeCloseTo(-7, 9);
        // two capsules on one line: across, by the sum of the radii
        const tall = shapeOutline({ type: "capsule", radius: 2, height: 30 }, { x: 0, y: 0 });
        const short = shapeOutline({ type: "capsule", radius: 1, height: 10 }, { x: 0, y: 3 });
        expect(shapeDistance(tall, short, out)).toBeCloseTo(-3, 9);
        expect(Math.abs(out.normalX)).toBeCloseTo(1, 9);
        // a circle sunk in a box from above: out the top
        const floor = shapeOutline({ type: "box", width: 100, height: 20 }, { x: 0, y: -10 });
        const ball = shapeOutline({ type: "circle", radius: 5 }, { x: 0, y: 2 });
        expect(shapeDistance(ball, floor, out)).toBeCloseTo(-3, 9);
        expect(out.normalX).toBeCloseTo(0, 9);
        expect(out.normalY).toBeCloseTo(-1, 9);
    });
});
