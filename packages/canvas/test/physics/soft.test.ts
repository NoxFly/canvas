/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { hangingPoints } from "../../src/physics/hanging";
import { createChain, createCloth, createPhysics, createRope, Soft, type SoftBody } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import { containsPoint } from "../../src/world/collider-geometry";
import { Body, createWorld, type Entity, type World } from "../../src/world/index";
import type { PhysicsEngine } from "../../src/world/physics-engine";
import { createFakePhysics } from "./fake-engine";

const DT = 1 / 60;
const GRAVITY = -980;

type Factory = (world: World) => PhysicsEngine;

const ENGINES: [string, Factory][] = [
    ["built-in engine", (world: World): PhysicsEngine => createPhysics(world, { gravity: { x: 0, y: GRAVITY } })],
    ["fake engine", (world: World): PhysicsEngine => createFakePhysics(world, { gravity: { x: 0, y: GRAVITY } })],
];

function run(world: World, steps: number, each?: () => void): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
        each?.();
    }
}

/** Length along the points of a rope. */
function ropeLength(rope: SoftBody): number {
    let length = 0;

    for (let i = 1; i < rope.count; i++) {
        const a = rope.point(i - 1, { x: 0, y: 0 });
        const b = rope.point(i, { x: 0, y: 0 });
        length += Math.hypot(b.x - a.x, b.y - a.y);
    }

    return length;
}

describe("hangingPoints", () => {
    it("lays the points on the catenary: its ends, its length, equal arcs, sagging down", () => {
        const from = { x: -100, y: 20 };
        const to = { x: 150, y: 80 };
        const points = hangingPoints(from, to, 400, 200, { x: 0, y: -1 }, new Float64Array(402));
        let length = 0;
        let lowest = Infinity;

        for (let k = 1; k <= 200; k++) {
            const step = Math.hypot(
                (points[k * 2] as number) - (points[k * 2 - 2] as number),
                (points[k * 2 + 1] as number) - (points[k * 2 - 1] as number),
            );
            length += step;
            expect(step).toBeCloseTo(2, 1);
            lowest = Math.min(lowest, points[k * 2 + 1] as number);
        }

        expect([points[0], points[1], points[400], points[401]]).toEqual([-100, 20, 150, 80]);
        expect(length).toBeCloseTo(400, 0);
        expect(lowest).toBeLessThan(-60);
    });

    it("is a straight line when taut, and sags along any gravity", () => {
        const straight = hangingPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 100, 4, { x: 0, y: -1 }, new Float64Array(10));
        expect(Array.from(straight)).toEqual([0, 0, 25, 0, 50, 0, 75, 0, 100, 0]);
        const sideways = hangingPoints({ x: 0, y: 0 }, { x: 0, y: 100 }, 200, 10, { x: 1, y: 0 }, new Float64Array(22));
        expect(sideways[10]).toBeGreaterThan(50);
    });
});

describe.each(ENGINES)("soft bodies on the %s", (_name: string, make: Factory) => {
    function setup(): World {
        const world = createWorld();
        make(world);
        return world;
    }

    it("keeps the length of a rope and its pinned ends", () => {
        const world = setup();
        const rope = createRope(world, { from: { x: -100, y: 200 }, to: { x: 100, y: 200 }, length: 300 });
        run(world, 240);
        const first = rope.point(0, { x: 0, y: 0 });
        const last = rope.point(rope.count - 1, { x: 0, y: 0 });
        expect(first).toEqual({ x: -100, y: 200 });
        expect(last).toEqual({ x: 100, y: 200 });
        expect(ropeLength(rope)).toBeGreaterThan(299);
        expect(ropeLength(rope)).toBeLessThan(303);
        // it hangs: its middle below its ends
        expect(rope.point(Math.floor(rope.count / 2)).y).toBeLessThan(100);
    });

    it("hangs straight down from one pinned end, at its length", () => {
        const world = setup();
        const rope = createRope(world, {
            from: { x: 0, y: 0 },
            to: { x: 200, y: 0 },
            pin: "from",
            segments: 20,
            drag: 3,
        });
        run(world, 600);
        const end = rope.point(rope.count - 1);
        expect(Math.abs(end.x)).toBeLessThan(2);
        expect(end.y).toBeLessThan(-198);
        expect(end.y).toBeGreaterThan(-206);
    });

    it("never lets a point into a static collider", () => {
        const world = setup();
        const colliders: Entity[] = [
            world.spawn({ x: -60, y: 0, shape: { type: "rect", width: 60, height: 20 }, body: "static" }),
            world.spawn({ x: 40, y: -10, shape: { type: "circle", radius: 25 }, body: "static" }),
            world.spawn({ collider: { type: "segment", a: { x: -200, y: -80 }, b: { x: 200, y: -60 } } }),
        ];
        const rope = createRope(world, { from: { x: -150, y: 100 }, to: { x: 150, y: 100 }, pin: "none" });
        const cloth = createCloth(world, { x: 0, y: 160, columns: 12, rows: 6, spacing: 10, pin: "none" });
        let inside = 0;

        const check = (): void => {
            for (const soft of [rope, cloth]) {
                for (let i = 0; i < soft.count; i++) {
                    const p = soft.point(i);

                    for (const collider of colliders) {
                        if (containsPoint(world, collider.index, p.x, p.y)) {
                            inside++;
                        }
                    }
                }
            }
        };

        run(world, 180, check);
        expect(inside).toBe(0);

        // they lie on the box, the ball and the slope, above the segment
        for (let i = 0; i < rope.count; i++) {
            expect(rope.point(i).y).toBeGreaterThan(-80);
        }
    });

    it("lies on a chain ground without falling through it", () => {
        const world = setup();

        if (!world.physics?.features.shapes.includes("chain")) {
            return;
        }

        const ground = world.spawn({
            collider: {
                type: "chain",
                points: [
                    { x: -300, y: 0 },
                    { x: -100, y: -40 },
                    { x: 100, y: -20 },
                    { x: 300, y: -60 },
                ],
            },
        });
        const rope = createRope(world, { from: { x: -200, y: 200 }, to: { x: 200, y: 260 }, pin: "none" });
        run(world, 240);
        expect(ground.alive).toBe(true);

        for (let i = 0; i < rope.count; i++) {
            expect(rope.point(i).y).toBeGreaterThan(-62);
        }
    });

    it("holds a body hung from it, and the body pulls it", () => {
        const world = setup();
        const lamp = world.spawn({ y: -100, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        const rope = createRope(world, { from: { x: 0, y: 100 }, to: lamp, segments: 20 });
        run(world, 300);
        // the lamp hangs at the end of the rope (200 long), at rest
        expect(lamp.y).toBeLessThan(-98);
        expect(lamp.y).toBeGreaterThan(-106);
        // at rest (the engine leaves a body at rest with g·dt·3/8 of downward speed at the end of its 4 substeps)
        expect(Math.abs(lamp.vy)).toBeLessThan(10);
        expect(ropeLength(rope)).toBeLessThan(203);
        // without the rope it falls
        const free = setup();
        const other = free.spawn({ y: -100, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        run(free, 60);
        expect(other.y).toBeLessThan(-500);
    });

    it("blows a cloth with the wind", () => {
        const still = setup();
        const blown = setup();
        const a = createCloth(still, { columns: 8, rows: 8, spacing: 10, pin: "left", drag: 3, turbulence: 0.5 });
        const b = createCloth(blown, { columns: 8, rows: 8, spacing: 10, pin: "left", drag: 3, turbulence: 0.5 });
        b.wind = { x: 400, y: 0 };
        run(still, 120);
        run(blown, 120);
        expect(b.wind).toEqual({ x: 400, y: 0 });
        expect(b.point(63).x).toBeGreaterThan(a.point(63).x + 20);
        expect(a.point(0)).toEqual(b.point(0));
    });

    it("pins, unpins, attaches and moves its points", () => {
        const world = setup();
        const cloth = createCloth(world, { columns: 4, rows: 3, spacing: 10, pin: "top-corners", drag: 3 });
        expect([cloth.kind, cloth.count, cloth.columns, cloth.rows]).toEqual(["cloth", 12, 4, 3]);
        expect(cloth.pinned(0) && cloth.pinned(3) && !cloth.pinned(1)).toBe(true);
        cloth.pin(1, { x: -5, y: 20 }).unpin(3);
        run(world, 120);
        expect(cloth.point(1)).toEqual({ x: -5, y: 20 });
        expect(cloth.point(3).y).toBeLessThan(10);
        const hook = world.spawn({ x: 50, y: 0, body: "kinematic", velocity: { x: 30, y: 0 } });
        cloth.attach(11, hook, { x: 50, y: 0 });
        run(world, 60);
        const held = cloth.point(11);
        expect(Math.hypot(held.x - hook.x, held.y - hook.y)).toBeLessThan(0.5);
        cloth.detach(11).translate(1000, 0);
        expect(cloth.point(1).x).toBe(995);
        cloth.destroy();
        expect(cloth.entity.alive).toBe(false);
    });
});

describe("soft bodies and bodies (built-in engine)", () => {
    function setup(): World {
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: GRAVITY } });
        return world;
    }

    it("pushes a cloth with a ball, momentum kept between them", () => {
        const world = createWorld();
        createPhysics(world);
        const cloth = createCloth(world, {
            columns: 10,
            rows: 10,
            spacing: 8,
            pin: "none",
            mass: 1,
            drag: 0,
            damping: 0,
        });
        const ball = world.spawn({
            x: -100,
            y: 0,
            velocity: { x: 300, y: 0 },
            shape: { type: "circle", radius: 12 },
            body: "dynamic",
        });
        const ballMass = world.fields(Body).mass[ball.index] as number;
        const before = ballMass * 300;
        run(world, 40);
        const s = world.fields(Soft);
        const velocities = s.velocities[cloth.entity.index] as Float64Array;
        const pointMass = s.pointMass[cloth.entity.index] as number;
        let clothX = 0;
        let clothY = 0;

        for (let i = 0; i < velocities.length; i += 2) {
            clothX += (velocities[i] as number) * pointMass;
            clothY += (velocities[i + 1] as number) * pointMass;
        }

        // the ball gave the cloth some of its momentum: the sum is kept
        expect(ball.vx).toBeLessThan(250);
        expect(clothX).toBeGreaterThan(0.1 * before);
        expect(ballMass * ball.vx + clothX).toBeCloseTo(before, -1);
        expect(Math.abs(ballMass * ball.vy + clothY)).toBeLessThan(0.02 * before);
    });

    it("rests a ball in a cloth hammock", () => {
        const world = setup();
        createCloth(world, { columns: 12, rows: 4, spacing: 10, pin: "corners", mass: 2 });
        const ball = world.spawn({ y: 60, shape: { type: "circle", radius: 15 }, body: "dynamic" });
        run(world, 240);
        expect(ball.y).toBeGreaterThan(-60);
        expect(Math.abs(ball.vy)).toBeLessThan(20);
    });

    it("builds a chain bridge that holds a crate", () => {
        const world = setup();
        const bridge = createChain(world, { from: { x: -150, y: 0 }, to: { x: 150, y: 0 }, length: 320, links: 12 });
        expect(bridge.links).toHaveLength(12);
        expect(bridge.joints).toHaveLength(13);
        const crate = world.spawn({ y: 60, shape: { type: "rect", width: 30, height: 30 }, body: "dynamic" });
        run(world, 300);
        expect(crate.y).toBeGreaterThan(-80);
        expect(crate.y).toBeLessThan(0);
        // the chain keeps its links end to end
        const first = bridge.links[0] as Entity;
        expect(Math.hypot(first.x + 150, first.y)).toBeLessThan(20);
    });

    it("hangs a chain from a body, and lets a free end go", () => {
        const world = setup();
        const hook = world.spawn({ y: 100, shape: { type: "circle", radius: 5 }, body: "static" });
        const chain = createChain(world, { from: hook, to: { x: 100, y: 100 }, pin: "from", links: 5 });
        expect(chain.joints).toHaveLength(5);
        run(world, 300);
        const last = chain.links[4] as Entity;
        expect(Math.abs(last.x)).toBeLessThan(5);
        expect(last.y).toBeLessThan(20);
    });

    it("refuses an engine without revolute joints", () => {
        const world = createWorld();
        createFakePhysics(world);
        expect(() => createChain(world, { from: { x: 0, y: 0 }, to: { x: 100, y: 0 } })).toThrow(/revolute/);
    });

    it("is saved and loaded: points, settings, the bodies it hangs from; its system comes with it", () => {
        const world = setup();
        const lamp = world.spawn({ y: -100, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        createRope(world, { from: { x: 0, y: 100 }, to: lamp, segments: 10, wind: { x: 30, y: 0 } });
        run(world, 30);
        const data = saveWorld(world);
        const other = createWorld();
        createPhysics(other, { gravity: { x: 0, y: GRAVITY } });
        other.spawn({ x: 1 });
        other.spawn({ x: 2 });
        loadWorld(other, data, { mode: "add" });
        const ropes = other.query([Soft]);
        expect(ropes.count).toBe(1);
        const e = ropes.entities[0] as number;
        const s = other.fields(Soft);
        expect(s.windX[e]).toBe(30);
        expect(Array.from(s.positions[e] as Float64Array)).toEqual(
            Array.from(world.fields(Soft).positions[world.query([Soft]).entities[0] as number] as Float64Array),
        );
        const attachment = (s.attachments[e] ?? [])[0];
        expect(attachment?.point).toBe(10);
        expect(attachment?.body.world).toBe(other);
        expect(attachment?.body.y).toBeCloseTo(lamp.y, 6);
        const before = (s.positions[e] as Float64Array)[11] as number;
        run(other, 30);
        expect((s.positions[e] as Float64Array)[11]).not.toBe(before);
        expect(attachment?.body.y).toBeGreaterThan(-110);
    });
});
