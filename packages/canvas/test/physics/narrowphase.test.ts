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
    collideShapes,
    createManifold,
    createPolygon,
    type Manifold,
    type Polygon,
    placePolygon,
} from "../../src/physics/narrowphase";
import {
    type ConvexOutline,
    createOutline,
    type DistanceResult,
    type ShapeGeometry,
    shapeDistance,
    shapeOutline,
} from "../../src/world/index";

/** Speculative distance of the tests: pairs closer than this get a manifold. */
const MAX_DISTANCE = 2;
const SLOP = 0.05;
const KINDS = ["circle", "box", "polygon", "capsule", "segment"] as const;

type Kind = (typeof KINDS)[number];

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
            // up to 8 points around a circle: a convex polygon of 3 to 8 vertices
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

function polygonOf(outline: ConvexOutline): Polygon {
    return placePolygon(createPolygon(), outline.points, outline.count, 0, 0, 1, 0, outline.radius);
}

/** An outline moved by (dx, dy). */
function moved(outline: ConvexOutline, dx: number, dy: number, out: ConvexOutline): ConvexOutline {
    out.points = new Float64Array(outline.points.length);
    out.count = outline.count;
    out.radius = outline.radius;

    for (let i = 0; i < outline.count; i++) {
        out.points[i * 2] = (outline.points[i * 2] as number) + dx;
        out.points[i * 2 + 1] = (outline.points[i * 2 + 1] as number) + dy;
    }

    return out;
}

const result: DistanceResult = { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
const shifted = createOutline();

/** How far b must move along (nx, ny) for the two outlines to stop overlapping (GJK by bisection). */
function separatingMove(a: ConvexOutline, b: ConvexOutline, nx: number, ny: number): number {
    let low = 0;
    let high = 1;

    while (shapeDistance(a, moved(b, nx * high, ny * high, shifted), result) <= 0) {
        high *= 2;
    }

    for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;

        if (shapeDistance(a, moved(b, nx * middle, ny * middle, shifted), result) <= 0) {
            low = middle;
        } else {
            high = middle;
        }
    }

    return high;
}

/** The distance between a and the shape b placed at s along (dx, dy). */
function distanceAt(a: ConvexOutline, b: ShapeGeometry, rotation: number, dx: number, dy: number, s: number): number {
    return shapeDistance(a, shapeOutline(b, { x: dx * s, y: dy * s, rotation }, shifted), result);
}

/**
 * Where to put b along the line (dx, dy) through a's origin: `gap` past the point where it touches a (negative:
 * overlapping). The distance along a line is convex: its lowest point, then the edge of the zero stretch.
 */
function placeAlong(a: ConvexOutline, b: ShapeGeometry, rotation: number, dx: number, dy: number, gap: number): number {
    let low = -80;
    let high = 80;

    for (let i = 0; i < 50; i++) {
        const left = low + (high - low) / 3;
        const right = high - (high - low) / 3;

        if (distanceAt(a, b, rotation, dx, dy, left) < distanceAt(a, b, rotation, dx, dy, right)) {
            high = right;
        } else {
            low = left;
        }
    }

    const deepest = (low + high) / 2;

    if (distanceAt(a, b, rotation, dx, dy, deepest) > 0) {
        return deepest + Math.max(gap, 0);
    }

    let inside = deepest;
    let outside = 80;

    for (let i = 0; i < 50; i++) {
        const middle = (inside + outside) / 2;

        if (distanceAt(a, b, rotation, dx, dy, middle) > 0) {
            outside = middle;
        } else {
            inside = middle;
        }
    }

    return Math.max(outside + gap, deepest);
}

/** The smallest separating move over many directions: the penetration depth, approximately. */
function penetration(a: ConvexOutline, b: ConvexOutline): number {
    let best = Infinity;

    for (let k = 0; k < 72; k++) {
        const angle = (k / 72) * Math.PI * 2;
        best = Math.min(best, separatingMove(a, b, Math.cos(angle), Math.sin(angle)));
    }

    return best;
}

function minSeparation(m: Manifold): number {
    let min = Infinity;

    for (let p = 0; p < m.count; p++) {
        min = Math.min(min, m.separation[p] as number);
    }

    return min;
}

describe("manifolds of every pair of shapes, against GJK", () => {
    for (const kindA of KINDS) {
        for (const kindB of KINDS) {
            it(`${kindA} against ${kindB}`, () => {
                const rng = new Random(`${kindA}-${kindB}`);
                const m = createManifold();
                let separated = 0;
                let overlapping = 0;

                for (let trial = 0; trial < 60; trial++) {
                    const shapeA = randomShape(kindA, rng);
                    const shapeB = randomShape(kindB, rng);
                    const outlineA = shapeOutline(shapeA, { x: 0, y: 0, rotation: rng.float(0, Math.PI * 2) });
                    const rotation = rng.float(0, Math.PI * 2);
                    const angle = rng.float(0, Math.PI * 2);
                    const dx = Math.cos(angle);
                    const dy = Math.sin(angle);
                    const along = placeAlong(outlineA, shapeB, rotation, dx, dy, rng.float(-5, MAX_DISTANCE + 2));
                    const at = { x: dx * along, y: dy * along, rotation };
                    const outlineB = shapeOutline(shapeB, at, createOutline());
                    const distance = shapeDistance(outlineA, outlineB, result);
                    const gjkNormalX = result.normalX;
                    const gjkNormalY = result.normalY;
                    collideShapes(polygonOf(outlineA), polygonOf(outlineB), SLOP, MAX_DISTANCE, m);

                    if (distance > MAX_DISTANCE + 1e-6) {
                        expect(m.count).toBe(0);
                        continue;
                    }

                    expect(m.count).toBeGreaterThan(0);
                    expect(Math.hypot(m.normalX, m.normalY)).toBeCloseTo(1, 9);
                    const separation = minSeparation(m);

                    if (distance > 0.01) {
                        // apart: the closest points of the two outlines, and the direction between them. A rounded
                        // edge clipped against a corner measures along the face normal, as Box2D does: within 1 %
                        separated++;
                        expect(Math.abs(separation - distance)).toBeLessThan(1e-6 + distance * 0.01);
                        expect(m.normalX * gjkNormalX + m.normalY * gjkNormalY).toBeGreaterThan(0.99);
                        continue;
                    }

                    if (distance > 0) {
                        continue;
                    }

                    // overlapping: the depth is the move along the normal that separates them, and the shortest one
                    overlapping++;
                    const depth = -separation;
                    expect(depth).toBeGreaterThan(0);
                    expect(depth).toBeCloseTo(separatingMove(outlineA, outlineB, m.normalX, m.normalY), 3);
                    expect(depth).toBeLessThan(penetration(outlineA, outlineB) * 1.01 + 0.05);
                }

                expect(separated).toBeGreaterThan(5);
                expect(overlapping).toBeGreaterThan(5);
            });
        }
    }
});

describe("manifolds of two points", () => {
    it("gives a capsule lying on a segment two points, one at each end of its core", () => {
        const m = createManifold();
        const ground = shapeOutline({ type: "segment", a: { x: -50, y: 0 }, b: { x: 50, y: 0 } }, { x: 0, y: 0 });
        const capsule = shapeOutline(
            { type: "capsule", radius: 5, height: 30 },
            { x: 0, y: 4.9, rotation: Math.PI / 2 },
            createOutline(),
        );
        collideShapes(polygonOf(ground), polygonOf(capsule), SLOP, MAX_DISTANCE, m);
        expect(m.count).toBe(2);
        expect(m.normalX).toBeCloseTo(0);
        expect(m.normalY).toBeCloseTo(1);
        expect(m.separation[0]).toBeCloseTo(-0.1);
        expect(m.separation[1]).toBeCloseTo(-0.1);
        const xs = [m.x[0] as number, m.x[1] as number].sort((a: number, b: number) => a - b);
        expect(xs[0]).toBeCloseTo(-10);
        expect(xs[1]).toBeCloseTo(10);
    });

    it("gives a polygon resting on a face two points, and a capsule standing on a box one", () => {
        const m = createManifold();
        const floor = shapeOutline({ type: "box", width: 100, height: 10 }, { x: 0, y: -5 });
        const hexagon: { x: number; y: number }[] = [];

        for (let i = 0; i < 6; i++) {
            hexagon.push({ x: Math.cos((i * Math.PI) / 3) * 10, y: Math.sin((i * Math.PI) / 3) * 10 });
        }

        const resting = shapeOutline({ type: "polygon", points: hexagon }, { x: 0, y: Math.sin(Math.PI / 3) * 10 });
        collideShapes(polygonOf(floor), polygonOf(resting), SLOP, MAX_DISTANCE, m);
        expect(m.count).toBe(2);
        expect(m.normalY).toBeCloseTo(1);
        const standing = shapeOutline({ type: "capsule", radius: 4, height: 30 }, { x: 0, y: 15 }, createOutline());
        collideShapes(polygonOf(floor), polygonOf(standing), SLOP, MAX_DISTANCE, m);
        // the top of the core is 22 units away: left out of the manifold
        expect(m.count).toBe(1);
        expect(m.separation[0]).toBeCloseTo(0);
    });
});
