/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The conformance suite of the {@link PhysicsEngine} contract, run on every engine: properties, not values (two engines
 * never give the same numbers), and what `features` does not announce is skipped.
 */
import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import { Body, Collider, type Contact, Joint, Transform, Velocity } from "../../src/world/builtins";
import {
    colliderOutline,
    containsPoint,
    createOutline,
    raycastShape,
    type ShapeRayHit,
} from "../../src/world/collider-geometry";
import type { Entity } from "../../src/world/entity";
import type { ContactImpulse, PhysicsEngine, PhysicsEngineOptions } from "../../src/world/physics-engine";
import { createWorld, type World } from "../../src/world/world";

export type EngineFactory = (world: World, options?: PhysicsEngineOptions) => PhysicsEngine;

const DT = 1 / 60;

function steps(world: World, count: number): void {
    for (let i = 0; i < count; i++) {
        world.step(DT);
    }
}

function box(world: World, x: number, y: number, width: number, height: number, sensor = false): Entity {
    return world.spawn({ x, y, body: "static", collider: { type: "box", width, height, sensor } });
}

function ball(world: World, x: number, y: number, radius: number, sensor = false): Entity {
    return world.spawn({ x, y, body: "dynamic", collider: { type: "circle", radius, sensor } });
}

/** The collider of a 10 × 10 box. */
function box10x10(): { type: "box"; width: number; height: number } {
    return { type: "box", width: 10, height: 10 };
}

/** Copies the moving state of every entity (sleep included): what a game saves next to the engine snapshot. */
function saveMotion(world: World): Float64Array[] {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const b = world.fields(Body);
    const columns = [t.x, t.y, t.rotation, v.x, v.y, v.angular, b.sleeping];
    return columns.map((column: ArrayLike<number>) => Float64Array.from(column));
}

function loadMotion(world: World, saved: Float64Array[]): void {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);
    const b = world.fields(Body);
    const columns = [t.x, t.y, t.rotation, v.x, v.y, v.angular, b.sleeping];

    columns.forEach((column: { set(values: ArrayLike<number>): void }, i: number) => {
        column.set(saved[i] as Float64Array);
    });
}

export function conformance(name: string, create: EngineFactory): void {
    describe(`${name}: the PhysicsEngine contract`, () => {
        it("registers as world.physics, one engine per world, and leaves on destroy()", () => {
            const world = createWorld();
            const engine = create(world);
            expect(world.physics).toBe(engine);
            expect(() => create(world)).toThrow(/already has a physics engine/);
            engine.destroy();
            expect(world.physics).toBeNull();
            const next = create(world);
            expect(world.physics).toBe(next);
        });

        it("applies gravity to dynamic bodies only; kinematic ones keep their velocity", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -100 } });
            const falling = ball(world, 0, 0, 1);
            const ground = box(world, 100, 0, 10, 10);
            const lift = world.spawn({
                x: -100,
                velocity: { x: 0, y: 20 },
                body: "kinematic",
                collider: { type: "box", width: 4, height: 4 },
            });
            steps(world, 30);
            expect(falling.vy).toBeLessThan(-40);
            expect(falling.y).toBeLessThan(-5);
            expect([ground.x, ground.y]).toEqual([100, 0]);
            expect(lift.vy).toBeCloseTo(20);
            expect(lift.y).toBeCloseTo(10);
        });

        it("fires collisionStart once, then collisionEnd, with the normal from a to b", () => {
            const world = createWorld();
            const engine = create(world);
            const target = box(world, 0, 0, 10, 10, true);
            const mover = ball(world, -20, 0, 2, false);
            // one unit per step: the positions of the callback stay close to those of the detection
            mover.vx = 60;
            const events: string[] = [];
            const along: number[] = [];

            const check = (a: Entity, b: Entity, contact: Contact): void => {
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                along.push(contact.normal.x * dx + contact.normal.y * dy);
            };

            engine.on("collisionStart", (a: Entity, b: Entity, contact: Contact) => {
                events.push("start");
                check(a, b, contact);
            });

            engine.on("collisionEnd", () => {
                events.push("end");
            });

            steps(world, 60);
            expect(target.alive).toBe(true);
            expect(events).toEqual(["start", "end"]);
            expect(along.every((dot: number) => dot > 0)).toBe(true);
        });

        it("reports contacts the same way through contactsOf and forEachContact", () => {
            const world = createWorld();
            const engine = create(world);
            const floor = box(world, 0, 0, 40, 10);
            const resting = ball(world, 0, 6, 2);
            steps(world, 1);
            const ofBall = engine.contactsOf(resting);
            const ofFloor = engine.contactsOf(floor);
            let visited = 0;

            engine.forEachContact(() => {
                visited++;
            });

            expect(ofBall).toHaveLength(1);
            expect(visited).toBe(engine.stats.contacts);
            expect(ofBall[0]?.other.index).toBe(floor.index);
            expect(ofBall[0]?.normalY).toBeCloseTo(-(ofFloor[0]?.normalY ?? 0));
            expect(ofBall[0]?.normalY).toBeLessThan(0);
        });

        it.runIf(create(createWorld()).features.sensorContacts === "exact")(
            "gives a sensor the contact a solid collider would get",
            () => {
                const contactOf = (sensor: boolean): number[] => {
                    const world = createWorld();
                    const engine = create(world);
                    const floor = box(world, 0, 0, 40, 10, sensor);
                    ball(world, 3, 6, 2);
                    steps(world, 1);
                    const contact = engine.contactsOf(floor)[0];
                    return contact ? [contact.normalX, contact.normalY, contact.depth, contact.pointX] : [];
                };

                const solid = contactOf(false);
                const sensor = contactOf(true);
                expect(sensor).toHaveLength(4);

                sensor.forEach((value: number, i: number) => {
                    expect(value).toBeCloseTo(solid[i] as number, 6);
                });
            },
        );

        it("answers the queries like the collider geometry, collider by collider", () => {
            const world = createWorld();
            const engine = create(world);
            const random = new Random(11);
            const colliders: Entity[] = [];

            for (let i = 0; i < 12; i++) {
                const x = random.float(-200, 200);
                const y = random.float(-200, 200);
                const size = random.float(5, 40);
                const isBall = i % 2 === 0;
                colliders.push(isBall ? ball(world, x, y, size / 2) : box(world, x, y, size, size * 0.6));
            }

            const outline = createOutline();
            const hit: ShapeRayHit = { fraction: 0, x: 0, y: 0, normalX: 0, normalY: 0 };

            for (let i = 0; i < 100; i++) {
                const from = { x: random.float(-250, 250), y: random.float(-250, 250) };
                const to = { x: random.float(-250, 250), y: random.float(-250, 250) };
                let best = Infinity;

                for (const e of colliders) {
                    if (raycastShape(colliderOutline(world, e.index, outline), from, to, hit)) {
                        best = Math.min(best, hit.fraction);
                    }
                }

                const found = engine.raycast(from, to);
                expect(found?.fraction ?? Infinity).toBeCloseTo(best, 9);
                const all = engine.raycastAll(from, to);
                const fractions = all.map((h: { fraction: number }) => h.fraction);
                expect(fractions).toEqual([...fractions].sort((a: number, b: number) => a - b));

                const inside = colliders.filter((e: Entity) => containsPoint(world, e.index, from.x, from.y));
                const at = engine.entitiesAt(from.x, from.y).map((e: Entity) => e.index);
                expect(at.sort()).toEqual(inside.map((e: Entity) => e.index).sort());
            }
        });

        it("starts silent after reset(): touching pairs are taken as already touching", () => {
            const world = createWorld();
            const engine = create(world);
            box(world, 0, 0, 40, 10);
            const resting = ball(world, 0, 6, 2);
            let starts = 0;
            let ends = 0;

            engine.on("collisionStart", () => {
                starts++;
            });

            engine.on("collisionEnd", () => {
                ends++;
            });

            steps(world, 1);
            expect(starts).toBe(1);
            engine.reset();
            steps(world, 1);
            expect(starts).toBe(1);
            expect(ends).toBe(0);
            expect(engine.contactsOf(resting)).toHaveLength(1);
            resting.y = 100;
            steps(world, 1);
            expect(ends).toBe(1);
        });

        it("saves its settings as data, and ignores the keys of another engine", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -10 }, bounds: { x: 0, y: 0, width: 100, height: 50 } });
            const saved = engine.toJSON();
            expect(saved.engine).toBe(engine.kind);
            expect(saved.gravity).toEqual({ x: 0, y: -10 });
            expect(saved.bounds).toEqual({ x: 0, y: 0, width: 100, height: 50 });
            expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);

            engine.configure({ engine: "another", gravity: { x: 1, y: 2 }, bounds: null, substeps: 99, slop: 7 });
            const after = engine.toJSON();
            expect(after.gravity).toEqual({ x: 1, y: 2 });
            expect(after.bounds).toBeNull();
            expect(after.substeps).toBe(saved.substeps);
            expect(after.slop).toBe(saved.slop);

            const other = create(createWorld());
            other.configure(saved);
            expect(other.toJSON()).toEqual(saved);
        });

        it.runIf(create(createWorld()).features.snapshots)("replays identically after snapshot() / restore()", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -500 } });
            box(world, 0, 0, 200, 10);

            for (let i = 0; i < 6; i++) {
                ball(world, (i % 3) * 9 - 9, 20 + i * 9, 4);
            }

            // a box: two-point manifolds, and a body that turns where the engine has rotation
            world.spawn({ x: 30, y: 12, body: "dynamic", collider: { type: "box", width: 8, height: 8 } });

            steps(world, 40);
            const motion = saveMotion(world);
            const snapshot = engine.snapshot?.() ?? null;
            expect(snapshot?.engine).toBe(engine.kind);
            const cloned = structuredClone(snapshot);
            steps(world, 30);
            const first = saveMotion(world);

            loadMotion(world, motion);
            engine.restore?.(cloned ?? snapshot ?? { engine: "", data: null });
            steps(world, 30);
            expect(saveMotion(world)).toEqual(first);
            expect(() => engine.restore?.({ engine: "another", data: null })).toThrow();
        });

        it("throws at the step for a collision category beyond features.layerBits", () => {
            const world = createWorld();
            const engine = create(world);
            const bits = engine.features.layerBits;
            const e = ball(world, 0, 0, 1);
            const layer = world.fields(Collider).layer;
            layer[e.index] = 2 ** (bits - 1);
            expect(() => steps(world, 1)).not.toThrow();

            if (bits < 32) {
                layer[e.index] = 2 ** bits;
                expect(() => steps(world, 1)).toThrow(/categories/);
            }
        });

        const impulses = create(createWorld()).features.impulses;

        it.runIf(impulses)("passes about m·g·dt through a resting contact, and fires above the lower threshold", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -100 } });
            const floor = world.spawn({ body: { type: "static", restitution: 0 }, collider: box10x10() });
            const resting = world.spawn({
                y: 7,
                // awake: a sleeping pair passes nothing
                body: { restitution: 0, impulseThreshold: Number.POSITIVE_INFINITY, canSleep: false },
                collider: { type: "circle", radius: 2 },
            });
            const hits: number[] = [];

            engine.on("contactImpulse", (_a: Entity, _b: Entity, hit: ContactImpulse) => {
                hits.push(hit.normalImpulse);
            });

            steps(world, 60);
            const contact = engine.contactsOf(resting)[0];
            const expected = resting.mass * 100 * DT;
            expect(contact?.normalImpulse).toBeGreaterThan(expected * 0.95);
            expect(contact?.normalImpulse).toBeLessThan(expected * 1.05);
            expect(contact?.maxNormalImpulse).toBeGreaterThan(0);
            expect(hits).toEqual([]);
            // the floor's threshold is the lower one: one event per step
            floor.impulseThreshold = expected / 2;
            steps(world, 3);
            expect(hits).toHaveLength(3);
        });

        it.runIf(!impulses)("leaves the impulses at 0 and fires no impulse event without features.impulses", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -100 } });
            world.spawn({ body: { type: "static", impulseThreshold: 0 }, collider: box10x10() });
            const resting = world.spawn({
                y: 6,
                body: { impulseThreshold: 0 },
                collider: { type: "circle", radius: 2 },
            });
            let events = 0;

            engine.on("contactImpulse", () => {
                events++;
            });

            steps(world, 30);
            const contact = engine.contactsOf(resting)[0];
            expect([contact?.normalImpulse, contact?.tangentImpulse, contact?.maxNormalImpulse]).toEqual([0, 0, 0]);
            expect(events).toBe(0);
        });

        it("stops moving the bodies once destroyed", () => {
            const world = createWorld();
            const engine = create(world, {
                gravity: { x: 0, y: -100 },
                bounds: { x: -50, y: -50, width: 100, height: 100 },
            });
            const falling = ball(world, 0, 0, 1);
            steps(world, 2);
            const before = world.query([Body]).count;
            engine.destroy();
            const vy = falling.vy;
            steps(world, 2);
            expect(falling.vy).toBe(vy);
            // the four walls of bounds are gone
            expect(world.query([Body]).count).toBe(before - 4);
        });

        const features = create(createWorld()).features;

        it.runIf(features.sleeping)(
            "puts a body at rest to sleep, wakes it by a write or wake(), never with canSleep 0",
            () => {
                const world = createWorld();
                const engine = create(world, { gravity: { x: 0, y: -500 } });
                box(world, 0, 0, 200, 10);
                const resting = ball(world, -40, 9, 4);
                const restless = world.spawn({
                    x: 40,
                    y: 9,
                    body: { type: "dynamic", canSleep: false },
                    collider: { type: "circle", radius: 4 },
                });
                steps(world, 240);
                expect(resting.sleeping).toBe(true);
                expect(restless.sleeping).toBe(false);
                expect(engine.stats.sleeping).toBe(1);
                expect([resting.vx, resting.vy]).toEqual([0, 0]);
                // a velocity written by the game wakes it
                resting.vy = 30;
                steps(world, 1);
                expect(resting.sleeping).toBe(false);
                steps(world, 240);
                expect(resting.sleeping).toBe(true);
                engine.wake(resting);
                expect(resting.sleeping).toBe(false);
                engine.sleep(resting);
                expect(resting.sleeping).toBe(true);
            },
        );

        it.runIf(!features.sleeping)("never puts a body to sleep without features.sleeping", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -500 } });
            box(world, 0, 0, 200, 10);
            const resting = ball(world, 0, 9, 4);
            steps(world, 240);
            engine.sleep(resting);
            expect(resting.sleeping).toBe(false);
            expect(engine.stats.sleeping).toBe(0);
        });

        it.runIf(features.oneWay)("lets a body through a OneWay segment from below, and holds it from above", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            world.spawn({
                body: "static",
                collider: { type: "segment", a: { x: -50, y: 0 }, b: { x: 50, y: 0 }, oneWay: true },
            });
            const jumper = world.spawn({
                y: -20,
                velocity: { x: 0, y: 400 },
                body: "dynamic",
                collider: { type: "circle", radius: 4 },
            });
            steps(world, 240);
            expect(jumper.y).toBeGreaterThan(2);
            expect(jumper.y).toBeLessThan(6);
            expect(Math.abs(jumper.vy)).toBeLessThan(5);
        });

        it.runIf(!features.oneWay)("refuses a OneWay collider at the step without features.oneWay", () => {
            const world = createWorld();
            create(world);
            world.spawn({ body: "static", collider: { type: "box", width: 10, height: 2, oneWay: true } });
            expect(() => steps(world, 1)).toThrow(/features.oneWay/);
        });

        it.runIf(features.hooks)(
            "asks hooks.filterPair for the flagged pairs only, and keeps out the refused ones",
            () => {
                const world = createWorld();
                const engine = create(world, { gravity: { x: 0, y: -100 } });
                const calls: number[] = [];
                engine.hooks.filterPair = (a: number, b: number): boolean => {
                    calls.push(a, b);
                    return false;
                };
                world.spawn({ body: "static", collider: { type: "box", width: 100, height: 10, hooks: 1 } });
                const through = ball(world, -20, 10, 2);
                const other = world.spawn({ x: 200, body: "static", collider: box10x10() });
                const resting = ball(world, 200, 8, 2);
                steps(world, 60);
                expect(through.y).toBeLessThan(-5);
                expect(resting.y).toBeGreaterThan(5);
                expect(calls.length).toBeGreaterThan(0);
                expect(calls.includes(other.index)).toBe(false);
            },
        );

        it.runIf(features.tangentSpeed)("carries a body resting on a moving surface (Collider.tangentSpeed)", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -100 } });
            world.spawn({ body: "static", collider: { type: "box", width: 400, height: 10, tangentSpeed: 30 } });
            const crate = world.spawn({ y: 10, body: "dynamic", collider: box10x10() });
            steps(world, 120);
            expect(crate.vx).toBeGreaterThan(25);
            expect(crate.vx).toBeLessThan(31);
        });

        const chains = features.shapes.includes("chain");

        it.runIf(chains)("holds a ball on a chain and lets it through from behind", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            const points = [
                { x: -100, y: 0 },
                { x: 0, y: 0 },
                { x: 100, y: 0 },
            ];
            world.spawn({ body: "static", collider: { type: "chain", points } });
            const above = ball(world, -50, 10, 4);
            const below = world.spawn({
                x: 50,
                y: -20,
                velocity: { x: 0, y: 300 },
                body: "dynamic",
                collider: { type: "circle", radius: 4 },
            });
            steps(world, 120);
            expect(above.y).toBeGreaterThan(2);
            expect(above.y).toBeLessThan(6);
            expect(below.y).toBeGreaterThan(2);
        });

        it.runIf(!chains)("refuses a chain collider at the step without the shape in features.shapes", () => {
            const world = createWorld();
            create(world);
            const points = [
                { x: -10, y: 0 },
                { x: 10, y: 0 },
            ];
            world.spawn({ body: "static", collider: { type: "chain", points } });
            expect(() => steps(world, 1)).toThrow(/features.shapes/);
        });

        const joints = features.joints;

        it.runIf(joints.includes("distance"))("holds a rod at its length, and a rope no longer than its max", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            const rod = ball(world, 30, 0, 2);
            const lamp = ball(world, -10, 0, 2);
            world.spawn({ joint: { type: "distance", b: rod, anchorA: { x: 0, y: 0 } } });
            world.spawn({ joint: { type: "distance", b: lamp, anchorA: { x: 0, y: 0 }, max: 30 } });
            let longest = 0;

            for (let i = 0; i < 120; i++) {
                world.step(DT);
                expect(Math.hypot(rod.x, rod.y)).toBeCloseTo(30, 0);
                longest = Math.max(longest, Math.hypot(lamp.x, lamp.y));
            }

            // the rod swung down; the rope went taut
            expect(rod.y).toBeLessThan(-20);
            expect(longest).toBeGreaterThan(29);
            expect(longest).toBeLessThan(30.5);
        });

        it.runIf(joints.includes("revolute"))("keeps the pin of a revolute joint together, within its limits", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            const door = world.spawn({ x: 20, body: "dynamic", collider: { type: "box", width: 40, height: 4 } });
            world.spawn({ joint: { type: "revolute", b: door, anchor: { x: 0, y: 0 }, limits: [-0.6, 0.6] } });
            steps(world, 120);
            const pinX = door.x - 20 * Math.cos(door.rotation);
            const pinY = door.y - 20 * Math.sin(door.rotation);
            expect(Math.hypot(pinX, pinY)).toBeLessThan(0.5);
            expect(door.rotation).toBeGreaterThan(-0.65);
            expect(door.rotation).toBeLessThan(-0.5);
        });

        it.runIf(joints.includes("prismatic"))("slides a prismatic joint along its axis only, without turning", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            const bead = world.spawn({ body: "dynamic", collider: box10x10() });
            world.spawn({ joint: { type: "prismatic", b: bead, anchor: { x: 0, y: 0 }, axis: { x: 1, y: -1 } } });
            steps(world, 30);
            // down the slope, on it
            expect(bead.x).toBeGreaterThan(10);
            expect(bead.x + bead.y).toBeCloseTo(0, 0);
            expect(Math.abs(bead.rotation)).toBeLessThan(0.01);
        });

        it.runIf(joints.includes("weld"))("holds two welded bodies as one", () => {
            const world = createWorld();
            create(world, { gravity: { x: 0, y: -400 } });
            box(world, 0, -5, 200, 10);
            const a = world.spawn({ y: 5, body: "dynamic", collider: box10x10() });
            const b = world.spawn({ x: 10, y: 5, body: "dynamic", collider: box10x10() });
            world.spawn({ joint: { type: "weld", a, b, anchor: { x: 5, y: 5 } } });
            a.applyImpulse(0, a.mass * 200, { x: -5, y: 5 });
            steps(world, 90);
            // tossed, turned and landed: still side by side, at the same angle
            expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(10, 0);
            expect(Math.abs(b.rotation - a.rotation)).toBeLessThan(0.02);
        });

        it.runIf(features.breakableJoints)("breaks a joint past its breakForce: jointBreak, then destroyed", () => {
            const world = createWorld();
            const engine = create(world, { gravity: { x: 0, y: -400 } });
            const weight = ball(world, 0, -20, 4);
            const joint = world.spawn({
                joint: { type: "distance", b: weight, anchorA: { x: 0, y: 0 }, breakForce: weight.mass * 200 },
            });
            const broken: number[] = [];

            engine.on("jointBreak", (e: Entity): void => {
                broken.push(e.index);
            });

            steps(world, 5);
            expect(broken).toEqual([joint.index]);
            expect(joint.alive).toBe(false);
            expect(world.query([Joint]).count).toBe(0);
        });

        it.runIf(!joints.includes("distance"))("refuses a joint at the step without it in features.joints", () => {
            const world = createWorld();
            create(world);
            const weight = ball(world, 0, -20, 4);
            world.spawn({ joint: { type: "distance", b: weight, anchorA: { x: 0, y: 0 } } });
            expect(() => steps(world, 1)).toThrow(/features.joints/);
        });

        it.runIf(joints.includes("distance") && !features.breakableJoints)(
            "refuses a breakForce at the step without features.breakableJoints",
            () => {
                const world = createWorld();
                create(world);
                const weight = ball(world, 0, -20, 4);
                world.spawn({ joint: { type: "distance", b: weight, anchorA: { x: 0, y: 0 }, breakForce: 10 } });
                expect(() => steps(world, 1)).toThrow(/breakableJoints/);
            },
        );
    });
}
