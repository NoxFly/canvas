/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createPhysics, type Physics } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    Body,
    Collider,
    ColliderKind,
    type Contact,
    convexHull,
    createWorld,
    type Entity,
    type EntityContact,
    type World,
} from "../../src/world/index";
import { createFakePhysics } from "./fake-engine";

const DT = 1 / 60;

/** A world and the physics that steps it. */
interface PhysicsSetup {
    world: World;
    physics: Physics;
}

function setup(gravity = -1000): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: gravity } });
    return { world, physics };
}

/** A static floor whose top is at y = 0. */
function floor(world: World): Entity {
    return world.spawn({ y: -10, shape: { type: "rect", width: 2000, height: 20 }, body: "static" });
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

function regular(count: number, radius: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];

    for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }

    return points;
}

/** The angle of a turn, brought into [-period/2, period/2]. */
function wrapped(angle: number, period: number): number {
    return angle - Math.round(angle / period) * period;
}

describe("convex hull of a polygon collider", () => {
    it("keeps the hull, anticlockwise, without the inner points", () => {
        const hull = convexHull([
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 5, y: 2 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
            { x: 5, y: 5 },
        ]);
        expect(hull).toEqual([
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
        ]);
    });

    it("cuts the collider of a polygon shape down to 8 vertices, keeping the widest ones", () => {
        const { world } = setup();
        const wheel = world.spawn({ shape: { type: "polygon", points: regular(12, 20) }, body: "dynamic" });
        const collider = world.fields(Collider);
        const points = collider.points[wheel.index] as Float64Array;
        expect(collider.kind[wheel.index]).toBe(ColliderKind.Polygon);
        expect(points.length).toBe(16);

        // every kept vertex is one of the twelve
        for (let i = 0; i < points.length; i += 2) {
            expect(Math.hypot(points[i] as number, points[i + 1] as number)).toBeCloseTo(20, 9);
        }
    });

    it("throws for an explicit polygon of more than 8 vertices, or fewer than 3", () => {
        const { world } = setup();
        expect(() => world.spawn({ collider: { type: "polygon", points: regular(9, 20) }, body: "dynamic" })).toThrow(
            "World.setCollider: a polygon collider needs 3 to 8 vertices on its convex hull, not 9",
        );
        expect(() =>
            world.spawn({
                collider: {
                    type: "polygon",
                    points: [
                        { x: 0, y: 0 },
                        { x: 1, y: 1 },
                        { x: 2, y: 2 },
                    ],
                },
                body: "dynamic",
            }),
        ).toThrow("not 2");
    });

    it("gives a polygon the mass and inertia of its area", () => {
        const { world } = setup();
        const square = [
            { x: -10, y: -10 },
            { x: 10, y: -10 },
            { x: 10, y: 10 },
            { x: -10, y: 10 },
        ];
        const polygon = world.spawn({ collider: { type: "polygon", points: square }, body: "dynamic" });
        const box = world.spawn({ collider: { type: "box", width: 20, height: 20 }, body: "dynamic" });
        expect(polygon.mass).toBeCloseTo(box.mass, 9);
        expect(polygon.inertia).toBeCloseTo(box.inertia, 6);
    });
});

describe("polygons, capsules and segments in the built-in engine", () => {
    it("lays a hexagon down flat on a face", () => {
        const { world } = setup();
        floor(world);
        const apothem = 20 * Math.cos(Math.PI / 6);
        const hexagon = world.spawn({
            y: 60,
            rotation: 0.4,
            shape: { type: "polygon", points: regular(6, 20) },
            body: { type: "dynamic", friction: 0.6 },
        });
        run(world, 240);
        expect(Math.abs(wrapped(hexagon.rotation, Math.PI / 3))).toBeLessThan(0.01);
        expect(hexagon.y).toBeGreaterThan(apothem - 0.1);
        expect(hexagon.y).toBeLessThan(apothem + 0.05);
        expect(Math.abs(hexagon.angularVelocity)).toBeLessThan(0.01);
    });

    it("stands a capsule up on its end and lays one down on its side", () => {
        const { world } = setup();
        floor(world);
        const standing = world.spawn({
            x: -100,
            y: 40,
            collider: { type: "capsule", radius: 6, height: 50 },
            body: { type: "dynamic", lockRotation: true },
        });
        const lying = world.spawn({
            x: 100,
            y: 40,
            rotation: Math.PI / 2,
            collider: { type: "capsule", radius: 6, height: 50 },
            body: "dynamic",
        });
        run(world, 180);
        expect(standing.y).toBeCloseTo(25, 0);
        expect(lying.y).toBeCloseTo(6, 0);
        expect(Math.abs(wrapped(lying.rotation - Math.PI / 2, Math.PI))).toBeLessThan(0.01);
        expect(Math.abs(lying.vx)).toBeLessThan(0.5);
    });

    it("rolls a ball down a slope made of a segment, never through it", () => {
        const { world } = setup();
        // the line y = -x / 2
        world.spawn({ collider: { type: "segment", a: { x: -400, y: 200 }, b: { x: 400, y: -200 } }, body: "static" });
        const ball = world.spawn({ x: -300, y: 170, shape: { type: "circle", radius: 15 }, body: "dynamic" });
        let lowest = Infinity;

        for (let i = 0; i < 90; i++) {
            world.step(DT);
            // height above the line, along its normal (1, 2) / √5
            lowest = Math.min(lowest, (ball.x + 2 * ball.y) / Math.sqrt(5));
        }

        expect(ball.x).toBeGreaterThan(-100);
        expect(lowest).toBeGreaterThan(14);
        expect((ball.x + 2 * ball.y) / Math.sqrt(5)).toBeCloseTo(15, 0);
        expect(ball.angularVelocity).toBeLessThan(0);
    });

    it("lets a capsule slide on its side along a segment, without friction", () => {
        const { world } = setup();
        world.spawn({ collider: { type: "segment", a: { x: -300, y: 0 }, b: { x: 300, y: 0 } }, body: "static" });
        const sled = world.spawn({
            x: -200,
            y: 8,
            rotation: Math.PI / 2,
            velocity: { x: 300, y: 0 },
            collider: { type: "capsule", radius: 8, height: 60 },
            body: { type: "dynamic", friction: 0 },
        });
        let highest = 0;

        for (let i = 0; i < 60; i++) {
            world.step(DT);
            highest = Math.max(highest, sled.y);
        }

        expect(sled.x).toBeGreaterThan(50);
        expect(highest).toBeLessThan(8.5);
        expect(sled.vx).toBeGreaterThan(290);
    });
});

describe("compound bodies", () => {
    /** A body of two 20 × 20 boxes, the second one `dx` to the right as a child. */
    function pair(world: World, dx: number): { root: Entity; child: Entity } {
        const root = world.spawn({ shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        const child = world.spawn({
            parent: root,
            x: dx,
            shape: { type: "rect", width: 20, height: 20 },
            collider: true,
        });
        return { root, child };
    }

    it("gives the body the summed mass, the center between the parts and the inertia by Huygens", () => {
        const { world } = setup();
        const single = world.spawn({ shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        const { root, child } = pair(world, 30);
        const body = world.fields(Body);
        expect(world.has(child.index, Body)).toBe(false);
        expect(world.has(child.index, Collider)).toBe(true);
        expect(root.mass).toBeCloseTo(single.mass * 2, 9);
        expect(body.centerX[root.index]).toBeCloseTo(15, 9);
        expect(body.centerY[root.index]).toBeCloseTo(0, 9);
        expect(root.inertia).toBeCloseTo(2 * (single.inertia + single.mass * 15 * 15), 6);
    });

    it("places a part by its parent chain, offset and angle", () => {
        const { world, physics } = setup(0);
        const root = world.spawn({ collider: { type: "circle", radius: 1 }, body: "dynamic", rotation: Math.PI / 2 });
        const arm = world.spawn({ parent: root, x: 10, rotation: Math.PI / 2 });
        const hand = world.spawn({
            parent: arm,
            x: 5,
            collider: { type: "box", width: 2, height: 2, offset: { x: 1, y: 0 } },
        });
        // the hand sits at (10, 5) in the root's frame, turned a quarter: its box at (10, 6), so (-6, 10) in the world
        expect(physics.raycast({ x: -100, y: 12 }, { x: 100, y: 12 })).toBeNull();
        const hit = physics.raycast({ x: -100, y: 10 }, { x: 100, y: 10 });
        expect(hit?.entity.index).toBe(hand.index);
        expect(hit?.body.index).toBe(root.index);
        expect(hit?.x).toBeCloseTo(-7, 6);
    });

    it("never lets the parts of a body collide with each other", () => {
        const { world } = setup(0);
        const { root } = pair(world, 5);
        run(world, 30);
        expect(root.vx).toBe(0);
        expect(root.vy).toBe(0);
        expect(root.angularVelocity).toBe(0);
    });

    it("lands an L shape on its long side and reports the root as body", () => {
        const { world, physics } = setup();
        const ground = floor(world);
        const root = world.spawn({ y: 40, shape: { type: "rect", width: 80, height: 20 }, body: "dynamic" });
        const leg = world.spawn({
            parent: root,
            x: -30,
            y: 30,
            shape: { type: "rect", width: 20, height: 40 },
            collider: true,
        });
        const seen: Contact[] = [];
        let other: Entity | null = null;

        leg.onCollisionStart((entity: Entity, contact: Contact) => {
            other = entity;
            seen.push({ ...contact });
        });

        run(world, 180);
        expect(root.y).toBeCloseTo(10, 0);
        expect(Math.abs(wrapped(root.rotation, Math.PI * 2))).toBeLessThan(0.01);
        // the leg stands up on the root: it never touches the floor; the root does
        expect(seen).toHaveLength(0);
        const contacts = physics.contactsOf(root);
        expect(contacts.length).toBeGreaterThan(0);

        contacts.forEach((contact: EntityContact) => {
            expect(contact.body.index).toBe(root.index);
            expect(contact.otherBody.index).toBe(ground.index);
        });

        // upside down, the leg lands first
        root.teleport(0, 120, Math.PI);
        root.vx = 0;
        root.vy = 0;
        root.angularVelocity = 0;
        run(world, 120);
        expect(other).not.toBeNull();
        expect(seen.length).toBeGreaterThan(0);
        expect(seen[0]?.body.index).toBe(root.index);
        expect(seen[0]?.otherBody.index).toBe(ground.index);
        const legContacts = physics.contactsOf(leg);
        expect(legContacts.length).toBeGreaterThan(0);
        expect(legContacts[0]?.body.index).toBe(root.index);
    });

    it("updates the mass when a part joins, leaves or is destroyed", () => {
        const { world } = setup();
        const single = world.spawn({ shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        const { root, child } = pair(world, 30);
        child.setParent(null);
        expect(root.mass).toBeCloseTo(single.mass, 9);
        expect(world.fields(Body).centerX[root.index]).toBeCloseTo(0, 9);
        child.setParent(root);
        expect(root.mass).toBeCloseTo(single.mass * 2, 9);
        child.destroy();
        expect(root.mass).toBeCloseTo(single.mass, 9);
        expect(root.inertia).toBeCloseTo(single.inertia, 6);
    });

    it("scales the density of every part for an explicit mass", () => {
        const { world } = setup();
        const { root } = pair(world, 30);
        root.mass = 4;
        expect(root.mass).toBeCloseTo(4, 9);
        expect(world.fields(Body).centerX[root.index]).toBeCloseTo(15, 9);
    });

    it("forbids a body on a child, and needs a shape for collider: true", () => {
        const { world } = setup();
        const root = world.spawn({ body: "dynamic", shape: { type: "circle", radius: 5 } });
        expect(() => world.spawn({ parent: root, body: "dynamic" })).toThrow("cannot have a body");
        expect(() => world.spawn({ parent: root, collider: true })).toThrow("collider: true needs");
    });

    it("leaves a part out of queries when its body is excluded", () => {
        const { world, physics } = setup(0);
        const { root, child } = pair(world, 30);
        const hit = physics.raycast({ x: 30, y: 100 }, { x: 30, y: -100 });
        expect(hit?.entity.index).toBe(child.index);
        expect(hit?.body.index).toBe(root.index);
        expect(physics.raycast({ x: 30, y: 100 }, { x: 30, y: -100 }, { exclude: root })).toBeNull();
    });

    it("is refused at the step by an engine that does not handle compounds", () => {
        const world = createWorld();
        const physics = createFakePhysics(world);
        expect(physics.features.compound).toBe(false);
        pair(world, 30);
        expect(() => world.step(DT)).toThrow("(a compound body)");
    });
});

describe("saving shapes and compound bodies", () => {
    /** A polygon, a capsule, a segment and an L made of a bar and a child leg, on a floor. */
    function scene(world: World): void {
        floor(world);
        world.spawn({
            x: -200,
            y: 60,
            rotation: 0.5,
            shape: { type: "polygon", points: regular(6, 20) },
            body: "dynamic",
        });
        world.spawn({
            x: -80,
            y: 60,
            rotation: 1,
            collider: { type: "capsule", radius: 8, height: 50 },
            body: "dynamic",
        });
        world.spawn({ collider: { type: "segment", a: { x: 40, y: 0 }, b: { x: 140, y: 60 } }, body: "static" });
        const bar = world.spawn({
            x: 250,
            y: 80,
            rotation: 0.8,
            shape: { type: "rect", width: 80, height: 20 },
            body: "dynamic",
        });
        world.spawn({ parent: bar, x: -30, y: 30, shape: { type: "rect", width: 20, height: 40 }, collider: true });
    }

    it("keeps the points, the kinds, the parts and the mass, and plays on the same", () => {
        const { world } = setup();
        scene(world);
        run(world, 20);
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = setup();
        const { entities } = loadWorld(next.world, data);
        next.physics.reset();
        const before = world.query([Collider]).entities.slice(0, world.query([Collider]).count);
        const after = entities.filter((e: Entity) => next.world.has(e.index, Collider));
        const collider = world.fields(Collider);
        const loaded = next.world.fields(Collider);
        expect(after).toHaveLength(before.length);

        // the same entity is where it was
        const twin = (index: number): Entity => {
            const original = world.entity(index);
            return after.find((e: Entity) => e.x === original.x && e.y === original.y) as Entity;
        };

        before.forEach((index: number) => {
            const e = twin(index);
            expect(loaded.kind[e.index]).toBe(collider.kind[index]);
            expect(Array.from(loaded.points[e.index] ?? [])).toEqual(Array.from(collider.points[index] ?? []));
        });

        const original = world.entity(before.find((index: number) => world.childrenOf(index).length > 0) as number);
        const bar = twin(original.index);
        const leg = bar.children[0] as Entity;
        expect(next.world.has(leg.index, Body)).toBe(false);
        expect(next.world.has(leg.index, Collider)).toBe(true);
        expect(bar.mass).toBeCloseTo(original.mass, 9);
        expect(bar.inertia).toBeCloseTo(original.inertia, 6);
        run(world, 60);
        run(next.world, 60);
        expect(bar.x).toBeCloseTo(original.x, 6);
        expect(bar.rotation).toBeCloseTo(original.rotation, 6);
    });
});
