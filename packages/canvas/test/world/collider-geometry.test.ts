/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    type CastResult,
    castShape,
    closestPointOnShape,
    colliderAabb,
    colliderOutline,
    containsPoint,
    createWorld,
    type DistanceResult,
    raycastShape,
    type ShapeRayHit,
    shapeDistance,
    shapeOutline,
    support,
} from "../../src/world/index";

function distanceResult(): DistanceResult {
    return { distance: 0, ax: 0, ay: 0, bx: 0, by: 0, normalX: 0, normalY: 0 };
}

function rayHit(): ShapeRayHit {
    return { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
}

describe("collider geometry", () => {
    it("places the outline of a collider with its offset", () => {
        const world = createWorld();
        const crate = world.spawn({
            x: 10,
            y: 20,
            collider: { type: "box", width: 4, height: 2, offset: { x: 1, y: 0 } },
        });
        const outline = colliderOutline(world, crate.index);
        expect(Array.from(outline.points.subarray(0, 8))).toEqual([9, 19, 13, 19, 13, 21, 9, 21]);
        expect(colliderAabb(world, crate.index).width).toBe(4);
        expect(containsPoint(world, crate.index, 12.9, 20.9)).toBe(true);
        expect(containsPoint(world, crate.index, 8.9, 20)).toBe(false);
    });

    it("turns the outline with its body, offset included, and by its own angle", () => {
        const world = createWorld();
        // a quarter turn: the offset (1, 0) goes up, the 4 × 2 box stands
        const crate = world.spawn({
            x: 10,
            y: 20,
            rotation: Math.PI / 2,
            collider: { type: "box", width: 4, height: 2, offset: { x: 1, y: 0 } },
        });
        const box = colliderAabb(world, crate.index);
        expect([box.x, box.y, box.width, box.height].map((value: number) => Number(value.toFixed(6)))).toEqual([
            9, 19, 2, 4,
        ]);
        expect(containsPoint(world, crate.index, 10, 22.9)).toBe(true);
        expect(containsPoint(world, crate.index, 11.9, 20)).toBe(false);
        // the same box turned back by its collider's angle: lying again
        const flat = world.spawn({
            rotation: Math.PI / 2,
            collider: { type: "box", width: 4, height: 2, angle: -Math.PI / 2 },
        });
        expect(colliderAabb(world, flat.index).width).toBeCloseTo(4);
    });

    it("measures distances with GJK, radii included", () => {
        const a = shapeOutline({ type: "circle", radius: 2 }, { x: 0, y: 0 });
        const b = shapeOutline({ type: "box", width: 2, height: 2 }, { x: 10, y: 10 });
        const out = distanceResult();
        // from (0, 0) to the corner (9, 9), minus the radius
        expect(shapeDistance(a, b, out)).toBeCloseTo(Math.hypot(9, 9) - 2);
        expect(out.normalX).toBeCloseTo(Math.SQRT1_2);
        expect(out.normalY).toBeCloseTo(Math.SQRT1_2);
        const c = shapeOutline({ type: "capsule", radius: 1, height: 6 }, { x: 4, y: 0 });
        expect(shapeDistance(a, c, out)).toBeCloseTo(1);
        const d = shapeOutline(
            {
                type: "polygon",
                points: [
                    { x: -1, y: -1 },
                    { x: 1, y: -1 },
                    { x: 0, y: 1 },
                ],
            },
            { x: 1, y: 0 },
        );
        // overlapping: minus the depth, past the edge from (1, 1) to (0, -1) at 1 / √5 from the center
        expect(shapeDistance(a, d, out)).toBeCloseTo(-(2 - 1 / Math.sqrt(5)), 9);
        expect(out.normalX).toBeCloseTo(2 / Math.sqrt(5), 9);
        expect(out.normalY).toBeCloseTo(-1 / Math.sqrt(5), 9);
    });

    it("casts a shape until it touches", () => {
        const moving = shapeOutline({ type: "circle", radius: 1 }, { x: 0, y: 0 });
        const wall = shapeOutline({ type: "box", width: 2, height: 20 }, { x: 10, y: 0 });
        const out: CastResult = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };
        expect(castShape(moving, 20, 0, wall, out)).toBe(true);
        // the circle stops at x = 8: 8 / 20 of the way
        expect(out.fraction).toBeCloseTo(0.4, 2);
        expect(out.normalX).toBeCloseTo(-1);
        expect(castShape(moving, 0, 20, wall, out)).toBe(false);
    });

    it("hits circles, boxes, capsules and segments with rays", () => {
        const hit = rayHit();
        const from = { x: -10, y: 0 };
        const to = { x: 10, y: 0 };
        expect(raycastShape(shapeOutline({ type: "circle", radius: 2 }, { x: 0, y: 0 }), from, to, hit)).toBe(true);
        expect([hit.fraction, hit.x, hit.normalX]).toEqual([0.4, -2, -1]);
        expect(raycastShape(shapeOutline({ type: "box", width: 4, height: 4 }, { x: 0, y: 0 }), from, to, hit)).toBe(
            true,
        );
        expect([hit.x, hit.normalX, hit.normalY]).toEqual([-2, -1, 0]);
        const capsule = shapeOutline({ type: "capsule", radius: 1, height: 6 }, { x: 0, y: 0 });
        expect(raycastShape(capsule, { x: -10, y: 1 }, { x: 10, y: 1 }, hit)).toBe(true);
        expect(hit.x).toBeCloseTo(-1);
        expect(raycastShape(capsule, { x: 0, y: 10 }, { x: 0, y: -10 }, hit)).toBe(true);
        expect([hit.y, hit.normalY]).toEqual([3, 1]);
        const segment = shapeOutline({ type: "segment", a: { x: 0, y: -5 }, b: { x: 0, y: 5 } }, { x: 0, y: 0 });
        expect(raycastShape(segment, from, to, hit)).toBe(true);
        expect([hit.fraction, hit.normalX]).toEqual([0.5, -1]);
    });

    it("starts inside: a solid hit at fraction 0, or no hit", () => {
        const circle = shapeOutline({ type: "circle", radius: 5 }, { x: 0, y: 0 });
        const hit = rayHit();
        expect(raycastShape(circle, { x: 0, y: 0 }, { x: 10, y: 0 }, hit)).toBe(true);
        expect([hit.fraction, hit.normalX]).toEqual([0, -1]);
        expect(raycastShape(circle, { x: 0, y: 0 }, { x: 10, y: 0 }, hit, false)).toBe(false);
    });

    it("finds closest points and support points", () => {
        const box = shapeOutline({ type: "box", width: 4, height: 4 }, { x: 0, y: 0 });
        const outside = closestPointOnShape(box, 5, 6);
        expect([outside.x, outside.y, outside.inside]).toEqual([2, 2, false]);
        expect(outside.distance).toBeCloseTo(5);
        const inside = closestPointOnShape(box, 1.5, 0);
        expect([inside.x, inside.inside, inside.distance]).toEqual([2, true, 0]);
        const circle = shapeOutline({ type: "circle", radius: 2 }, { x: 1, y: 1 });
        const point = support(circle, 0, 3);
        expect([point.x, point.y]).toEqual([1, 3]);
    });
});
