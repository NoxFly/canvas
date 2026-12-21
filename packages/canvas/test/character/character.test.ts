/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    Character,
    type CharacterController,
    type CharacterMove,
    type CharacterOptions,
    createCharacter,
} from "../../src/character/index";
import { createPhysics } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import { createWorld, type Entity, type PhysicsEngine, type World } from "../../src/world/index";
import { createFakePhysics } from "../physics/fake-engine";

const DT = 1 / 60;
const GRAVITY = -1800;

type Factory = (world: World) => PhysicsEngine;

const ENGINES: [string, Factory][] = [
    ["built-in engine", (world: World): PhysicsEngine => createPhysics(world, { gravity: { x: 0, y: GRAVITY } })],
    ["fake engine", (world: World): PhysicsEngine => createFakePhysics(world)],
];

interface Hero {
    world: World;
    hero: Entity;
    controller: CharacterController;
}

type HeroShape = { type: "capsule"; radius: number; height: number } | { type: "box"; width: number; height: number };

const CAPSULE: HeroShape = { type: "capsule", radius: 10, height: 40 };
const BOX: HeroShape = { type: "box", width: 20, height: 40 };

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

/** A static floor whose top is at `top`, from x = -2000 to 2000. */
function floor(world: World, top = 0): Entity {
    return world.spawn({ y: top - 10, body: "static", collider: { type: "box", width: 4000, height: 20 } });
}

/** A static box from (x0, y0) to (x1, y1). */
function block(world: World, x0: number, y0: number, x1: number, y1: number): Entity {
    const collider = { type: "box" as const, width: x1 - x0, height: y1 - y0 };
    return world.spawn({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, body: "static", collider });
}

/** A static slope rising from (x, 0) at `angle`, `length` long across, as a triangle. */
function slope(world: World, x: number, angle: number, length: number): Entity {
    const height = Math.tan(angle) * length;
    const points = [
        { x: 0, y: 0 },
        { x: length, y: 0 },
        { x: length, y: height },
    ];
    return world.spawn({ x, body: "static", collider: { type: "polygon", points } });
}

function hero(factory: Factory, x: number, y: number, options: CharacterOptions = {}, shape = CAPSULE): Hero {
    const world = createWorld();
    factory(world);
    const entity = world.spawn({ x, y, body: "kinematic", collider: shape });
    const controller = createCharacter(world, entity, options);
    return { world, hero: entity, controller };
}

/** The game of a platformer: runs at `speed`, falls under gravity in the air, stops going up under a ceiling. */
function walk(
    world: World,
    controller: CharacterController,
    speed: () => number,
    jump = { vy: 0 },
    seen?: (moved: CharacterMove) => void,
): void {
    world.addSystem((dt: number) => {
        if (controller.grounded && jump.vy <= 0) {
            jump.vy = 0;
        } else {
            jump.vy += GRAVITY * dt;
        }

        const moved = controller.move(speed() * dt, jump.vy * dt);

        if (moved.ceiling && jump.vy > 0) {
            jump.vy = 0;
        }

        seen?.(moved);
    });
}

for (const [name, factory] of ENGINES) {
    describe(`character controller, ${name}`, () => {
        it("moves its kinematic body by the moves of the step, through the velocity", () => {
            const { world, hero: entity, controller } = hero(factory, 0, 100);
            run(world, 1);
            controller.move(3, 1);
            controller.move(2, -4);
            run(world, 1);
            expect(entity.x).toBeCloseTo(5, 9);
            expect(entity.y).toBeCloseTo(97, 9);
            // nothing asked: it stays
            run(world, 3);
            expect(entity.x).toBeCloseTo(5, 9);
            expect(entity.vx).toBe(0);
        });

        it("stops at a wall and keeps the move along it", () => {
            const { world, hero: entity, controller } = hero(factory, 0, 0);
            block(world, 50, -500, 60, 500);
            let wall = 0;

            world.addSystem(() => {
                wall = controller.move(5, 3).wall;
            });

            run(world, 30);
            expect(wall).toBe(1);
            // against the wall at its skin, never in it; up along it at the full speed
            expect(entity.x).toBeCloseTo(50 - 10 - 0.5, 1);
            expect(entity.y).toBeCloseTo(90, 6);
        });

        it("sees only what its collider mask sees: characters on a layer of their own go through each other", () => {
            const world = createWorld();
            factory(world);
            const collider = { ...CAPSULE, layer: 2, mask: 1 };
            const entity = world.spawn({ body: "kinematic", collider });
            world.spawn({ x: 30, body: "kinematic", collider });
            block(world, 100, -50, 120, 50);
            const controller = createCharacter(world, entity);

            world.addSystem(() => {
                controller.move(5, 0);
            });

            run(world, 30);
            // through the other character, stopped by the wall
            expect(entity.x).toBeCloseTo(100 - 10 - 0.5, 1);
        });

        it("walks up a slope under maxSlope at the same speed across, and stands on it", () => {
            const { world, hero: entity, controller } = hero(factory, -100, 20.5);
            floor(world);
            const angle = Math.PI / 6;
            slope(world, 0, angle, 600);
            walk(world, controller, () => 120);
            run(world, 60);
            const x0 = entity.x;
            run(world, 60);
            // 120 units/s across, on the slope
            expect(entity.x - x0).toBeCloseTo(120, 0);
            expect(controller.grounded).toBe(true);
            expect(controller.groundNormal.y).toBeCloseTo(Math.cos(angle), 3);
            expect(controller.groundNormal.x).toBeCloseTo(-Math.sin(angle), 3);
            // its lower round end stays a skin away from the slope
            const centerY = entity.y - 10;
            const gap = (centerY - Math.tan(angle) * entity.x) * Math.cos(angle) - 10;
            expect(gap).toBeGreaterThan(0.3);
            expect(gap).toBeLessThan(0.7);
        });

        it("does not walk up a slope steeper than maxSlope, and slides down it", () => {
            const { world, hero: entity, controller } = hero(factory, -60, 20.5);
            floor(world);
            slope(world, 0, Math.PI / 3, 200);
            walk(world, controller, () => 120);
            run(world, 120);
            // at the foot of the slope at most
            expect(entity.y).toBeLessThan(40);

            const other = hero(factory, 30, 120);
            floor(other.world);
            slope(other.world, 0, Math.PI / 3, 200);
            walk(other.world, other.controller, () => 0);
            run(other.world, 120);
            // dropped onto the steep slope: slid down to the floor
            expect(other.controller.grounded).toBe(true);
            expect(other.controller.groundNormal.y).toBeCloseTo(1, 6);
            expect(other.hero.y).toBeCloseTo(20.5, 0);
            expect(other.hero.x).toBeLessThan(0);
        });

        for (const [shapeName, shape] of [
            ["capsule", CAPSULE],
            ["box", BOX],
        ] as const) {
            it(`climbs a step up to its height, not higher (${shapeName})`, () => {
                const low = hero(factory, 0, 20.5, { step: 12 }, shape);
                floor(low.world);
                block(low.world, 60, 0, 400, 10);
                let walls = 0;

                walk(
                    low.world,
                    low.controller,
                    () => 100,
                    { vy: 0 },
                    (moved: CharacterMove): void => {
                        walls += moved.wall === 0 ? 0 : 1;
                    },
                );

                run(low.world, 90);
                // a step climbed is no wall
                expect(walls).toBe(0);
                expect(low.hero.x).toBeGreaterThan(130);
                expect(low.hero.y).toBeCloseTo(30.5, 0);
                expect(low.controller.grounded).toBe(true);

                const high = hero(factory, 0, 20.5, { step: 12 }, shape);
                floor(high.world);
                block(high.world, 60, 0, 400, 16);
                walk(high.world, high.controller, () => 100);
                run(high.world, 90);
                expect(high.hero.x).toBeLessThan(60);
                expect(high.hero.y).toBeCloseTo(20.5, 0);
            });
        }

        it("stays on the ground going down a 30° slope and steps of `snap`", () => {
            const { world, hero: entity, controller } = hero(factory, -20, 0, { snap: 8 });
            // a slope down to the right from (0, 0), then steps of 6 down
            const angle = Math.PI / 6;
            const across = 200;
            const drop = Math.tan(angle) * across;
            const points = [
                { x: -400, y: 0 },
                { x: 0, y: 0 },
                { x: across, y: -drop },
                { x: across, y: -drop - 200 },
                { x: -400, y: -drop - 200 },
            ];
            world.spawn({ body: "static", collider: { type: "polygon", points } });

            for (let i = 0; i < 6; i++) {
                block(world, across + i * 30, -drop - 400, across + 400, -drop - 6 * i);
            }

            entity.y = 20.5;
            walk(world, controller, () => 150);
            run(world, 2);
            let airborne = 0;

            world.addSystem(
                () => {
                    if (!controller.grounded) {
                        airborne++;
                    }
                },
                { phase: "postUpdate" },
            );

            run(world, 200);
            // the steps end at across + 180
            expect(entity.x).toBeGreaterThan(across + 250);
            expect(airborne).toBe(0);
        });

        it("stops a jump under a ceiling", () => {
            const { world, hero: entity, controller } = hero(factory, 0, 20.5);
            floor(world);
            block(world, -100, 60, 100, 80);
            let hit = false;
            let vy = 600;

            world.addSystem((dt: number) => {
                vy += GRAVITY * dt;
                const moved = controller.move(0, vy * dt);

                if (moved.ceiling && vy > 0) {
                    hit = true;
                    vy = 0;
                }
            });

            run(world, 20);
            expect(hit).toBe(true);
            // its top never went past the ceiling
            expect(entity.y + 20).toBeLessThanOrEqual(60);
        });

        it("rides a kinematic platform that moves and one that turns, without slipping", () => {
            const { world, hero: entity, controller } = hero(factory, 30, 20.5 + 10);
            const platform = world.spawn({
                y: 5,
                velocity: { x: 60, y: 20 },
                body: "kinematic",
                collider: { type: "box", width: 200, height: 10 },
            });
            walk(world, controller, () => 0);
            run(world, 2);
            const offsetX = entity.x - platform.x;
            const offsetY = entity.y - platform.y;
            run(world, 60);
            expect(entity.x - platform.x).toBeCloseTo(offsetX, 1);
            expect(entity.y - platform.y).toBeCloseTo(offsetY, 1);
            expect(controller.ground?.index).toBe(platform.index);
            expect(controller.groundVelocity.x).toBeCloseTo(60, 6);

            const turning = hero(factory, 40, 20.5 + 10);
            const wheel = turning.world.spawn({
                y: 5,
                velocity: { x: 0, y: 0 },
                body: "kinematic",
                collider: { type: "box", width: 200, height: 10 },
            });
            wheel.angularVelocity = 0.5;
            walk(turning.world, turning.controller, () => 0);
            run(turning.world, 60);
            // where it stands, in the frame of the platform: 40 units along it, on its top
            const angle = wheel.rotation;
            const dx = turning.hero.x - wheel.x;
            const dy = turning.hero.y - wheel.y;
            const along = dx * Math.cos(angle) + dy * Math.sin(angle);
            const above = -dx * Math.sin(angle) + dy * Math.cos(angle);
            expect(along).toBeGreaterThan(30);
            expect(along).toBeLessThan(42);
            expect(above).toBeGreaterThan(20);
            expect(above).toBeLessThan(27);
            expect(turning.controller.grounded).toBe(true);
        });

        it("is pushed out by a platform that runs into it, never through", () => {
            const { world, hero: entity, controller } = hero(factory, 0, 20.5);
            floor(world);
            const pusher = world.spawn({
                x: -60,
                y: 30,
                velocity: { x: 90, y: 0 },
                body: "kinematic",
                collider: { type: "box", width: 40, height: 40 },
            });
            walk(world, controller, () => 0);

            for (let i = 0; i < 90; i++) {
                run(world, 1);
                // never behind the front of the pusher
                expect(entity.x - 10).toBeGreaterThan(pusher.x + 20 - 2);
            }

            expect(entity.x).toBeGreaterThan(80);
            expect(entity.y).toBeCloseTo(20.5, 0);
        });

        it("knows its ground: grounded, its normal and its body", () => {
            const { world, controller } = hero(factory, 0, 25);
            const ground = floor(world);
            walk(world, controller, () => 0);
            expect(controller.grounded).toBe(false);
            run(world, 30);
            expect(controller.grounded).toBe(true);
            expect(controller.ground).toBe(ground);
            expect(controller.groundNormal.x).toBeCloseTo(0, 9);
            expect(controller.groundNormal.y).toBeCloseTo(1, 9);
            expect(controller.groundVelocity.x).toBe(0);
        });
    });
}

describe("character controller, built-in engine only", () => {
    const builtin = ENGINES[0]?.[1] as Factory;

    it("jumps up through a one-way platform, lands on it, drops through it", () => {
        const { world, hero: entity, controller } = hero(builtin, 0, 20.5);
        floor(world);
        const plank = { type: "box" as const, width: 200, height: 8, oneWay: true };
        world.spawn({ y: 96, body: "static", collider: plank });
        const jump = { vy: 0 };
        walk(world, controller, () => 0, jump);
        run(world, 5);
        jump.vy = 900;
        run(world, 90);
        // on the top of the plank (100)
        expect(controller.grounded).toBe(true);
        expect(entity.y).toBeCloseTo(120.5, 0);
        entity.dropThrough();
        run(world, 60);
        expect(entity.y).toBeCloseTo(20.5, 0);
    });

    it("pushes a light crate away and a heavy one hardly (as masses that meet)", () => {
        const distances: number[] = [];

        for (const density of [0.0004, 0.05]) {
            const { world, controller } = hero(builtin, -40, 20.5);
            floor(world);
            const crate = world.spawn({
                y: 20,
                body: { friction: 0.4, density },
                collider: { type: "box", width: 40, height: 40 },
            });
            walk(world, controller, () => 120);
            run(world, 60);
            distances.push(crate.x);
        }

        const [light = 0, heavy = 0] = distances;
        // as heavy as the character: it goes on at a part of its speed, slowed by its friction
        expect(light).toBeGreaterThan(60);
        expect(heavy).toBeLessThan(5);
    });

    it("gives a body it meets the impulse of a soft hit: Δv · mₚ·m / (mₚ + m)", () => {
        const world = createWorld();
        createPhysics(world);
        const entity = world.spawn({ body: "kinematic", collider: { type: "box", width: 20, height: 20 } });
        const controller = createCharacter(world, entity);
        const ball = world.spawn({ x: 30, collider: { type: "box", width: 20, height: 20 }, body: { density: 0.002 } });
        run(world, 1);
        controller.move(30 * DT * 60, 0);
        const own = entity.mass;
        const mass = ball.mass;
        // closing at 1800 units/s, with the whole move asked: Δv × own / (own + mass) for the ball
        expect(ball.vx).toBeCloseTo((1800 * own) / (own + mass), 3);
    });

    it("keeps its settings and its state through a save, and takes them back", () => {
        const { world, controller } = hero(builtin, 0, 25, { step: 9, snap: 3, maxSlope: 0.5 });
        const ground = floor(world);
        walk(world, controller, () => 0);
        run(world, 30);
        expect(controller.grounded).toBe(true);
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = createWorld();
        createPhysics(next, { gravity: { x: 0, y: GRAVITY } });
        const { byId } = loadWorld(next, data);
        const loaded = [...byId.values()].find((e: Entity) => e.has(Character));
        expect(loaded).toBeDefined();
        const again = createCharacter(next, loaded as Entity);
        expect(again.step).toBeCloseTo(9);
        expect(again.snap).toBeCloseTo(3);
        expect(again.maxSlope).toBeCloseTo(0.5);
        expect(again.grounded).toBe(true);
        expect(again.ground).not.toBeNull();
        expect(again.ground?.y).toBeCloseTo(ground.y);
    });
});
