/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { createCharacter } from "../../src/character/index";
import { createPhysics, type Physics, type PhysicsOptions } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    adoptColumns,
    applyRefs,
    ColumnPool,
    columnCount,
    layoutColumns,
    packColumns,
    RefTracker,
    translateJournal,
} from "../../src/worker/snapshot";
import type { ComponentType } from "../../src/world/component";
import { createWorld, type Entity, Joint, JointKind, Transform, type World } from "../../src/world/index";
import { RefDecoder, RefEncoder } from "../../src/world/ref-codec";
import type { Store } from "../../src/world/store";

const DT = 1 / 60;

/** A world and the physics that steps it. */
interface PhysicsSetup {
    world: World;
    physics: Physics;
}

function setup(options: PhysicsOptions = {}): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: -1000 }, ...options });
    return { world, physics };
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

function ball(world: World, x: number, y: number, radius = 4): Entity {
    return world.spawn({ x, y, shape: { type: "circle", radius }, body: "dynamic" });
}

function box(world: World, x: number, y: number, width: number, height: number): Entity {
    return world.spawn({ x, y, shape: { type: "rect", width, height }, body: "dynamic" });
}

function floor(world: World): Entity {
    return world.spawn({ y: -10, shape: { type: "rect", width: 4000, height: 20 }, body: "static" });
}

/** The times at which `value` goes from negative to positive, over `steps` steps. */
function upwardCrossings(world: World, steps: number, value: () => number): number[] {
    const times: number[] = [];
    let before = value();

    for (let i = 1; i <= steps; i++) {
        world.step(DT);
        const now = value();

        if (before < 0 && now >= 0) {
            // between the two steps, where the line crosses 0
            const fraction = -before / (now - before);
            times.push((i - 1 + fraction) * DT);
        }

        before = now;
    }

    return times;
}

/** The mean time between successive crossings. */
function period(times: readonly number[]): number {
    const span = (times[times.length - 1] as number) - (times[0] as number);
    return span / (times.length - 1);
}

describe("distance joints", () => {
    it("swings a pendulum with the period of 2π √(L / g)", () => {
        const { world } = setup();
        const length = 100;
        const angle = 0.1;
        const bob = ball(world, length * Math.sin(angle), -length * Math.cos(angle), 2);
        world.spawn({ joint: { type: "distance", a: null, b: bob, anchorA: { x: 0, y: 0 } } });
        const times = upwardCrossings(world, 600, (): number => bob.x);
        const expected = 2 * Math.PI * Math.sqrt(length / 1000);
        expect(times.length).toBeGreaterThanOrEqual(4);
        expect(Math.abs(period(times) - expected) / expected).toBeLessThan(0.02);
        // the length holds
        expect(Math.hypot(bob.x, bob.y)).toBeCloseTo(length, 0);
    });

    it("springs at its frequency, whatever the mass", () => {
        for (const density of [1, 20]) {
            const { world } = setup({ gravity: { x: 0, y: 0 } });
            const weight = world.spawn({
                x: 130,
                shape: { type: "circle", radius: 5 },
                body: { type: "dynamic", density },
            });
            world.spawn({
                joint: {
                    type: "distance",
                    a: null,
                    b: weight,
                    anchorA: { x: 0, y: 0 },
                    length: 100,
                    spring: { hertz: 2, damping: 0 },
                },
            });
            const times = upwardCrossings(world, 300, (): number => weight.x - 100);
            expect(times.length).toBeGreaterThanOrEqual(4);
            expect(Math.abs(period(times) - 0.5) / 0.5).toBeLessThan(0.03);
        }
    });

    it("is a rope: free while slack, never longer than its max", () => {
        const { world } = setup();
        const lamp = ball(world, 0, -40);
        world.spawn({ joint: { type: "distance", a: null, b: lamp, anchorA: { x: 0, y: 0 }, max: 100 } });
        run(world, 10);
        // a free fall while slack: 40 + g t² / 2
        const fallen = -lamp.y - 40;
        const free = (1000 * (10 * DT) ** 2) / 2;
        expect(Math.abs(fallen - free) / free).toBeLessThan(0.1);
        let longest = 0;

        for (let i = 0; i < 240; i++) {
            world.step(DT);
            longest = Math.max(longest, Math.hypot(lamp.x, lamp.y));
        }

        expect(longest).toBeLessThan(100.5);
        expect(Math.hypot(lamp.x, lamp.y)).toBeCloseTo(100, 0);
    });

    it("keeps a loaded chain of rigid links at its length", () => {
        const { world } = setup();
        const links: Entity[] = [];
        let previous: Entity | null = null;

        // hanging down from the origin, a link every 10
        for (let i = 1; i <= 10; i++) {
            const link = ball(world, 0, -i * 10, 2);
            const anchorA = previous ? { x: 0, y: previous.y } : { x: 0, y: 0 };
            world.spawn({ joint: { type: "distance", a: previous, b: link, anchorA } });
            links.push(link);
            previous = link;
        }

        // a weight as heavy as six links at the end
        const weight = world.spawn({ x: 0, y: -110, shape: { type: "circle", radius: 5 }, body: "dynamic" });
        world.spawn({ joint: { type: "distance", a: previous, b: weight } });
        run(world, 300);
        let total = Math.hypot((links[0] as Entity).x, (links[0] as Entity).y);

        for (let i = 1; i < links.length; i++) {
            const a = links[i - 1] as Entity;
            const b = links[i] as Entity;
            total += Math.hypot(b.x - a.x, b.y - a.y);
        }

        // the joints are stiff springs (jointHertz): a light link under a heavy load gives a little
        expect(total).toBeLessThan(100 * 1.02);
        expect(total).toBeGreaterThan(100);
        // hanging straight down, at rest
        expect(Math.abs(weight.x)).toBeLessThan(1);
        expect(weight.y).toBeLessThan(-109);
    });
});

describe("revolute joints", () => {
    it("holds the angle within its limits", () => {
        const { world } = setup();
        // a door that falls to the right of its hinge
        const door = box(world, 40, 0, 80, 6);
        world.spawn({ joint: { type: "revolute", a: null, b: door, anchor: { x: 0, y: 0 }, limits: [-0.5, 0.5] } });
        let lowest = 0;

        for (let i = 0; i < 180; i++) {
            world.step(DT);
            lowest = Math.min(lowest, door.rotation);
        }

        expect(lowest).toBeGreaterThan(-0.5 - 0.02);
        expect(door.rotation).toBeCloseTo(-0.5, 1);
        // the pin holds
        const pinX = door.x - 40 * Math.cos(door.rotation);
        const pinY = door.y - 40 * Math.sin(door.rotation);
        expect(Math.hypot(pinX, pinY)).toBeLessThan(0.2);
    });

    it("turns at the speed of its motor, up to its torque", () => {
        const { world } = setup({ gravity: { x: 0, y: 0 } });
        const wheel = world.spawn({ shape: { type: "circle", radius: 20 }, body: "dynamic" });
        const pin = world.spawn({
            joint: { type: "revolute", a: null, b: wheel, anchor: { x: 0, y: 0 }, motor: { speed: 3, maxForce: 1e9 } },
        });
        run(world, 30);
        expect(wheel.angularVelocity).toBeCloseTo(3, 3);
        expect(Math.hypot(wheel.x, wheel.y)).toBeLessThan(1e-6);
        // a weak motor: the angular velocity grows by its torque over the inertia
        pin.set(Joint, { motorSpeed: 100, maxMotorForce: 1000 });
        const before = wheel.angularVelocity;
        run(world, 30);
        const expected = before + (1000 / wheel.inertia) * 30 * DT;
        expect(wheel.angularVelocity).toBeCloseTo(expected, 1);
    });

    it("springs back to its angle at rest", () => {
        const { world } = setup({ gravity: { x: 0, y: 0 } });
        const arm = box(world, 40, 0, 80, 6);
        world.spawn({
            joint: { type: "revolute", a: null, b: arm, anchor: { x: 0, y: 0 }, spring: { hertz: 2, damping: 1 } },
        });
        arm.angularVelocity = 4;
        run(world, 180);
        expect(Math.abs(arm.rotation)).toBeLessThan(0.01);
    });
});

describe("prismatic joints", () => {
    it("slides along its axis only, its motor stopped by its limits", () => {
        const { world } = setup();
        const lift = box(world, 50, 0, 40, 10);
        world.spawn({
            joint: {
                type: "prismatic",
                a: null,
                b: lift,
                anchor: { x: 50, y: 0 },
                axis: { x: 0, y: 1 },
                limits: [0, 100],
                // five times its weight
                motor: { speed: 60, maxForce: 2000 },
            },
        });
        run(world, 30);
        // on the way up, at the speed of the motor, against gravity
        expect(lift.vy).toBeCloseTo(60, 0);
        run(world, 150);
        expect(lift.y).toBeCloseTo(100, 0);
        expect(lift.x).toBeCloseTo(50, 3);
        expect(Math.abs(lift.rotation)).toBeLessThan(1e-4);
    });

    it("leaves its body to gravity along the axis without a motor, down to its lower limit", () => {
        const { world } = setup();
        // a bead on a slanted rod
        const bead = box(world, 0, 0, 10, 10);
        world.spawn({
            joint: {
                type: "prismatic",
                a: null,
                b: bead,
                anchor: { x: 0, y: 0 },
                axis: { x: 1, y: 1 },
                limits: [-100, 100],
            },
        });
        run(world, 120);
        // on the rod, at its lower end
        expect(bead.x).toBeCloseTo(bead.y, 1);
        expect(Math.hypot(bead.x, bead.y)).toBeCloseTo(100, 0);
    });
});

describe("weld joints", () => {
    it("holds a beam out from a wall without drifting", () => {
        const { world } = setup();
        const wall = world.spawn({ x: -5, shape: { type: "rect", width: 10, height: 100 }, body: "static" });
        const beams: Entity[] = [];
        let previous: Entity = wall;

        for (let i = 0; i < 4; i++) {
            const beam = box(world, 20 + i * 40, 0, 40, 8);
            world.spawn({ joint: { type: "weld", a: previous, b: beam, anchor: { x: i * 40, y: 0 } } });
            beams.push(beam);
            previous = beam;
        }

        const tip = beams[3] as Entity;
        run(world, 300);
        const sag = tip.y;
        run(world, 600);
        // no drift: where it was after five seconds; the joints bend a little under the load (they are soft)
        expect(Math.abs(tip.y - sag)).toBeLessThan(0.1);
        expect(sag).toBeGreaterThan(-8);
        expect(Math.abs(tip.rotation)).toBeLessThan(0.06);
    });

    it("bends as a spring when soft", () => {
        const { world } = setup();
        const beam = box(world, 40, 0, 80, 8);
        world.spawn({
            joint: { type: "weld", a: null, b: beam, anchor: { x: 0, y: 0 }, spring: { hertz: 1, damping: 1 } },
        });
        run(world, 300);
        // it hangs down, but less than a free hinge
        expect(beam.rotation).toBeLessThan(-0.05);
        expect(beam.rotation).toBeGreaterThan(-Math.PI / 2);
    });
});

describe("mouse and wheel joints", () => {
    it("pulls a body to its target, and follows the target", () => {
        const { world } = setup();
        const crate = box(world, 0, 0, 20, 20);
        const mouse = world.spawn({
            joint: { type: "mouse", b: crate, target: { x: 0, y: 0 }, spring: { hertz: 5, damping: 0.7 } },
        });
        run(world, 60);
        // held up against gravity, a little below the target
        expect(Math.abs(crate.x)).toBeLessThan(1);
        expect(crate.y).toBeGreaterThan(-40);
        mouse.set(Joint, { targetX: 100, targetY: 50 });
        run(world, 120);
        expect(Math.hypot(crate.x - 100, crate.y - 50)).toBeLessThan(40);
        // its most force: it cannot hold the crate up
        mouse.set(Joint, { maxMotorForce: 1 });
        run(world, 30);
        expect(crate.vy).toBeLessThan(-200);
    });

    it("drives a car on its wheels, its springs loaded", () => {
        const { world } = setup();
        floor(world);
        const chassis = box(world, 0, 40, 100, 20);
        const wheels = [-35, 35].map((x: number): Entity => {
            const wheel = world.spawn({
                x,
                y: 15,
                shape: { type: "circle", radius: 15 },
                body: { type: "dynamic", friction: 1 },
            });
            world.spawn({
                joint: {
                    type: "wheel",
                    a: chassis,
                    b: wheel,
                    anchor: { x, y: 15 },
                    axis: { x: 0, y: 1 },
                    spring: { hertz: 4, damping: 0.7 },
                    limits: [-20, 20],
                    motor: { speed: -10, maxForce: 1e5 },
                },
            });
            return wheel;
        });
        run(world, 120);
        // it drove to the right (a negative turn rolls to the right), the wheels under the chassis
        expect(chassis.x).toBeGreaterThan(100);
        expect(Math.abs((wheels[0] as Entity).x - chassis.x + 35)).toBeLessThan(3);
        expect(Math.abs((wheels[1] as Entity).x - chassis.x - 35)).toBeLessThan(3);
        // the springs carry the chassis: it sits lower than at rest
        expect(chassis.y).toBeLessThan(40);
        expect(chassis.y).toBeGreaterThan(20);
    });
});

describe("joints in the world", () => {
    it("breaks past its breakForce: onBreak, jointBreak, then destroyed", () => {
        const { world, physics } = setup();
        const order: string[] = [];
        const weight = world.spawn({
            y: -50,
            shape: { type: "circle", radius: 5 },
            body: { type: "dynamic", density: 10 },
        });
        const mass = weight.mass;
        const joint = world.spawn({
            joint: {
                type: "distance",
                a: null,
                b: weight,
                anchorA: { x: 0, y: 0 },
                // more than it weighs: it holds
                breakForce: mass * 1000 * 1.5,
                onBreak: (): void => {
                    order.push("onBreak");
                },
            },
        });
        const listener = vi.fn((broken: Entity): void => {
            order.push("listener");
            expect(broken.index).toBe(joint.index);
            expect(world.isAlive(broken.index)).toBe(true);
        });
        physics.on("jointBreak", listener);
        run(world, 30);
        expect(listener).not.toHaveBeenCalled();
        expect(Math.abs(joint.get(Joint).force / (mass * 1000) - 1)).toBeLessThan(0.02);
        // a push down breaks it
        weight.applyImpulse(0, -mass * 400);
        run(world, 2);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(order).toEqual(["onBreak", "listener"]);
        expect(joint.alive).toBe(false);
        run(world, 10);
        expect(weight.vy).toBeLessThan(-100);
    });

    it("moves a body without a collider (a point), that sleeps with the rest", () => {
        const { world } = setup();
        const point = world.spawn({ x: 50, y: 0, body: { type: "dynamic", mass: 1 } });
        world.spawn({ joint: { type: "distance", b: point, anchorA: { x: 0, y: 0 } } });
        run(world, 30);
        // it swung down on its rod, not fell
        expect(Math.hypot(point.x, point.y)).toBeCloseTo(50, 0);
        expect(point.y).toBeLessThan(-20);
        point.teleport(0, -50);
        point.vx = 0;
        point.vy = 0;
        run(world, 120);
        expect(point.sleeping).toBe(true);
    });

    it("dies with either of its bodies", () => {
        const { world } = setup();
        const a = ball(world, 0, 0);
        const b = ball(world, 20, 0);
        const joint = world.spawn({ joint: { type: "distance", a, b } });
        run(world, 2);
        b.destroy();
        expect(joint.alive).toBe(false);
        run(world, 2);
        const other = world.spawn({ joint: { type: "revolute", a: null, b: a } });
        a.destroy();
        expect(other.alive).toBe(false);
    });

    it("keeps its bodies apart from each other, unless collide", () => {
        for (const collide of [false, true]) {
            const { world, physics } = setup({ gravity: { x: 0, y: 0 } });
            // two boxes that overlap, pinned at their common corner
            const a = box(world, 0, 0, 20, 20);
            const b = box(world, 10, 0, 20, 20);
            world.spawn({ joint: { type: "revolute", a, b, anchor: { x: 5, y: 0 }, collide } });
            run(world, 2);
            expect(physics.contactsOf(a).length > 0).toBe(collide);
        }
    });

    it("joins its bodies in one island: they sleep and wake together", () => {
        const { world, physics } = setup();
        floor(world);
        const a = box(world, 0, 10, 20, 20);
        const b = box(world, 60, 10, 20, 20);
        const joint = world.spawn({ joint: { type: "distance", a, b } });
        let steps = 0;

        while (!(a.sleeping && b.sleeping) && steps < 600) {
            world.step(DT);
            steps++;
            // never one without the other
            expect(a.sleeping).toBe(b.sleeping);
        }

        expect(a.sleeping).toBe(true);
        expect(physics.stats.islands).toBe(1);
        // a push on one wakes the other
        a.applyImpulse(a.mass * 50, 0);
        run(world, 1);
        expect(b.sleeping).toBe(false);
        // asleep again; a joint gone wakes its bodies
        run(world, 300);
        expect(a.sleeping && b.sleeping).toBe(true);
        joint.destroy();
        run(world, 1);
        expect(a.sleeping || b.sleeping).toBe(false);
    });

    it("wakes its bodies when the game writes it", () => {
        const { world } = setup();
        const crate = box(world, 0, -60, 20, 20);
        const rope = world.spawn({ joint: { type: "distance", a: null, b: crate, anchorA: { x: 0, y: 0 } } });
        run(world, 400);
        expect(crate.sleeping).toBe(true);
        // a raw write in the columns, seen by the shadow copy
        const j = world.fields(Joint);
        j.length[rope.index] = 30;
        j.minLength[rope.index] = 30;
        j.maxLength[rope.index] = 30;
        run(world, 1);
        expect(crate.sleeping).toBe(false);
        run(world, 120);
        expect(Math.hypot(crate.x, crate.y)).toBeCloseTo(30, 0);
    });

    it("throws for a joint on an entity without a body, or a body to itself", () => {
        const { world } = setup();
        const plain = world.spawn({ x: 0 });
        const body = ball(world, 0, 0);
        expect(() => world.spawn({ joint: { type: "revolute", a: plain, b: body } })).toThrow(/body/);
        expect(() => world.spawn({ joint: { type: "revolute", a: body, b: body } })).toThrow(/other than a/);
        expect(() => world.spawn({ joint: { type: "distance", a: null, b: body } })).toThrow(/anchorA/);
    });

    it("stores the spec in each body's space", () => {
        const { world } = setup();
        const a = world.spawn({
            x: 100,
            y: 0,
            rotation: Math.PI / 2,
            shape: { type: "circle", radius: 4 },
            body: "dynamic",
        });
        const b = ball(world, 100, 50);
        const joint = world.spawn({
            joint: { type: "prismatic", a, b, anchor: { x: 100, y: 50 }, axis: { x: 0, y: 2 }, limits: [10, -10] },
        });
        const j = joint.get(Joint);
        expect(j.kind).toBe(JointKind.Prismatic);
        expect(j.a).toBe(a.index);
        expect(j.b).toBe(b.index);
        // a turned a quarter: the world's (0, 50) from a is (50, 0) in its space
        expect(j.anchorAX).toBeCloseTo(50, 9);
        expect(j.anchorAY).toBeCloseTo(0, 9);
        expect(j.axisX).toBeCloseTo(1, 6);
        expect(j.axisY).toBeCloseTo(0, 6);
        expect(j.referenceAngle).toBeCloseTo(-Math.PI / 2, 9);
        expect([j.lower, j.upper]).toEqual([-10, 10]);
    });

    it("replays identically after snapshot() / restore()", () => {
        const { world, physics } = setup();
        const links: Entity[] = [];
        let previous: Entity | null = null;

        for (let i = 1; i <= 5; i++) {
            const link = box(world, i * 20, 0, 18, 4);
            world.spawn({ joint: { type: "revolute", a: previous, b: link, anchor: { x: i * 20 - 10, y: 0 } } });
            links.push(link);
            previous = link;
        }

        run(world, 20);
        const pose = links.map((e: Entity): number[] => [e.x, e.y, e.rotation, e.vx, e.vy, e.angularVelocity]);
        const snapshot = structuredClone(physics.snapshot());
        run(world, 30);
        const first = links.map((e: Entity): number[] => [e.x, e.y, e.rotation]);

        links.forEach((e: Entity, i: number): void => {
            const [x, y, rotation, vx, vy, w] = pose[i] as number[];
            e.teleport(x as number, y as number, rotation as number);
            e.vx = vx as number;
            e.vy = vy as number;
            e.angularVelocity = w as number;
        });

        physics.restore(snapshot);
        run(world, 30);
        expect(links.map((e: Entity): number[] => [e.x, e.y, e.rotation])).toEqual(first);
    });

    it("is saved with its bodies renumbered", () => {
        const { world } = setup();
        world.spawn({ x: 500 });
        const a = ball(world, 0, 0);
        const b = ball(world, 30, 0);
        world.spawn({ joint: { type: "distance", a, b, spring: { hertz: 3 } } });
        const data = saveWorld(world);
        const other = createWorld();
        createPhysics(other);
        // a slot taken first: the slots move
        other.spawn({ x: 1 });
        other.spawn({ x: 2 });
        loadWorld(other, data, { mode: "add" });
        const joints = other.query([Joint]);
        expect(joints.count).toBe(1);
        const e = joints.entities[0] as number;
        const j = other.fields(Joint);
        const t = other.fields(Joint);
        expect(t.hertz[e]).toBe(3);
        expect(other.entity(j.b[e] as number).x).toBe(30);
        expect(other.entity(j.a[e] as number).x).toBe(0);
    });

    it("is copied to the page by the mirror of a worker: same slots, its bodies with it", () => {
        const mirror: readonly ComponentType[] = [Transform, Joint];
        const index = new Map(mirror.map((type: ComponentType, c: number): [number, number] => [type.id, c]));
        const tracker = new RefTracker(mirror);
        const { world } = setup();
        world.record(true);
        world.spawn({ x: 500 });
        const a = ball(world, 0, 0);
        const b = ball(world, 30, 0);

        const onBreak = (): void => {};

        const joint = world.spawn({ joint: { type: "revolute", a, b, anchor: { x: 15, y: 0 }, onBreak } });
        run(world, 5);
        const raw = world.raw();
        const stores = mirror.map((type: ComponentType): Store | undefined => raw.stores[type.id]);
        const layout = new Int32Array(columnCount(mirror));
        const buffer = new ColumnPool().take(layoutColumns(mirror, stores, world.capacity, layout));
        packColumns(mirror, stores, layout, buffer, world.capacity, raw.next);
        const warnings: string[] = [];
        const encoder = new RefEncoder({
            target: "transfer",
            world,
            onWarning: (warning: { message: string }): void => {
                warnings.push(warning.message);
            },
        });
        const refs: unknown[] = [];
        tracker.diff(stores, raw.next, encoder, refs);
        const ops = translateJournal(world.takeJournal() ?? [], index, tracker);
        const page = createWorld({ capacity: world.capacity, render: false });
        page.applyJournal(ops, mirror, world.capacity);
        const pageStores = mirror.map((type: ComponentType): Store => {
            page.fields(type);
            return page.raw().stores[type.id] as Store;
        });
        adoptColumns(mirror, pageStores, layout, buffer, world.capacity);
        applyRefs(mirror, pageStores, refs, new RefDecoder({ target: "transfer", world: page }));
        const j = page.fields(Joint);
        expect(page.has(joint.index, Joint)).toBe(true);
        expect(j.kind[joint.index]).toBe(JointKind.Revolute);
        expect(page.entity(j.a[joint.index] as number).x).toBeCloseTo(a.x, 9);
        expect(page.entity(j.b[joint.index] as number).y).toBeCloseTo(b.y, 9);
        expect(j.anchorBX[joint.index]).toBe(world.fields(Joint).anchorBX[joint.index]);
        // a callback is code: not sent without registerRef, as every "ref"
        expect(j.onBreak[joint.index]).toBeUndefined();
        expect(warnings).toHaveLength(1);
    });

    it("carries a character across a bridge of planks", () => {
        const { world } = setup();
        world.spawn({ x: -150, y: -10, shape: { type: "rect", width: 200, height: 20 }, body: "static" });
        world.spawn({ x: 250, y: -10, shape: { type: "rect", width: 200, height: 20 }, body: "static" });
        let previous: Entity | null = null;

        // 10 planks of 20 between the two banks, from x = -50 to 150
        for (let i = 0; i < 10; i++) {
            const plank = box(world, -40 + i * 20, -4, 19, 8);
            world.spawn({ joint: { type: "revolute", a: previous, b: plank, anchor: { x: -50 + i * 20, y: -2 } } });
            previous = plank;
        }

        world.spawn({ joint: { type: "revolute", a: null, b: previous as Entity, anchor: { x: 150, y: -2 } } });
        const hero = world.spawn({
            x: -100,
            y: 21,
            body: "kinematic",
            collider: { type: "capsule", radius: 8, height: 40 },
        });
        const controller = createCharacter(world, hero);
        let vy = 0;

        world.addSystem((dt: number): void => {
            vy = controller.grounded ? 0 : vy - 1000 * dt;
            controller.move(120 * dt, vy * dt);
        });

        let lowest = Infinity;

        for (let i = 0; i < 200; i++) {
            world.step(DT);
            lowest = Math.min(lowest, hero.y);
        }

        // across, never through the planks
        expect(hero.x).toBeGreaterThan(250);
        expect(lowest).toBeGreaterThan(-10);
        expect(controller.grounded).toBe(true);
    });
});
