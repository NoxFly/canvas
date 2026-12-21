/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import { createPhysics, type Physics } from "../../src/physics/index";
import {
    Body,
    Ccd,
    ContactHooks,
    type ContactModifier,
    colliderOutline,
    createWorld,
    type Entity,
    type World,
} from "../../src/world/index";

const DT = 1 / 60;

type CcdName = "off" | "static" | "all";

interface PhysicsSetup {
    world: World;
    physics: Physics;
}

function setup(gravity = 0): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: gravity } });
    return { world, physics };
}

/** A static wall of `thickness` along the y axis, at x = 0. */
function wall(world: World, thickness: number): Entity {
    return world.spawn({ body: "static", collider: { type: "box", width: thickness, height: 800 } });
}

/** The x of a body's center of mass. */
function centerX(world: World, e: Entity): number {
    const b = world.fields(Body);
    const cx = b.centerX[e.index] as number;
    const cy = b.centerY[e.index] as number;
    return e.x + cx * Math.cos(e.rotation) - cy * Math.sin(e.rotation);
}

/** The farthest x the collider of `e` reaches. */
function farthestX(world: World, e: Entity): number {
    const outline = colliderOutline(world, e.index);
    let most = Number.NEGATIVE_INFINITY;

    for (let p = 0; p < outline.count; p++) {
        most = Math.max(most, (outline.points[p * 2] as number) + outline.radius);
    }

    return most;
}

/** A thin bar thrown at the wall at x = 0 from x = -200, spinning; whether its center of mass ever got past it. */
function throwBar(ccd: CcdName, random: Random, shape: "box" | "segment" | "chain"): boolean {
    const vx = random.float(300, 8000);
    const vy = random.float(-500, 500);
    const spin = random.float(-80, 80);
    const rotation = random.float(0, Math.PI);
    const length = random.float(10, 160);
    const thickness = random.float(1, 6);
    const { world } = setup(-980);

    if (shape === "box") {
        wall(world, thickness);
    } else if (shape === "segment") {
        world.spawn({ body: "static", collider: { type: "segment", a: { x: 0, y: -400 }, b: { x: 0, y: 400 } } });
    } else {
        // solid on the left of the way: facing -x
        world.spawn({
            body: "static",
            collider: {
                type: "chain",
                points: [
                    { x: 0, y: -400 },
                    { x: 0, y: 400 },
                ],
            },
        });
    }

    const velocity = { x: vx, y: vy };
    const collider = { type: "box" as const, width: length, height: 3 };
    const bar = world.spawn({ x: -200, rotation, velocity, body: { ccd, restitution: 0.3 }, collider });
    bar.angularVelocity = spin;

    for (let i = 0; i < 60; i++) {
        world.step(DT);

        if (centerX(world, bar) > 0) {
            return true;
        }
    }

    return false;
}

/** A thin dynamic bar 140 long pinned at its middle (the origin), and a small projectile shot at it from the left. */
function shootAtBar(ccd: CcdName): boolean {
    const { world } = setup();
    const bar = world.spawn({
        rotation: Math.PI / 2 - 0.71,
        body: { restitution: 0, density: 1 },
        collider: { type: "box", width: 140, height: 1.5 },
    });
    world.spawn({ joint: { type: "revolute", a: null, b: bar, anchor: { x: 0, y: 0 } } });
    bar.angularVelocity = 8.6;
    const velocity = { x: 6100, y: 0 };
    const collider = { type: "circle" as const, radius: 1.25 };
    const projectile = world.spawn({ x: -300, y: -40, velocity, body: { ccd, restitution: 0 }, collider });

    for (let i = 0; i < 20; i++) {
        world.step(DT);

        if (projectile.x > 10) {
            return true;
        }
    }

    return false;
}

/**
 * A thin paddle 160 long spinning at 5 rad/s on a motor, pinned at the origin, and 4 balls a second shot across it at
 * 4500 px/s, for 20 s; how many went through it: from one side of its line to the other, within its length.
 */
function shootAtPaddle(ccd: CcdName): number {
    const { world } = setup(-600);
    const half = 80;
    const collider = { type: "box" as const, width: 2 * half, height: 4 };
    const paddle = world.spawn({ body: { density: 0.004 }, collider });
    const motor = { speed: 5, maxForce: 5e7 };
    world.spawn({ joint: { type: "revolute", a: null, b: paddle, anchor: { x: 0, y: 0 }, motor } });
    const balls: Entity[] = [];
    const sides: number[] = [];
    const alongs: number[] = [];
    let through = 0;

    for (let i = 0; i < 1200; i++) {
        if (i % 15 === 0) {
            const y = ((i * 37) % 120) - 60;
            const ball = { type: "circle" as const, radius: 4, layer: 2, mask: 1 };
            balls.push(world.spawn({ x: -170, y, velocity: { x: 4500, y: 0 }, body: { ccd }, collider: ball }));
        }

        for (let k = 0; k < balls.length; k++) {
            const ball = balls[k] as Entity;
            sides[k] = Math.cos(paddle.rotation) * ball.y - Math.sin(paddle.rotation) * ball.x;
            alongs[k] = Math.cos(paddle.rotation) * ball.x + Math.sin(paddle.rotation) * ball.y;
        }

        world.step(DT);

        for (let k = 0; k < balls.length; k++) {
            const ball = balls[k] as Entity;
            const side = Math.cos(paddle.rotation) * ball.y - Math.sin(paddle.rotation) * ball.x;
            const along = Math.cos(paddle.rotation) * ball.x + Math.sin(paddle.rotation) * ball.y;
            const inside = Math.abs(along) < half - 6 && Math.abs(alongs[k] as number) < half - 6;

            if (inside && Math.sign(side) !== Math.sign(sides[k] as number)) {
                through++;
            }
        }
    }

    return through;
}

describe("continuous collision detection", () => {
    it("announces it, Body.ccd is Ccd.Static by default, body: { ccd } and entity.ccd set it", () => {
        const { world, physics } = setup();
        const plain = world.spawn({ body: {}, collider: { type: "circle", radius: 2 } });
        const bullet = world.spawn({ body: { ccd: "all" }, collider: { type: "circle", radius: 2 } });
        const free = world.spawn({ body: { ccd: "off" }, collider: { type: "circle", radius: 2 } });
        const none = world.spawn({ x: 50 });
        const b = world.fields(Body);

        expect(physics.features.ccd).toBe(true);
        expect(b.ccd[plain.index]).toBe(Ccd.Static);
        expect(b.ccd[bullet.index]).toBe(Ccd.All);
        expect(b.ccd[free.index]).toBe(Ccd.Off);
        expect([plain.ccd, bullet.ccd, free.ccd, none.ccd]).toEqual(["static", "all", "off", null]);

        plain.ccd = "all";
        world.setBody(free.index, { ccd: "static" });

        expect(b.ccd[plain.index]).toBe(Ccd.All);
        expect(free.ccd).toBe("static");
    });

    it("stops a thin bar that spins and flies fast at a thin wall, which goes through without it", () => {
        const random = new Random(11);
        const replay = new Random(11);
        let through = 0;
        let throughOff = 0;

        for (let n = 0; n < 60; n++) {
            throughOff += throwBar("off", random, "box") ? 1 : 0;
            through += throwBar("static", replay, "box") ? 1 : 0;
        }

        expect(throughOff).toBeGreaterThan(0);
        expect(through).toBe(0);
    });

    it("stops it at a segment and at a chain from its solid side", () => {
        for (const shape of ["segment", "chain"] as const) {
            const random = new Random(5);
            let through = 0;

            for (let n = 0; n < 60; n++) {
                through += throwBar("static", random, shape) ? 1 : 0;
            }

            expect(through, shape).toBe(0);
        }
    });

    it("rewinds a bar spinning fast next to a thin wall, which stays out of it", () => {
        const { world, physics } = setup();
        wall(world, 2);
        const collider = { type: "box" as const, width: 160, height: 4 };
        const bar = world.spawn({ x: -70, rotation: Math.PI / 2, body: { restitution: 0 }, collider });
        bar.angularVelocity = 80;
        let rewound = 0;
        let farthest = Number.NEGATIVE_INFINITY;

        for (let i = 0; i < 30; i++) {
            world.step(DT);
            rewound += physics.stats.rewound;
            farthest = Math.max(farthest, farthestX(world, bar));
        }

        // the wall's face is at x = -1
        expect(rewound).toBeGreaterThan(0);
        expect(farthest).toBeLessThan(-0.5);
    });

    it("lets a projectile (ccd: 'all') hit a thin dynamic bar that turns, which a fast body goes through", () => {
        expect(shootAtBar("static")).toBe(true);
        expect(shootAtBar("all")).toBe(false);
    });

    it("keeps projectiles (ccd: all) from going through a thin paddle that spins, which fast bodies go through", () => {
        expect(shootAtPaddle("static")).toBeGreaterThan(0);
        expect(shootAtPaddle("all")).toBe(0);
    });

    it("never stops a fast body against what it may not meet", () => {
        const { world, physics } = setup();
        // a sensor, a wall on another layer, a wall filtered out by the hooks
        world.spawn({ x: 100, body: "static", collider: { type: "box", width: 2, height: 400, sensor: true } });
        world.spawn({ x: 200, body: "static", collider: { type: "box", width: 2, height: 400, layer: 2 } });
        const gate = world.spawn({
            x: 300,
            body: "static",
            collider: { type: "box", width: 2, height: 400, hooks: ContactHooks.Filter },
        });
        physics.hooks.filterPair = (a: number, b: number): boolean => a !== gate.index && b !== gate.index;
        const collider = { type: "circle" as const, radius: 2, mask: 1 };
        const ball = world.spawn({ velocity: { x: 9000, y: 0 }, body: {}, collider });
        let fast = 0;

        for (let i = 0; i < 4; i++) {
            world.step(DT);
            fast += physics.stats.continuous;
        }

        expect(fast).toBe(4);
        expect(physics.stats.rewound).toBe(0);
        expect(ball.x).toBeGreaterThan(500);
    });

    it("lets a body through a contact that preSolve leaves out", () => {
        const { world, physics } = setup();
        world.spawn({
            x: 30,
            body: "static",
            collider: { type: "box", width: 2, height: 400, hooks: ContactHooks.Modify },
        });
        physics.hooks.preSolve = (contact: ContactModifier): void => {
            contact.enabled = false;
        };
        const ball = world.spawn({ velocity: { x: 6000, y: 0 }, body: {}, collider: { type: "circle", radius: 2 } });
        world.step(DT);
        world.step(DT);

        expect(ball.x).toBeGreaterThan(150);
    });

    it("costs nothing for slow bodies: none is swept", () => {
        const { world, physics } = setup(-980);
        world.spawn({ y: -10, body: "static", collider: { type: "box", width: 2000, height: 20 } });

        for (let i = 0; i < 40; i++) {
            const collider = { type: "circle" as const, radius: 8 };
            world.spawn({ x: -400 + i * 20, y: 8, body: {}, collider });
        }

        let fast = 0;

        for (let i = 0; i < 120; i++) {
            world.step(DT);
            fast += physics.stats.continuous;
        }

        expect(fast).toBe(0);
        expect(physics.stats.rewound).toBe(0);
    });

    it("sweeps a body pushed fast by the solver toward a wall it was not heading to", () => {
        const { world } = setup();
        wall(world, 2);
        // a light ball at rest next to the wall, hit by a heavy fast one
        const collider = { type: "circle" as const, radius: 3 };
        const light = world.spawn({ x: -20, body: { restitution: 1, density: 0.0001 }, collider });
        const heavy = { type: "circle" as const, radius: 6 };
        world.spawn({ x: -60, velocity: { x: 3000, y: 0 }, body: { restitution: 1, density: 1 }, collider: heavy });
        let farthest = Number.NEGATIVE_INFINITY;

        for (let i = 0; i < 30; i++) {
            world.step(DT);
            farthest = Math.max(farthest, light.x);
        }

        // its center stays on the near side of the wall, at x = 0 (without the sweep, it gets past it)
        expect(farthest).toBeLessThan(0);
    });
});

describe("continuous collision detection and OneWay", () => {
    /** A one-way segment at y = 0, solid side up. */
    function plank(world: World): Entity {
        const a = { x: -300, y: 0 };
        const b = { x: 300, y: 0 };
        return world.spawn({ body: "static", collider: { type: "segment", a, b, oneWay: true } });
    }

    /** A thin bar thrown fast and spinning at the plank, from above (down) or from below (up); where it ends. */
    function throwAtPlank(ccd: CcdName, random: Random, down: boolean): number {
        const sign = down ? -1 : 1;
        const velocity = { x: random.float(-500, 500), y: sign * random.float(300, 8000) };
        const spin = random.float(-80, 80);
        const rotation = random.float(0, Math.PI);
        const collider = { type: "box" as const, width: random.float(10, 160), height: 3 };
        const { world } = setup();
        plank(world);
        const bar = world.spawn({ y: -sign * 200, rotation, velocity, body: { ccd, restitution: 0.3 }, collider });
        bar.angularVelocity = spin;
        let farthest = -sign * 200;

        for (let i = 0; i < 60; i++) {
            world.step(DT);
            farthest = down ? Math.min(farthest, bar.y) : Math.max(farthest, bar.y);
        }

        return farthest;
    }

    it("stops a thin bar thrown fast and spinning down at a OneWay, which goes through without it", () => {
        const random = new Random(23);
        const replay = new Random(23);
        let through = 0;
        let throughOff = 0;

        for (let n = 0; n < 60; n++) {
            throughOff += throwAtPlank("off", random, true) < 0 ? 1 : 0;
            through += throwAtPlank("static", replay, true) < 0 ? 1 : 0;
        }

        expect(throughOff).toBeGreaterThan(0);
        expect(through).toBe(0);
    });

    it("lets every bar thrown up through a OneWay from below go through", () => {
        const random = new Random(29);
        let stopped = 0;

        for (let n = 0; n < 60; n++) {
            stopped += throwAtPlank("all", random, false) < 100 ? 1 : 0;
        }

        expect(stopped).toBe(0);
    });

    it("lets a body dropping through (dropThrough) go down through a OneWay, however fast", () => {
        const { world } = setup();
        plank(world);
        const collider = { type: "circle" as const, radius: 2 };
        const ball = world.spawn({ y: 100, velocity: { x: 0, y: -8000 }, body: { ccd: "all" }, collider });
        ball.dropThrough(0.5);
        world.step(DT);
        world.step(DT);

        expect(ball.y).toBeLessThan(-100);
    });
});
