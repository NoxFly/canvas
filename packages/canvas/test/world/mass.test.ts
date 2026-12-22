/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Body, Collider, convexHull, createWorld, massProperties, shapeMass } from "../../src/world/index";

describe("mass properties", () => {
    it("computes circles, boxes, capsules and segments", () => {
        const circle = shapeMass({ type: "circle", radius: 10 }, 2);
        expect(circle.mass).toBeCloseTo(200 * Math.PI);
        expect(circle.inertia).toBeCloseTo((circle.mass * 100) / 2);
        const box = shapeMass({ type: "box", width: 10, height: 20 }, 1);
        expect(box.mass).toBe(200);
        expect(box.inertia).toBeCloseTo((200 * 500) / 12);
        // a capsule without a core is a circle
        const round = shapeMass({ type: "capsule", radius: 3, height: 6 }, 1);
        const disk = shapeMass({ type: "circle", radius: 3 }, 1);
        expect(round.mass).toBeCloseTo(disk.mass);
        expect(round.inertia).toBeCloseTo(disk.inertia);
        const capsule = shapeMass({ type: "capsule", radius: 1, height: 12 }, 1);
        expect(capsule.area).toBeCloseTo(Math.PI + 20);
        expect(shapeMass({ type: "segment", a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }, 1).mass).toBe(0);
    });

    it("gives a polygon the mass of its convex hull, about its centroid", () => {
        const square = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 5, y: 5 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
        ];
        expect(convexHull(square)).toHaveLength(4);
        const polygon = shapeMass({ type: "polygon", points: square }, 1);
        const box = shapeMass({ type: "box", width: 10, height: 10 }, 1);
        expect(polygon.mass).toBeCloseTo(box.mass);
        expect(polygon.inertia).toBeCloseTo(box.inertia);
        expect([polygon.centerX, polygon.centerY]).toEqual([5, 5]);
    });

    it("gives a body the mass and inertia of its collider (Q25: computed by the world)", () => {
        const world = createWorld();
        const crate = world.spawn({ body: "dynamic", collider: { type: "box", width: 10, height: 20 } });
        const b = world.fields(Body);
        expect(crate.mass).toBeCloseTo(0.2);
        expect(crate.inertia).toBeCloseTo((0.2 * 500) / 12);
        expect(b.invInertia[crate.index]).toBeCloseTo(12 / 100);
        const props = massProperties(world, crate.index);
        expect(props.mass).toBeCloseTo(crate.mass);

        // a collider moved off the body: the center of mass follows it
        world.setCollider(crate.index, { type: "circle", radius: 5, offset: { x: 3, y: 0 } });
        expect(crate.mass).toBeCloseTo(0.025 * Math.PI);
        expect(b.centerX[crate.index]).toBe(3);
    });

    it("scales the density and the inertia with an explicit mass", () => {
        const world = createWorld();
        const crate = world.spawn({ body: { mass: 4 }, collider: { type: "box", width: 10, height: 10 } });
        expect(crate.mass).toBe(4);
        expect(crate.inertia).toBeCloseTo((4 * 200) / 12);
        expect(world.fields(Collider).density[crate.index]).toBeCloseTo(0.04);
        crate.mass = 8;
        expect(crate.inertia).toBeCloseTo((8 * 200) / 12);
        world.setBody(crate.index, "static");
        expect(world.fields(Body).invMass[crate.index]).toBe(0);
        expect(crate.mass).toBe(8);
    });

    it("weighs a body without collider by its density", () => {
        const world = createWorld();
        const point = world.spawn({ body: { density: 2 } });
        expect(point.mass).toBe(2);
        expect(point.inertia).toBe(0);
    });
});
