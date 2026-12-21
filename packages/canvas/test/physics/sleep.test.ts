/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createCharacter } from "../../src/character/index";
import { createPathfinding, PathAgent } from "../../src/pathfinding/index";
import { createPhysics, type Physics, type PhysicsOptions } from "../../src/physics/index";
import { createSteering, Steering, type SteeringBehavior, seek } from "../../src/steering/index";
import { Body, createWorld, type Entity, type World } from "../../src/world/index";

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

function floor(world: World, x = 0, width = 2000): Entity {
    return world.spawn({ x, y: -10, shape: { type: "rect", width, height: 20 }, body: "static" });
}

/** A pile of `count` boxes of 20 at `x`, from the floor up. */
function pile(world: World, x: number, count: number): Entity[] {
    const boxes: Entity[] = [];

    for (let i = 0; i < count; i++) {
        boxes.push(world.spawn({ x, y: 10 + i * 20, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" }));
    }

    return boxes;
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

/** Steps until every body of `bodies` sleeps; the steps it took (fails after `most`). */
function untilAsleep(world: World, bodies: readonly Entity[], most = 600): number {
    for (let i = 0; i < most; i++) {
        world.step(DT);

        if (bodies.every((e: Entity) => e.sleeping)) {
            return i + 1;
        }
    }

    throw new Error(`still awake after ${most} steps`);
}

function positions(bodies: readonly Entity[]): number[] {
    return bodies.flatMap((e: Entity) => [e.x, e.y, e.rotation]);
}

describe("sleep", () => {
    it("puts a pile at rest to sleep as one island, still, its velocities at 0", () => {
        const { world, physics } = setup();
        floor(world);
        const boxes = pile(world, 0, 8);
        const steps = untilAsleep(world, boxes);
        // it lands, settles, then rests for sleepTime (0.5 s)
        expect(steps).toBeGreaterThan(30);
        expect(steps).toBeLessThan(240);
        expect(physics.stats.sleeping).toBe(8);
        expect(physics.stats.islands).toBe(1);
        expect(boxes.every((e: Entity) => e.vx === 0 && e.vy === 0 && e.angularVelocity === 0)).toBe(true);
        const before = positions(boxes);
        run(world, 300);
        expect(positions(boxes)).toEqual(before);
        expect(physics.stats.sleeping).toBe(8);
        // its pairs are still there: the floor holds the bottom box, each box the next one
        expect(physics.stats.contacts).toBe(8);
        expect(physics.contactsOf(boxes[0] as Entity)).toHaveLength(2);
    });

    it("keeps the islands apart: waking one pile leaves the other one asleep", () => {
        const { world, physics } = setup();
        floor(world);
        const left = pile(world, -200, 4);
        const right = pile(world, 200, 4);
        untilAsleep(world, [...left, ...right]);
        expect(physics.stats.islands).toBe(2);
        (left[3] as Entity).applyImpulse(0, 50);
        run(world, 1);
        expect(left.every((e: Entity) => !e.sleeping)).toBe(true);
        expect(right.every((e: Entity) => e.sleeping)).toBe(true);
    });

    it("wakes the whole pile when a crate falls on it, then puts it back to sleep", () => {
        const { world, physics } = setup();
        floor(world);
        const boxes = pile(world, 0, 6);
        untilAsleep(world, boxes);
        const crate = world.spawn({ x: 2, y: 400, shape: { type: "rect", width: 16, height: 16 }, body: "dynamic" });
        let woke = -1;

        for (let i = 0; i < 120 && woke < 0; i++) {
            world.step(DT);

            if (!(boxes[0] as Entity).sleeping) {
                woke = i;
                // all at once, the bottom one included
                expect(boxes.every((e: Entity) => !e.sleeping)).toBe(true);
                // the crate has not gone into the top box
                expect(crate.y).toBeGreaterThan(125);
            }
        }

        expect(woke).toBeGreaterThan(0);
        untilAsleep(world, [...boxes, crate]);
        expect(physics.stats.sleeping).toBe(7);
    });

    it("fires no collisionEnd while it sleeps, nor any contactImpulse", () => {
        const { world, physics } = setup();
        floor(world);
        const boxes = pile(world, 0, 4);

        for (const box of boxes) {
            box.impulseThreshold = 0;
        }

        untilAsleep(world, boxes);
        let ends = 0;
        let starts = 0;
        let impulses = 0;
        physics.on("collisionEnd", () => ends++);
        physics.on("collisionStart", () => starts++);
        physics.on("contactImpulse", () => impulses++);
        run(world, 200);
        expect([ends, starts, impulses]).toEqual([0, 0, 0]);
        // the resting load of the last step awake stays readable
        const below = physics.contactsOf(boxes[3] as Entity)[0];
        expect(below?.normalImpulse).toBeGreaterThan(0);
    });

    it("wakes a body whose position, velocity or forces the game writes, raw columns included", () => {
        const writes: ((e: Entity, world: World) => void)[] = [
            (e: Entity): void => {
                e.teleport(e.x + 30, e.y + 40);
            },
            (e: Entity): void => {
                e.applyImpulse(0, 20);
            },
            (e: Entity): void => {
                e.applyForce(0, 3000);
            },
            (e: Entity, world: World): void => {
                world.fields(Body).torque[e.index] = 500;
            },
            (e: Entity): void => {
                e.angularVelocity = 1;
            },
            (e: Entity): void => {
                e.wake();
            },
        ];

        for (const write of writes) {
            const { world } = setup();
            floor(world);
            const [box] = pile(world, 0, 1) as [Entity];
            untilAsleep(world, [box]);
            write(box, world);
            run(world, 1);
            expect(box.sleeping).toBe(false);
        }
    });

    it("never sleeps with canSleep 0, nor lets its island sleep", () => {
        const { world } = setup();
        floor(world);
        const boxes = pile(world, 0, 3);
        const restless = world.spawn({
            y: 70,
            shape: { type: "rect", width: 20, height: 20 },
            body: { canSleep: false },
        });
        run(world, 300);
        expect([...boxes, restless].some((e: Entity) => e.sleeping)).toBe(false);
        // a pile elsewhere sleeps
        const other = pile(world, 300, 2);
        untilAsleep(world, other);
        expect(boxes.some((e: Entity) => e.sleeping)).toBe(false);
    });

    it("never sleeps with sleep: false; configure({ sleep: false }) wakes everything", () => {
        const awake = setup({ sleep: false });
        floor(awake.world);
        const boxes = pile(awake.world, 0, 3);
        run(awake.world, 300);
        expect(boxes.some((e: Entity) => e.sleeping)).toBe(false);
        expect(awake.physics.stats.sleeping).toBe(0);

        const { world, physics } = setup();
        floor(world);
        const others = pile(world, 0, 3);
        untilAsleep(world, others);
        physics.configure({ sleep: false });
        run(world, 1);
        expect(others.some((e: Entity) => e.sleeping)).toBe(false);
        expect(physics.toJSON().sleep).toBe(false);
    });

    it("wakes what a destroyed body held up: the pile falls when its floor goes", () => {
        const { world } = setup();
        floor(world, 0, 400);
        const ledge = world.spawn({ y: 50, shape: { type: "rect", width: 60, height: 10 }, body: "static" });
        const boxes: Entity[] = [];

        for (let i = 0; i < 3; i++) {
            boxes.push(
                world.spawn({ y: 65 + i * 20, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" }),
            );
        }

        untilAsleep(world, boxes);
        const height = (boxes[0] as Entity).y;
        ledge.destroy();
        run(world, 60);
        expect(boxes.every((e: Entity) => !e.sleeping)).toBe(true);
        expect((boxes[0] as Entity).y).toBeLessThan(height - 40);
    });

    it("wakes the boxes above when the bottom one is destroyed", () => {
        const { world } = setup();
        floor(world);
        const boxes = pile(world, 0, 4);
        untilAsleep(world, boxes);
        const top = (boxes[3] as Entity).y;
        (boxes[0] as Entity).destroy();
        run(world, 60);
        expect((boxes[3] as Entity).y).toBeLessThan(top - 15);
    });

    it("starts a body created asleep where it is, in the air, until something touches it", () => {
        const { world, physics } = setup();
        floor(world);
        const crates: Entity[] = [];

        for (let i = 0; i < 3; i++) {
            const y = 200 + i * 20;
            crates.push(world.spawn({ y, shape: { type: "rect", width: 20, height: 20 }, body: { sleeping: true } }));
        }

        run(world, 120);
        expect(crates.map((e: Entity) => e.y)).toEqual([200, 220, 240]);
        expect(physics.stats.sleeping).toBe(3);
        // a ball dropped on the top one wakes the three of them: they fall
        world.spawn({ y: 300, shape: { type: "circle", radius: 5 }, body: "dynamic" });
        run(world, 60);
        expect(crates.every((e: Entity) => !e.sleeping)).toBe(true);
        expect((crates[0] as Entity).y).toBeLessThan(150);
    });

    it("keeps the sleeping bodies asleep through reset(), and finds their contacts again", () => {
        const { world, physics } = setup();
        floor(world);
        const boxes = pile(world, 0, 5);
        untilAsleep(world, boxes);
        const before = positions(boxes);
        physics.reset();
        run(world, 120);
        expect(positions(boxes)).toEqual(before);
        expect(boxes.every((e: Entity) => e.sleeping)).toBe(true);
        expect(physics.stats.contacts).toBe(5);
    });

    it("puts the island of a body to sleep at once with sleep(), and wakes it with wake()", () => {
        const { world, physics } = setup();
        floor(world);
        const boxes = pile(world, 0, 3);
        run(world, 20);
        physics.sleep(boxes[1] as Entity);
        expect(boxes.every((e: Entity) => e.sleeping)).toBe(true);
        expect(boxes.every((e: Entity) => e.vy === 0)).toBe(true);
        physics.wake(boxes[2] as Entity);
        expect((boxes[2] as Entity).sleeping).toBe(false);
        run(world, 1);
        expect(boxes.every((e: Entity) => !e.sleeping)).toBe(true);
    });

    it("wakes bodies that a moving kinematic platform touches; a still one lets them sleep", () => {
        const { world } = setup();
        const platform = world.spawn({ y: -10, shape: { type: "rect", width: 400, height: 20 }, body: "kinematic" });
        const boxes = pile(world, 0, 2);
        untilAsleep(world, boxes);
        platform.vy = 30;
        run(world, 1);
        expect(boxes.every((e: Entity) => !e.sleeping)).toBe(true);
        run(world, 60);
        // carried up, awake while it moves
        expect(boxes.some((e: Entity) => e.sleeping)).toBe(false);
        expect((boxes[0] as Entity).y).toBeGreaterThan(30);
        platform.vy = 0;
        untilAsleep(world, boxes);
    });

    it("lets a character standing on a sleeping pile leave it asleep, and wakes it when it pushes", () => {
        const { world } = setup();
        floor(world);
        const boxes = pile(world, 0, 3);
        untilAsleep(world, boxes);
        const hero = world.spawn({ y: 81, body: "kinematic", collider: { type: "capsule", radius: 8, height: 40 } });
        const controller = createCharacter(world, hero);
        let speed = 0;
        let vy = 0;

        world.addSystem((dt: number) => {
            vy = controller.grounded ? 0 : vy - 1000 * dt;
            controller.move(speed * dt, vy * dt);
        });

        run(world, 120);
        expect(controller.grounded).toBe(true);
        expect(boxes.every((e: Entity) => e.sleeping)).toBe(true);
        // it walks into a pile beside it
        const other = pile(world, 100, 3);
        untilAsleep(world, other);
        speed = 150;
        run(world, 40);
        expect(other.every((e: Entity) => !e.sleeping)).toBe(true);
    });
});

describe("sleep and the agents", () => {
    /** Units with a dynamic body, at rest on a world without gravity: they fall asleep. */
    function units(world: World, count: number): Entity[] {
        const list: Entity[] = [];

        for (let i = 0; i < count; i++) {
            const unit = world.spawn({
                x: -90,
                y: -40 + i * 20,
                shape: { type: "circle", radius: 4 },
                body: "dynamic",
            });
            list.push(unit);
        }

        return list;
    }

    it("wakes the bodies of a group that moveGroup sends away", () => {
        const { world } = setup({ gravity: { x: 0, y: 0 } });
        const pathfinding = createPathfinding(world, { cellSize: 8 });
        const group = units(world, 4);

        for (const unit of group) {
            unit.add(PathAgent, { speed: 90, radius: 4 });
        }

        run(world, 60);
        expect(group.every((e: Entity) => e.sleeping)).toBe(true);

        pathfinding.moveGroup(group, { x: 90, y: 0 });
        run(world, 2);
        expect(group.every((e: Entity) => !e.sleeping)).toBe(true);
        run(world, 300);

        for (const unit of group) {
            expect(Math.hypot(unit.x - 90, unit.y)).toBeLessThan(40);
        }
    });

    it("wakes a body whose Steering starts to push it", () => {
        const { world } = setup({ gravity: { x: 0, y: 0 } });
        createSteering(world);
        const [unit] = units(world, 1) as [Entity];
        unit.add(Steering, { maxSpeed: 80, maxForce: 400, radius: 4, behaviors: [] });
        run(world, 60);
        expect(unit.sleeping).toBe(true);

        const behaviors: SteeringBehavior[] = [seek({ x: 100, y: 0 })];
        world.fields(Steering).behaviors[unit.index] = behaviors;
        run(world, 2);
        expect(unit.sleeping).toBe(false);
        run(world, 60);
        expect(unit.x).toBeGreaterThan(-60);
    });
});
