/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { createPhysics } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    createCar,
    createVehicle,
    Vehicle,
    type VehicleController,
    type VehicleOptions,
    Wheel,
} from "../../src/vehicle/index";
import { createWorld, type Entity, type PhysicsEngine, type World } from "../../src/world/index";
import { createFakePhysics } from "../physics/fake-engine";

const GRAVITY = -980;
const RADIUS = 16;
const REST = 18;
const HERTZ = 4;
/** Compression at rest of a suspension that carries its share of the chassis: m·g / k = g / ω². */
const SAG: number = -GRAVITY / (2 * Math.PI * HERTZ) ** 2;

type Factory = (world: World, gravity: number) => PhysicsEngine;

const ENGINES: [string, Factory][] = [
    [
        "built-in engine",
        (world: World, gravity: number): PhysicsEngine => createPhysics(world, { gravity: { x: 0, y: gravity } }),
    ],
    [
        "fake engine",
        (world: World, gravity: number): PhysicsEngine =>
            createFakePhysics(world, { gravity: { x: 0, y: gravity } }, { rotation: true }),
    ],
];

function run(world: World, steps: number, dt = 1 / 60, each?: () => void): void {
    for (let i = 0; i < steps; i++) {
        world.step(dt);
        each?.();
    }
}

/** A static floor whose top is at y = 0, from x = -5000 to 5000. */
function floor(world: World): Entity {
    return world.spawn({ y: -10, body: "static", collider: { type: "box", width: 10000, height: 20 } });
}

/** A truck of 120 × 28 on two wheels at ±42, rear wheel driven, its tires 2 units above the floor. */
function truck(
    world: World,
    options: Partial<VehicleOptions> = {},
    drive: "rear" | "both" = "rear",
): VehicleController {
    const suspension = { rest: REST, hertz: HERTZ, damping: 0.7 };
    return createVehicle(world, {
        x: 0,
        y: 14 + REST + RADIUS + 2,
        chassis: { shape: { type: "rect", width: 120, height: 28 }, body: { density: 0.002 } },
        wheels: [
            { x: -42, y: -14, radius: RADIUS, suspension, drive: true },
            { x: 42, y: -14, radius: RADIUS, suspension, drive: drive === "both" },
        ],
        ...options,
    });
}

function setup(factory: Factory, gravity = GRAVITY): World {
    const world = createWorld();
    factory(world, gravity);
    return world;
}

/** Kinetic, potential and spring energy of a truck (the springs store k·x² / 2 with k = m/N · ω²). */
function energy(world: World, controller: VehicleController): number {
    const chassis = controller.chassis;
    const mass = chassis.mass;
    const omega = 2 * Math.PI * HERTZ;
    const stiffness = (mass / controller.wheels.length) * omega * omega;
    let total = 0.5 * mass * (chassis.vx ** 2 + chassis.vy ** 2) + mass * -GRAVITY * chassis.y;
    total += 0.5 * chassis.inertia * chassis.angularVelocity ** 2;

    for (const wheel of controller.wheels) {
        const w = world.get(wheel.entity.index, Wheel);
        total += 0.5 * stiffness * wheel.compression ** 2;
        total += 0.5 * 0.5 * w.mass * w.radius * w.radius * wheel.spin ** 2;
    }

    return total;
}

describe.each(ENGINES)("vehicle seen from the side (%s)", (_name: string, factory: Factory) => {
    it("rests with its suspensions pushed in by m·g / k", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world);
        run(world, 240);

        for (const wheel of controller.wheels) {
            expect(wheel.grounded).toBe(true);
            expect(wheel.compression).toBeCloseTo(SAG, 1);
            expect(Math.abs(wheel.compression - SAG) / SAG).toBeLessThan(0.03);
        }

        expect(Math.abs(controller.chassis.rotation)).toBeLessThan(1e-3);
    });

    it("never pulls the ground: a floor that drops away leaves the chassis falling at g", () => {
        const world = setup(factory);
        const ground = world.spawn({
            y: -10,
            body: "kinematic",
            collider: { type: "box", width: 2000, height: 20 },
        });
        const controller = truck(world);
        run(world, 120);
        ground.vy = -5000;
        const before = controller.chassis.vy;
        run(world, 1);
        // gravity alone: no spring pulls it down
        expect(controller.chassis.vy).toBeGreaterThanOrEqual(before + GRAVITY / 60 - 1e-6);
    });

    it.each([30, 60, 144])("is stable at %i Hz and gains no energy over a bump", (rate: number) => {
        const world = setup(factory);
        const dt = 1 / rate;
        // a flat road with a bump 16 high and 200 long at x = 400: an arc of 7 points, 18° at its feet
        floor(world);
        const points = [];
        const arc = 100 / Math.sin(0.1 * Math.PI);

        for (let i = 0; i <= 6; i++) {
            const angle = Math.PI * (0.4 + (0.2 * i) / 6);
            points.push({ x: -Math.cos(angle) * arc, y: (Math.sin(angle) - Math.cos(0.1 * Math.PI)) * arc });
        }

        world.spawn({ x: 400, body: "static", collider: { type: "polygon", points } });
        const controller = truck(world);
        run(world, Math.round(rate * 3), dt);

        for (const wheel of controller.wheels) {
            expect(Math.abs(wheel.compression - SAG) / SAG).toBeLessThan(0.03);
        }

        // rolling freely at 300 units/s over the bump
        controller.chassis.vx = 300;

        for (const wheel of controller.wheels) {
            world.fields(Wheel).spin[wheel.entity.index] = 300 / RADIUS;
        }

        const start = energy(world, controller);
        let most = start;

        run(world, Math.round(rate * 2.5), dt, () => {
            most = Math.max(most, energy(world, controller));
        });

        expect(controller.chassis.x).toBeGreaterThan(550);
        expect(most - start).toBeLessThan(start * 1e-3 + 1);
        expect(Math.abs(controller.chassis.rotation)).toBeLessThan(0.3);
    });

    it("rolls without slipping: spin · r is the speed", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world, { motor: { torque: 20000, maxSpeed: 12 } });
        run(world, 60);
        controller.throttle = 0.5;
        run(world, 120);
        const wheel = controller.wheels[0];
        const speed = controller.speed;
        expect(speed).toBeGreaterThan(20);
        expect(Math.abs((wheel?.spin ?? 0) * RADIUS - speed) / speed).toBeLessThan(0.01);
        expect(wheel?.slip ?? 1).toBeLessThan(0.01);
    });

    it("spins when the torque passes grip · N · r", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world, { motor: { torque: 1e7, maxSpeed: 60 } });
        run(world, 60);
        controller.throttle = 1;
        run(world, 10);
        const wheel = controller.wheels[0];
        expect(wheel?.slip ?? 0).toBeGreaterThan(0.3);
        expect((wheel?.spin ?? 0) * RADIUS).toBeGreaterThan(controller.speed * 2);
        // the front wheel, not driven, rolls
        expect(controller.wheels[1]?.slip ?? 1).toBeLessThan(0.05);
    });

    it("stops under the brake without going back", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world);
        run(world, 60);
        controller.chassis.vx = 300;

        for (const wheel of controller.wheels) {
            world.fields(Wheel).spin[wheel.entity.index] = 300 / RADIUS;
        }

        controller.brake = 1;
        let lowest = Infinity;
        let stopped = Infinity;
        let back = 0;

        run(world, 240, 1 / 60, () => {
            for (const wheel of controller.wheels) {
                lowest = Math.min(lowest, wheel.spin);
            }

            // the chassis rocks on its springs once stopped, its wheels stay where they stopped
            const hub = controller.wheels[0]?.x ?? 0;

            if (Number.isFinite(stopped)) {
                back = Math.max(back, stopped - hub);
            } else if (controller.wheels[0]?.spin === 0 && Math.abs(controller.speed) < 60) {
                stopped = hub;
            }
        });

        expect(Math.abs(controller.speed)).toBeLessThan(0.5);
        expect(lowest).toBeGreaterThan(-1e-9);
        expect(back).toBeLessThan(3);
    });

    it("keeps the driven wheels under maxSpeed", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world, { motor: { torque: 40000, maxSpeed: 10 } }, "both");
        run(world, 60);
        controller.throttle = 1;
        let fastest = 0;

        run(world, 480, 1 / 60, () => {
            fastest = Math.max(fastest, ...controller.wheels.map((wheel: { spin: number }): number => wheel.spin));
        });

        expect(fastest).toBeLessThanOrEqual(10 + 1e-9);
        expect(Math.abs(controller.speed - 10 * RADIUS) / (10 * RADIUS)).toBeLessThan(0.03);
    });

    it("pushes a dynamic ground down, and turns its wheels in the air with the air control", () => {
        const world = setup(factory);
        const raft = world.spawn({
            y: -10,
            body: { density: 0.002, gravityScale: 0 },
            collider: { type: "box", width: 400, height: 20 },
        });
        const controller = truck(world);
        run(world, 30);
        expect(raft.vy).toBeLessThan(-1);
        expect(controller.wheels[0]?.ground).toBe(raft);

        // in the air, the throttle turns the chassis nose up
        raft.destroy();
        run(world, 30);
        expect(controller.grounded).toBe(false);
        const spin = controller.chassis.angularVelocity;
        controller.throttle = 1;
        run(world, 5);
        expect(controller.chassis.angularVelocity).toBeGreaterThan(spin);
    });

    it("drives the same after a save and a load", () => {
        const world = setup(factory);
        floor(world);
        const controller = truck(world);
        run(world, 60);
        controller.throttle = 0.6;
        run(world, 30);
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = setup(factory);
        const { byId } = loadWorld(next, data);
        const chassis = [...byId.values()].find((e: Entity) => e.has(Vehicle));
        expect(chassis).toBeDefined();
        const again = createVehicle(next, chassis as Entity);
        expect(again.wheels.length).toBe(2);
        expect(again.throttle).toBeCloseTo(0.6, 6);
        run(world, 60);
        run(next, 60);
        expect(again.chassis.x).toBeCloseTo(controller.chassis.x, 4);
        expect(again.chassis.y).toBeCloseTo(controller.chassis.y, 4);
        expect(again.wheels[0]?.spin).toBeCloseTo(controller.wheels[0]?.spin ?? 0, 4);
    });
});

describe.each(ENGINES)("car seen from above (%s)", (_name: string, factory: Factory) => {
    function car(world: World, options: Parameters<typeof createCar>[1] = {}): VehicleController {
        return createCar(world, { length: 56, width: 28, ...(options as object) });
    }

    it("turns on a circle of wheelbase / tan(steering) at low speed", () => {
        const world = setup(factory, 0);
        const controller = car(world, { maxSteer: 0.4, steerFalloff: 1e9, power: 200, maxSpeed: 40 });
        controller.throttle = 1;
        // left
        controller.steer = -1;
        run(world, 600);
        const chassis = controller.chassis;
        // the middle of the rear axle, 0.3 × 56 behind the center
        const back = 0.3 * 56;
        const turn = chassis.angularVelocity;
        const vx = chassis.vx + turn * back * Math.sin(chassis.rotation);
        const vy = chassis.vy - turn * back * Math.cos(chassis.rotation);
        const radius = Math.hypot(vx, vy) / Math.abs(turn);
        const expected = (0.6 * 56) / Math.tan(0.4);
        expect(turn).toBeGreaterThan(0);
        expect(Math.abs(radius - expected) / expected).toBeLessThan(0.03);
        expect(controller.wheels[0]?.slip ?? 1).toBeLessThan(0.02);
    });

    it("slows down without throttle", () => {
        const world = setup(factory, 0);
        const controller = car(world);
        controller.chassis.vx = 300;
        let previous = controller.speed;
        let rising = false;

        run(world, 120, 1 / 60, () => {
            rising ||= controller.speed > previous + 1e-9;
            previous = controller.speed;
        });

        expect(rising).toBe(false);
        expect(controller.speed).toBeLessThan(250);
        expect(controller.speed).toBeGreaterThan(0);
    });

    it("drifts on the hand brake: the rear wheels slide sideways", () => {
        const world = setup(factory, 0);
        const controller = car(world);
        controller.chassis.vx = 400;
        controller.steer = 1;
        controller.handbrake = true;
        let rear = 0;
        let front = 0;

        run(world, 30, 1 / 60, () => {
            rear = Math.max(rear, controller.wheels[2]?.slip ?? 0);
            front = Math.max(front, controller.wheels[0]?.slip ?? 0);
        });

        expect(rear).toBeGreaterThan(0.3);
        expect(front).toBeLessThan(rear);
        // the car turns right, its tail out
        expect(controller.chassis.angularVelocity).toBeLessThan(0);
    });

    it("reaches its top speed, brakes, then reverses on a throttle backward", () => {
        const world = setup(factory, 0);
        // 400 units/s² stays within the grip of the two rear wheels (each holds 245 at most)
        const controller = car(world, { power: 400, maxSpeed: 300 });
        controller.throttle = 1;
        run(world, 900);
        expect(controller.speed).toBeGreaterThan(285);
        expect(controller.speed).toBeLessThan(301);
        controller.throttle = -1;
        run(world, 600);
        expect(controller.speed).toBeLessThan(-10);
    });
});

describe("vehicles and their engine", () => {
    it("falls asleep at rest on the built-in engine, and wakes up on the throttle", () => {
        const world = setup(ENGINES[0]?.[1] as Factory);
        floor(world);
        const controller = truck(world);
        run(world, 180);
        expect(controller.chassis.sleeping).toBe(true);
        const x = controller.chassis.x;
        run(world, 60);
        expect(controller.chassis.x).toBe(x);
        controller.throttle = 1;
        run(world, 30);
        expect(controller.chassis.sleeping).toBe(false);
        expect(controller.chassis.x).toBeGreaterThan(x + 1);
    });

    it("finds the ground with a cast circle as with a ray", () => {
        const world = setup(ENGINES[0]?.[1] as Factory);
        floor(world);
        const suspension = { rest: REST, hertz: HERTZ, damping: 0.7 };
        const controller = createVehicle(world, {
            y: 14 + REST + RADIUS + 2,
            chassis: { shape: { type: "rect", width: 120, height: 28 }, body: { density: 0.002 } },
            wheels: [
                { x: -42, y: -14, radius: RADIUS, suspension, cast: "circle" },
                { x: 42, y: -14, radius: RADIUS, suspension, cast: "circle" },
            ],
        });
        run(world, 120);

        for (const wheel of controller.wheels) {
            expect(Math.abs(wheel.compression - SAG) / SAG).toBeLessThan(0.03);
        }
    });

    it("throws without an engine that turns its bodies", () => {
        const world = createWorld();
        createFakePhysics(world);
        floor(world);
        truck(world);
        expect(() => world.step(1 / 60)).toThrow(/features\.rotation/);
    });

    it("throws for a chassis of the other model, and stops with its chassis", () => {
        const world = setup(ENGINES[0]?.[1] as Factory);
        const controller = truck(world);
        expect(() => createCar(world, controller.chassis)).toThrow(/createVehicle/);
        expect(createVehicle(world, controller.chassis)).toBe(controller);
        controller.chassis.destroy();
        run(world, 2);
        expect(controller.wheels[0]?.entity.alive).toBe(false);
    });
});
