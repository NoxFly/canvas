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
    Collider,
    ColliderKind,
    type ContactImpulse,
    type ContactView,
    createWorld,
    type Entity,
    type EntityContact,
    type World,
} from "../../src/world/index";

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

function floor(world: World, y = 0, restitution = 0.1): Entity {
    return world.spawn({ y, shape: { type: "rect", width: 2000, height: 20 }, body: { type: "static", restitution } });
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

function sum(contacts: readonly EntityContact[], key: "normalImpulse" | "tangentImpulse"): number {
    return contacts.reduce((total: number, contact: EntityContact) => total + contact[key], 0);
}

describe("contact impulses", () => {
    it("are about m·g·dt for a box at rest, in contactsOf and forEachContact alike", () => {
        const { world, physics } = setup();
        floor(world);
        const box = world.spawn({ y: 30.2, shape: { type: "rect", width: 40, height: 40 }, body: "dynamic" });
        run(world, 120);
        const contacts = physics.contactsOf(box);
        const expected = box.mass * 1000 * DT;
        let viewed = 0;

        physics.forEachContact((contact: ContactView) => {
            viewed += contact.normalImpulse;
        });

        expect(contacts).toHaveLength(1);
        expect(sum(contacts, "normalImpulse")).toBeGreaterThan(expected * 0.98);
        expect(sum(contacts, "normalImpulse")).toBeLessThan(expected * 1.02);
        expect(viewed).toBeCloseTo(sum(contacts, "normalImpulse"), 9);
        // at rest, nothing rubs
        expect(Math.abs(sum(contacts, "tangentImpulse"))).toBeLessThan(expected * 0.01);
    });

    it("add up to m·Δv over a hit, the bounce included", () => {
        for (const restitution of [0, 0.5]) {
            const { world, physics } = setup(0);
            floor(world, 0, 0);
            const box = world.spawn({
                y: 60,
                velocity: { x: 0, y: -600 },
                shape: { type: "rect", width: 30, height: 30 },
                body: { restitution, friction: 0 },
            });
            let total = 0;

            for (let i = 0; i < 30; i++) {
                world.step(DT);
                total += sum(physics.contactsOf(box), "normalImpulse");
            }

            const change = box.vy + 600;
            expect(box.vy).toBeCloseTo(600 * restitution, 0);
            expect(total).toBeCloseTo(box.mass * change, 1);
        }
    });

    it("show the hit in the step where the bodies meet, even if they were still apart when detected", () => {
        const { world, physics } = setup(0);
        const wall = world.spawn({ x: 100, shape: { type: "rect", width: 10, height: 200 }, body: "static" });
        // 25 units a step: the wall is met within a step, after which the ball flies back
        const ball = world.spawn({
            velocity: { x: 1500, y: 0 },
            shape: { type: "circle", radius: 5 },
            body: { restitution: 1 },
        });
        const order: string[] = [];
        let met = -1;

        physics.on("collisionStart", () => {
            order.push("start");
        });

        physics.on("contactImpulse", () => {
            order.push("impulse");
        });

        ball.impulseThreshold = 1;

        for (let i = 0; i < 10 && met < 0; i++) {
            world.step(DT);

            if (physics.contactsOf(wall).length > 0) {
                met = i;
            }
        }

        const contact = physics.contactsOf(ball)[0];
        expect(met).toBeGreaterThanOrEqual(0);
        expect(ball.vx).toBeLessThan(0);
        expect(contact?.depth).toBeGreaterThanOrEqual(0);
        expect(contact?.normalImpulse).toBeCloseTo(ball.mass * 3000, 0);
        expect(order).toEqual(["start", "impulse"]);
    });

    it("keep the largest impulse of a point in a substep in maxNormalImpulse", () => {
        const { world, physics } = setup();
        floor(world);
        const ball = world.spawn({ y: 20.2, shape: { type: "circle", radius: 10 }, body: "dynamic" });
        run(world, 60);
        const resting = physics.contactsOf(ball)[0] as EntityContact;
        // one point: the largest substep is at least the average one
        expect(resting.maxNormalImpulse).toBeGreaterThanOrEqual(resting.normalImpulse / physics.substeps - 1e-9);
        expect(resting.maxNormalImpulse).toBeLessThanOrEqual(resting.normalImpulse);
        ball.vy = -800;
        let peak = 0;

        for (let i = 0; i < 3; i++) {
            world.step(DT);
            peak = Math.max(peak, physics.contactsOf(ball)[0]?.maxNormalImpulse ?? 0);
        }

        expect(peak).toBeGreaterThan(resting.maxNormalImpulse * 10);
    });

    it("sign friction along the tangent, the normal turned clockwise, and bound it by μ × the normal impulse", () => {
        const { world, physics } = setup();
        floor(world);
        // floor first: the pair goes from the floor (a) to the box (b), the normal up, the tangent toward +x
        const box = world.spawn({
            y: 25.2,
            velocity: { x: 300, y: 0 },
            shape: { type: "rect", width: 30, height: 30 },
            body: { friction: 0.5, lockRotation: true },
        });
        run(world, 5);
        let view: { normal: number; tangent: number } | null = null;

        physics.forEachContact((contact: ContactView) => {
            view = { normal: contact.normalImpulse, tangent: contact.tangentImpulse };
        });

        const sliding = view as unknown as { normal: number; tangent: number };
        expect(box.vx).toBeGreaterThan(0);
        // friction holds the box back: against the tangent
        expect(sliding.tangent).toBeLessThan(0);
        expect(Math.abs(sliding.tangent)).toBeCloseTo(sliding.normal * 0.5 * Math.sqrt(0.4 / 0.5), 1);
    });

    it("are 0 for a sensor, and never raise an event for it", () => {
        const { world, physics } = setup();
        const zone = world.spawn({
            shape: { type: "rect", width: 200, height: 200 },
            body: { type: "static", impulseThreshold: 0 },
            collider: { sensor: true },
        });
        world.spawn({ y: 10, shape: { type: "circle", radius: 5 }, body: { impulseThreshold: 0 } });
        let events = 0;

        physics.on("contactImpulse", () => {
            events++;
        });

        run(world, 10);
        const contact = physics.contactsOf(zone)[0] as EntityContact;
        expect(contact).toBeDefined();
        expect([contact.normalImpulse, contact.tangentImpulse, contact.maxNormalImpulse]).toEqual([0, 0, 0]);
        expect(events).toBe(0);
    });
});

describe("contactImpulse and onImpulse", () => {
    /** A crate dropped from `height` on a floor; the events of the step it lands in, and of every step. */
    function drop(
        threshold: number,
        floorThreshold = Number.POSITIVE_INFINITY,
    ): { events: number; perStep: number; first: number } {
        const { world, physics } = setup();
        world.spawn({
            shape: { type: "rect", width: 2000, height: 20 },
            body: { type: "static", restitution: 0, impulseThreshold: floorThreshold },
        });
        // no bounce: it stays on the floor once landed, awake (a sleeping pair passes nothing)
        world.spawn({
            y: 200,
            shape: { type: "rect", width: 30, height: 30 },
            body: { restitution: 0, impulseThreshold: threshold, canSleep: false },
        });
        let events = 0;
        let perStep = 0;
        let first = -1;

        physics.on("contactImpulse", () => {
            events++;
        });

        for (let i = 0; i < 90; i++) {
            const before = events;
            world.step(DT);
            perStep = Math.max(perStep, events - before);

            if (first < 0 && events > 0) {
                first = i;
            }
        }

        return { events, perStep, first };
    }

    it("fire above the threshold only, never with the default Infinity", () => {
        // the crate weighs 0.9: about 15 a step at rest, several hundreds when it lands
        expect(drop(Number.POSITIVE_INFINITY).events).toBe(0);
        expect(drop(5000).events).toBe(0);
        const hit = drop(100);
        expect(hit.events).toBeGreaterThan(0);
        expect(hit.events).toBeLessThan(4);
        // at rest, every step from the landing
        const resting = drop(1);
        expect(resting.first).toBeGreaterThan(30);
        expect(resting.events).toBe(90 - resting.first);
    });

    it("take the lower threshold of the two bodies, and fire once per pair and step", () => {
        expect(drop(Number.POSITIVE_INFINITY, 100).events).toBeGreaterThan(0);
        expect(drop(5000, 100).events).toBe(drop(100, 5000).events);
        expect(drop(1).perStep).toBe(1);
    });

    it("call onImpulse of each side with the normal from itself, then the listeners from a to b", () => {
        const { world, physics } = setup();
        const calls: string[] = [];
        const ground = world.spawn({
            shape: { type: "rect", width: 400, height: 20 },
            body: "static",
            collider: {
                onImpulse(other: Entity, hit: ContactImpulse): void {
                    calls.push(`ground ${hit.normalY} ${other.index === crate.index} ${hit.body.index}`);
                },
            },
        });
        const crate = world.spawn({
            y: 120,
            shape: { type: "rect", width: 30, height: 30 },
            body: { impulseThreshold: 50 },
            collider: {
                onImpulse(other: Entity, hit: ContactImpulse): void {
                    calls.push(`crate ${hit.normalY} ${other.index === ground.index} ${hit.otherBody.index}`);
                    expect(hit.normalImpulse).toBeGreaterThanOrEqual(50);
                    expect(hit.approachSpeed).toBeGreaterThan(300);
                    expect(hit.maxNormalImpulse).toBeGreaterThan(0);
                    expect(hit.y).toBeCloseTo(10, 0);
                },
            },
        });

        physics.on("contactImpulse", (a: Entity, b: Entity, hit: ContactImpulse) => {
            calls.push(`listener ${a.index}-${b.index} ${hit.normalY}`);
        });

        run(world, 40);
        expect(calls.slice(0, 3)).toEqual([
            `ground 1 true ${ground.index}`,
            `crate -1 true ${ground.index}`,
            `listener ${ground.index}-${crate.index} 1`,
        ]);
    });

    it("stay silent on the first step after reset(), like the collision events", () => {
        const { world, physics } = setup();
        floor(world);
        world.spawn({ y: 25.2, shape: { type: "rect", width: 30, height: 30 }, body: { impulseThreshold: 1 } });
        run(world, 30);
        let events = 0;

        physics.on("contactImpulse", () => {
            events++;
        });

        physics.reset();
        expect(physics.contactsOf(world.entity(1))).toEqual([]);
        world.step(DT);
        expect(events).toBe(0);
        world.step(DT);
        expect(events).toBe(1);
    });

    it("see a threshold changed through the facade at the next step", () => {
        const { world, physics } = setup();
        floor(world);
        const crate = world.spawn({ y: 25.2, shape: { type: "rect", width: 30, height: 30 }, body: "dynamic" });
        let events = 0;

        physics.on("contactImpulse", () => {
            events++;
        });

        run(world, 10);
        expect(crate.impulseThreshold).toBe(Number.POSITIVE_INFINITY);
        expect(events).toBe(0);
        crate.impulseThreshold = 1;
        run(world, 10);
        expect(events).toBe(10);
    });
});

describe("impulses and saving", () => {
    it("save impulseThreshold, Infinity included; the impulses themselves are not state", () => {
        const { world } = setup();
        floor(world);
        const vase = world.spawn({
            y: 25.2,
            shape: { type: "rect", width: 30, height: 30 },
            body: { impulseThreshold: 400 },
        });
        run(world, 10);
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = setup();
        const { entities } = loadWorld(next.world, data);
        next.physics.reset();
        const loaded = entities.find((e: Entity) => e.y > 20) as Entity;
        const ground = entities.find((e: Entity) => e.y < 1) as Entity;
        expect(vase.impulseThreshold).toBe(400);
        expect(loaded.impulseThreshold).toBe(400);
        expect(ground.impulseThreshold).toBe(Number.POSITIVE_INFINITY);
        // nothing touched yet in the new world: no contact, no impulse until a step
        expect(next.physics.contactsOf(loaded)).toEqual([]);
        next.world.step(DT);
        expect(sum(next.physics.contactsOf(loaded), "normalImpulse")).toBeGreaterThan(0);
    });
});

describe("colliders by type", () => {
    it("takes the shape's geometry for a collider without a type", () => {
        const world = createWorld();
        const crate = world.spawn({
            shape: { type: "rect", width: 30, height: 20 },
            body: "dynamic",
            collider: { sensor: true },
        });
        expect([
            crate.world.fields(Collider).width[crate.index],
            crate.world.fields(Collider).sensor[crate.index],
        ]).toEqual([30, 1]);
    });

    it("throws a clear error for a type it does not know, or no type and no shape", () => {
        const world = createWorld();
        const wedge = { type: "wedge", points: [] } as unknown as { type: "circle"; radius: number };
        expect(() => world.spawn({ body: "dynamic", collider: wedge })).toThrow(
            /unknown collider type "wedge" \(supported: "circle", "box", "polygon", "capsule", "segment", "chain"\)/,
        );
        expect(() => world.spawn({ body: "dynamic", collider: { sensor: true } })).toThrow(/no collider type/);
    });

    it("gives a polygon shape its convex hull as collider (7c)", () => {
        const world = createWorld();
        const points = [
            { x: -10, y: 0 },
            { x: 0, y: 20 },
            { x: 10, y: 0 },
        ];
        const rock = world.spawn({ shape: { type: "polygon", points }, body: "dynamic" });
        const c = world.fields(Collider);
        expect([c.kind[rock.index], c.radius[rock.index]]).toEqual([ColliderKind.Polygon, 20]);
        expect(Array.from(c.points[rock.index] ?? [])).toEqual([-10, 0, 10, 0, 0, 20]);
    });
});
