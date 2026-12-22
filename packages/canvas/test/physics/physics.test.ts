/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Camera, Random } from "../../src/index";
import { createPhysics, type Physics } from "../../src/physics/index";
import {
    Body,
    BodyType,
    Collider,
    type Contact,
    createWorld,
    type Entity,
    Transform,
    type World,
} from "../../src/world/index";
import { createGraphics, fakeCtx, record } from "../helpers/env";

const DT = 1 / 60;

function run(world: ReturnType<typeof createWorld>, seconds: number): void {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
        world.step(DT);
    }
}

/** A world and the physics that steps it. */
interface PhysicsSetup {
    world: World;
    physics: Physics;
}

function setup(gravity = -1000, options = {}): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: gravity }, ...options });
    return { world, physics };
}

function ground(world: ReturnType<typeof createWorld>, y = 0, width = 2000): Entity {
    return world.spawn({ y, shape: { type: "rect", width, height: 20 }, body: "static" });
}

describe("bodies", () => {
    it("integrates gravity semi-implicitly over the substeps; static bodies stay put", () => {
        const { world } = setup(-100);
        const ball = world.spawn({ y: 0, shape: { type: "circle", radius: 1 }, body: "dynamic" });
        const wall = world.spawn({ x: 50, shape: { type: "rect", width: 1, height: 1 }, body: "static" });
        world.step(0.5);
        expect(ball.vy).toBeCloseTo(-50);
        // 4 substeps of 0.125 s: -100 × 0.125² × (1 + 2 + 3 + 4)
        expect(ball.y).toBeCloseTo(-15.625);
        expect([wall.x, wall.y]).toEqual([50, 0]);
    });

    it("moves particles without colliders, and keeps the other entities on the plain motion", () => {
        const { world } = setup(-100);
        const particle = world.spawn({ body: "dynamic" });
        const plain = world.spawn({ velocity: { x: 10, y: 0 } });
        world.step(1);
        expect(particle.y).toBeCloseTo(-100);
        expect(particle.has(Collider)).toBe(false);
        expect(plain.x).toBeCloseTo(10);
    });

    it("derives the collider and the mass from the shape", () => {
        const { world } = setup();
        const ball = world.spawn({ shape: { type: "circle", radius: 10 }, body: { density: 0.01 } });
        expect(world.get(ball.index, Collider)).toMatchObject({ kind: 1, radius: 10 });
        expect(ball.mass).toBeCloseTo(Math.PI);
        const box = world.spawn({ shape: { type: "rect", width: 4, height: 6 }, body: { mass: 3 } });
        expect(world.get(box.index, Collider)).toMatchObject({ kind: 2, width: 4, height: 6 });
        expect(world.get(box.index, Body).invMass).toBeCloseTo(1 / 3);
        const wall = world.spawn({ collider: { type: "box", width: 5, height: 5 } });
        expect(wall.bodyType).toBe("static");
        expect(world.get(wall.index, Body).invMass).toBe(0);
        const particle = world.spawn({ shape: { type: "circle", radius: 2 }, body: "dynamic", collider: false });
        expect(particle.has(Collider)).toBe(false);
    });

    it("applies forces for one step, and impulses at once", () => {
        const { world } = setup(0);
        const ball = world.spawn({ body: { mass: 2 } });
        ball.applyForce(20, 0);
        world.step(1);
        expect(ball.vx).toBeCloseTo(10);
        world.step(1);
        expect(ball.vx).toBeCloseTo(10);
        ball.applyImpulse(0, 4);
        expect(ball.vy).toBeCloseTo(2);
    });

    it("changes type and mass through the facade", () => {
        const { world } = setup();
        const box = world.spawn({ shape: { type: "rect", width: 1, height: 1 }, body: { mass: 2 } });
        box.mass = 4;
        expect(world.get(box.index, Body).invMass).toBeCloseTo(0.25);
        box.bodyType = "kinematic";
        expect(world.get(box.index, Body)).toMatchObject({ type: BodyType.Kinematic, invMass: 0 });
        expect(world.spawn().bodyType).toBeNull();
        expect(() => world.spawn().onCollisionStart(() => {})).toThrow("has no Collider");
    });

    it("refuses collision callbacks on an entity without a collider", () => {
        const { world } = setup();

        const onCollisionStart = (): void => {};

        const onCollisionEnd = (): void => {};

        expect(() => world.spawn({ onCollisionStart })).toThrow("need a collider");
        expect(() => world.spawn({ body: "dynamic", onCollisionEnd })).toThrow("need a collider");
        expect(() => world.spawn({ shape: { type: "none" }, onCollisionStart })).toThrow("need a collider");
        const circle = { type: "circle", radius: 2 } as const;
        expect(() => world.spawn({ shape: circle, collider: false, onCollisionStart })).toThrow("need a collider");
        // nothing was created by the calls that threw
        expect(world.count).toBe(0);

        const sensor = world.spawn({ collider: { type: "box", width: 2, height: 2, sensor: true }, onCollisionStart });
        const ball = world.spawn({ shape: circle, onCollisionEnd });
        expect(world.get(sensor.index, Collider).onStart).toBe(onCollisionStart);
        expect(world.get(ball.index, Collider).onEnd).toBe(onCollisionEnd);
    });
});

describe("collisions", () => {
    it("rests a ball on the ground", () => {
        const { world } = setup();
        ground(world);
        const ball = world.spawn({ y: 100, shape: { type: "circle", radius: 10 }, body: { restitution: 0 } });
        run(world, 2);
        expect(ball.y).toBeGreaterThan(19);
        expect(ball.y).toBeLessThan(20.5);
        expect(Math.abs(ball.vy)).toBeLessThan(1);
    });

    it("bounces with restitution", () => {
        const { world } = setup();
        ground(world);
        const ball = world.spawn({ y: 100, shape: { type: "circle", radius: 10 }, body: { restitution: 0.9 } });
        let rose = false;

        for (let i = 0; i < 90; i++) {
            world.step(DT);

            if (ball.vy > 200) {
                rose = true;
            }
        }

        expect(rose).toBe(true);
    });

    it("keeps a tall stack of boxes straight and still", () => {
        const { world } = setup();
        ground(world);
        const boxes: Entity[] = [];

        for (let i = 0; i < 30; i++) {
            boxes.push(
                world.spawn({ y: 25 + i * 31, shape: { type: "rect", width: 30, height: 30 }, body: "dynamic" }),
            );
        }

        run(world, 6);

        boxes.forEach((box, i) => {
            expect(box.x).toBeCloseTo(0, 3);
            expect(Math.abs(box.vy)).toBeLessThan(0.01);
            // soft contacts give way under the load, a little: 0.4 at most a contact under 29 boxes
            const stackedY = 25 + i * 30;
            const maxSink = (i + 1) * 0.4;
            expect(box.y).toBeGreaterThan(stackedY - maxSink);
            expect(box.y).toBeLessThan(stackedY + 0.01);
        });
    });

    it("settles a pile of balls: no oscillation, no sinking", () => {
        const { world } = setup(-400, { bounds: { x: -150, y: 0, width: 300, height: 400 } });
        const rng = new Random(5);
        const balls: Entity[] = [];

        // a loose square lattice: it collapses into a denser packing, then must rest
        for (let i = 0; i < 1500; i++) {
            balls.push(
                world.spawn({
                    x: -147 + (i % 70) * 4.2 + rng.float(-0.2, 0.2),
                    y: 3 + Math.floor(i / 70) * 4.2,
                    shape: { type: "circle", radius: 2 },
                    body: { restitution: 0.2, friction: 0.1 },
                }),
            );
        }

        run(world, 5);
        let energy = 0;
        let top = 0;

        for (const ball of balls) {
            energy += ball.vx ** 2 + ball.vy ** 2;
            top = Math.max(top, ball.y);
        }

        expect(energy / balls.length).toBeLessThan(1);
        // 1500 discs of radius 2 over 300 units: a hexagonal packing is 75 high, a square one 87
        expect(top).toBeGreaterThan(70);
        expect(top).toBeLessThan(92);
    }, 20_000); // 2 s alone; more on a loaded machine (on battery, other runs)

    it("stops a sliding box with friction, not without", () => {
        const { world } = setup();
        ground(world);
        const rough = world.spawn({
            y: 25,
            velocity: { x: 200, y: 0 },
            shape: { type: "rect", width: 30, height: 30 },
            body: { friction: 0.5 },
        });
        const ice = world.spawn({
            x: 500,
            y: 25,
            velocity: { x: 200, y: 0 },
            shape: { type: "rect", width: 30, height: 30 },
            body: { friction: 0 },
        });
        (world.entity(0) as Entity).friction = 0.5;
        run(world, 1);
        expect(Math.abs(rough.vx)).toBeLessThan(1);
        expect(ice.vx).toBeCloseTo(200, 0);
    });

    it("pushes a circle out of a box side", () => {
        const { world } = setup(0);
        world.spawn({ shape: { type: "rect", width: 20, height: 100 }, body: "static" });
        const ball = world.spawn({
            x: 30,
            velocity: { x: -300, y: 0 },
            shape: { type: "circle", radius: 10 },
            body: { restitution: 0 },
        });
        run(world, 0.5);
        expect(ball.x).toBeGreaterThan(19);
        expect(Math.abs(ball.y)).toBeLessThan(1e-6);
    });

    it("filters pairs by layer and mask", () => {
        const { world } = setup();
        world.spawn({
            shape: { type: "rect", width: 200, height: 20 },
            body: "static",
            collider: { type: "box", width: 200, height: 20, layer: 2 },
        });
        const ghost = world.spawn({
            y: 40,
            shape: { type: "circle", radius: 5 },
            body: "dynamic",
            collider: { type: "circle", radius: 5, mask: 1 },
        });
        run(world, 1);
        expect(ghost.y).toBeLessThan(-100);
    });

    it("lets a kinematic body push a dynamic one", () => {
        const { world } = setup(0);
        const pusher = world.spawn({
            velocity: { x: 100, y: 0 },
            shape: { type: "rect", width: 20, height: 20 },
            body: "kinematic",
        });
        const box = world.spawn({ x: 25, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        run(world, 1);
        expect(pusher.x).toBeCloseTo(100);
        expect(pusher.vx).toBe(100);
        expect(box.x).toBeGreaterThan(pusher.x + 19);
    });

    it("keeps the bodies in the bounds, with walls that come back after a clear", () => {
        const { world, physics } = setup(0, { bounds: { x: -100, y: -100, width: 200, height: 200 } });
        const ball = world.spawn({
            velocity: { x: 500, y: 0 },
            shape: { type: "circle", radius: 10 },
            body: { restitution: 1 },
        });
        const point = world.spawn({ velocity: { x: 0, y: -500 }, body: { restitution: 0.5 } });
        run(world, 0.3);
        expect(ball.x).toBeLessThan(91);
        expect(ball.vx).toBeCloseTo(-500, 0);
        expect(point.y).toBeGreaterThanOrEqual(-100);
        expect(point.vy).toBeCloseTo(250, 0);
        expect(world.count).toBe(6); // the four walls
        world.clear();
        world.step(DT);
        expect(world.count).toBe(4);
        physics.bounds = null;
        world.step(DT);
        expect(world.count).toBe(0);
    });

    it("stops fast bodies on thin ones, without sub-steps (speculative contacts)", () => {
        const { world, physics } = setup(0);
        const wall = world.spawn({
            shape: { type: "rect", width: 4, height: 100 },
            body: { type: "static", restitution: 0 },
        });
        const ball = world.spawn({
            x: -30,
            velocity: { x: 3000, y: 0 },
            shape: { type: "circle", radius: 3 },
            body: { restitution: 0 },
        });
        const boxes = world.spawn({
            x: -60,
            y: 30,
            velocity: { x: 4000, y: 0 },
            shape: { type: "rect", width: 6, height: 6 },
            body: { restitution: 0 },
        });
        const starts = vi.fn();
        physics.on("collisionStart", starts);
        run(world, 0.2);
        expect(ball.x).toBeLessThan(-4.5);
        expect(ball.x).toBeGreaterThan(-6);
        expect(boxes.x).toBeLessThan(-4.5);
        expect(starts).toHaveBeenCalledTimes(2);
        expect(starts.mock.calls.map(([a, b]) => [a, b])).toContainEqual([wall, ball]);
    });

    it("finds the same contacts as a brute force search", () => {
        const { world, physics } = setup(0, { substeps: 1 });
        const rng = new Random(3);
        const balls: [number, number, number][] = [];

        for (let i = 0; i < 400; i++) {
            // one ball in 50 is a big one
            const maxRadius = i % 50 === 0 ? 60 : 12;
            const ball: [number, number, number] = [
                rng.float(-300, 300),
                rng.float(-300, 300),
                rng.float(2, maxRadius),
            ];
            balls.push(ball);
            world.spawn({ x: ball[0], y: ball[1], shape: { type: "circle", radius: ball[2] }, body: "dynamic" });
        }

        ground(world, 0, 5000);
        // touching: 0.01 apart at most
        let expected = 0;

        for (let i = 0; i < balls.length; i++) {
            const [x, y, r] = balls[i] as [number, number, number];

            if (Math.abs(y) <= r + 10.01) {
                expected++; // against the ground
            }

            for (let j = i + 1; j < balls.length; j++) {
                const [x2, y2, r2] = balls[j] as [number, number, number];

                if (Math.hypot(x2 - x, y2 - y) <= r + r2 + 0.01) {
                    expected++;
                }
            }
        }

        world.step(DT);
        expect(physics.stats.contacts).toBe(expected);
        expect(physics.stats.colliders).toBe(401);
    });
});

describe("rotation", () => {
    it("tips a box over an edge, and keeps a locked one on it", () => {
        const { world } = setup();
        // a ledge from -200 to 0, boxes with their center of mass 5 past each edge
        world.spawn({ x: -100, y: 0, shape: { type: "rect", width: 200, height: 20 }, body: "static" });
        const box = world.spawn({ x: 5, y: 25, shape: { type: "rect", width: 30, height: 30 }, body: "dynamic" });
        const locked = world.spawn({
            x: -205,
            y: 25,
            shape: { type: "rect", width: 30, height: 30 },
            body: { lockRotation: true },
        });
        run(world, 2);
        // it turned clockwise round the edge, then fell
        expect(box.rotation).toBeLessThan(-0.5);
        expect(box.y).toBeLessThan(0);
        // the same overhang, locked: it stays upright, on the ledge
        expect(locked.rotation).toBe(0);
        expect(locked.angularVelocity).toBe(0);
        expect(locked.y).toBeGreaterThan(24.5);
    });

    it("rolls a wheel without slipping: v = -ωr", () => {
        const { world } = setup();
        ground(world);
        const wheel = world.spawn({
            y: 30,
            velocity: { x: 100, y: 0 },
            shape: { type: "circle", radius: 20 },
            body: { friction: 0.8 },
        });
        run(world, 1);
        expect(wheel.vx).toBeGreaterThan(50);
        // clockwise in a Y-up world
        const slip = wheel.vx + wheel.angularVelocity * 20;
        expect(slip).toBeCloseTo(0, 1);
        expect(wheel.rotation).toBeLessThan(-2);
    });

    it("turns a body pushed away from its center of mass", () => {
        const { world } = setup(0);
        const box = world.spawn({ x: 10, y: 20, shape: { type: "rect", width: 4, height: 2 }, body: { mass: 3 } });
        const inertia = (3 * (4 * 4 + 2 * 2)) / 12;
        expect(box.inertia).toBeCloseTo(inertia);
        // 6 upwards on the right edge, 2 from the center: anticlockwise
        const spin = (2 * 6) / inertia;
        box.applyImpulse(0, 6, { x: 12, y: 20 });
        expect(box.vy).toBeCloseTo(2);
        expect(box.angularVelocity).toBeCloseTo(spin);
        box.applyAngularImpulse(-inertia);
        expect(box.angularVelocity).toBeCloseTo(spin - 1);
        box.angularVelocity = 0;
        // 1 rad/s after one step of 1/60 s
        const torque = inertia * 60;
        box.applyTorque(torque);
        world.step(DT);
        expect(box.angularVelocity).toBeCloseTo(1);
        world.step(DT);
        expect(box.angularVelocity).toBeCloseTo(1);
        box.lockRotation = true;
        box.applyImpulse(0, 6, { x: 12, y: 20 });
        expect(box.angularVelocity).toBe(0);
    });

    it("keeps the angular momentum of bodies in free flight", () => {
        const { world } = setup(0);
        const bodies = [
            world.spawn({
                x: -50,
                velocity: { x: 30, y: 10 },
                angularVelocity: 2,
                shape: { type: "rect", width: 10, height: 20 },
                body: "dynamic",
            }),
            world.spawn({
                x: 80,
                y: 40,
                velocity: { x: -5, y: 0 },
                angularVelocity: -7,
                shape: { type: "circle", radius: 6 },
                body: "dynamic",
            }),
        ];

        function momentum(): number {
            let total = 0;

            for (const body of bodies) {
                total += body.inertia * body.angularVelocity + body.mass * (body.x * body.vy - body.y * body.vx);
            }

            return total;
        }

        const before = momentum();
        run(world, 2);
        expect(momentum()).toBeCloseTo(before, 6);
        expect(bodies[0]?.rotation).toBeCloseTo(4, 6);
        expect(bodies[1]?.angularVelocity).toBe(-7);
    });

    it("collides with turned boxes as they are drawn", () => {
        const { world, physics } = setup();
        // a ramp rising to the right, and a box turned by its collider
        const slope = 0.4;
        world.spawn({ rotation: slope, shape: { type: "rect", width: 400, height: 10 }, body: "static" });
        const ball = world.spawn({ x: 50, y: 60, shape: { type: "circle", radius: 5 }, body: { friction: 0 } });
        const post = world.spawn({ x: 300, collider: { type: "box", width: 10, height: 100, angle: Math.PI / 2 } });
        const crate = world.spawn({
            x: 300,
            y: 30,
            shape: { type: "rect", width: 20, height: 20 },
            body: "dynamic",
        });
        run(world, 1);
        // the ball slid down the ramp, on its surface: 5 + 5 from its middle line
        expect(ball.vx).toBeLessThan(-20);
        const distance = ball.y * Math.cos(slope) - ball.x * Math.sin(slope);
        expect(distance).toBeGreaterThan(9.5);
        expect(distance).toBeLessThan(10.2);
        // the post lies flat, 10 high: the crate rests on it
        expect(crate.y).toBeGreaterThan(14.5);
        expect(crate.y).toBeLessThan(15.2);
        expect(Math.abs(crate.rotation)).toBeLessThan(1e-3);
        expect(physics.contactsOf(crate)[0]?.other).toBe(post);
    });

    it("gives two points to a box flat on another", () => {
        const { world, physics } = setup();
        ground(world);
        const onStart = vi.fn();
        world.spawn({
            y: 25,
            shape: { type: "rect", width: 30, height: 30 },
            body: "dynamic",
            onCollisionStart: onStart,
        });
        world.step(DT);
        let points = 0;

        physics.forEachContact((contact: { pointCount: number }) => {
            points += contact.pointCount;
        });

        expect(points).toBe(2);
        const contact = onStart.mock.calls[0]?.[1] as Contact;
        const corners = contact.points.map((p: { x: number }) => Math.abs(p.x));
        expect(corners).toEqual([15, 15]);
    });
});

describe("events and queries", () => {
    it("reports start and end, with the normal from each side", () => {
        const { world, physics } = setup(0);
        const coin = world.spawn({
            shape: { type: "circle", radius: 10 },
            collider: { type: "circle", radius: 10, sensor: true },
        });
        const starts: string[] = [];
        const onStart = vi.fn();
        const onEnd = vi.fn();
        physics.on("collisionStart", (a, b, contact) => starts.push(`${a.index}-${b.index} ${contact.normal.x}`));
        const player = world.spawn({
            x: -30,
            velocity: { x: 200, y: 0 },
            shape: { type: "circle", radius: 5 },
            body: "dynamic",
            onCollisionStart: onStart,
            onCollisionEnd: onEnd,
        });
        run(world, 0.5);
        expect(starts).toEqual([`${coin.index}-${player.index} -1`]); // from a (the coin) to b
        expect(onStart).toHaveBeenCalledTimes(1);
        expect(onStart.mock.calls[0]?.[0]).toBe(coin);
        expect(onStart.mock.calls[0]?.[1].normal).toEqual({ x: 1, y: 0 }); // from the player to the coin
        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(player.vx).toBe(200); // a sensor does not block
    });

    it("lets a collision callback destroy an entity", () => {
        const { world } = setup(0);
        const coin = world.spawn({
            shape: { type: "circle", radius: 10 },
            collider: { type: "circle", radius: 10, sensor: true },
        });
        coin.onCollisionStart(() => coin.destroy());
        world.spawn({ shape: { type: "circle", radius: 5 }, body: "dynamic" });
        world.step(DT);
        expect(coin.alive).toBe(false);
    });

    it("gives the contacts of an entity and the entities at a point", () => {
        const { world, physics } = setup();
        const floor = ground(world);
        const ball = world.spawn({ y: 19, shape: { type: "circle", radius: 10 }, body: "dynamic" });
        world.step(DT);
        const [contact] = physics.contactsOf(ball);
        expect(contact?.other).toBe(floor);
        expect(contact?.normalY).toBe(-1);
        expect(physics.contactsOf(floor)[0]?.normalY).toBe(1);
        expect(physics.entitiesAt(0, 20)).toEqual([ball]);
        expect(physics.entitiesAt(500, 0)).toEqual([floor]);
        expect(physics.entitiesAt(0, 200)).toEqual([]);
    });

    it("stops when destroyed", () => {
        const { world, physics } = setup(-100);
        const ball = world.spawn({ body: "dynamic" });
        physics.destroy();
        world.step(1);
        expect(ball.y).toBe(0);
    });
});

describe("debug", () => {
    it("adds its lines and overlays to the world", () => {
        const { world, physics } = setup();
        ground(world);
        world.spawn({ y: 19, shape: { type: "circle", radius: 10 }, body: "dynamic" });
        world.step(DT);
        expect(world.debugInfo()).toEqual([
            "world: 2 entities",
            `physics: 1 contacts · ${physics.stats.time.toFixed(2)} ms`,
            "sleep: 0 asleep · 1 islands",
        ]);
        (fakeCtx as Record<string, unknown>).globalAlpha = 1;
        const g = createGraphics();
        physics.debug.velocities = true;
        const log = record(() => world.debugDraw(g, new Camera()));
        expect(log.filter(([n]) => n === "arc").length).toBe(2); // ball + contact point
        expect(log.filter(([n]) => n === "rect").length).toBe(1);
        expect(g.stackDepth).toBe(0);
        expect(world.fields(Transform)).toBeDefined();
    });
});
