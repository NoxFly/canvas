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
import { Collider, ColliderKind, createWorld, type Entity, type World } from "../../src/world/index";

const DT = 1 / 60;

interface PhysicsSetup {
    world: World;
    physics: Physics;
}

interface Point {
    x: number;
    y: number;
}

function setup(gravity = -1000): PhysicsSetup {
    const world = createWorld();
    const physics = createPhysics(world, { gravity: { x: 0, y: gravity } });
    return { world, physics };
}

function run(world: World, steps: number): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
    }
}

/** A flat ground from `from` to `to` at y = 0, cut every `step` units. */
function flat(from: number, to: number, step: number): Point[] {
    const points: Point[] = [];

    for (let x = from; x <= to; x += step) {
        points.push({ x, y: 0 });
    }

    return points;
}

/** A 20 × 20 crate without friction or bounce, sliding at `vx`. */
function crate(world: World, x: number, y: number, vx: number): Entity {
    const velocity = { x: vx, y: 0 };
    const collider = { type: "box" as const, width: 20, height: 20 };
    return world.spawn({ x, y, velocity, body: { friction: 0, restitution: 0 }, collider });
}

describe("chain colliders", () => {
    it("lets a crate slide from segment to segment without losing speed or jumping (1000 steps)", () => {
        const { world } = setup();
        world.spawn({
            body: { type: "static", friction: 0 },
            collider: { type: "chain", points: flat(-2000, 2000, 50) },
        });
        const slider = crate(world, -1900, 10, 200);
        let lowest = Infinity;
        let highest = -Infinity;

        for (let i = 0; i < 1000; i++) {
            world.step(DT);
            lowest = Math.min(lowest, slider.vx);
            highest = Math.max(highest, Math.abs(slider.vy));
        }

        expect(lowest).toBeGreaterThan(199.9);
        expect(highest).toBeLessThan(1);
        expect(slider.y).toBeCloseTo(10, 1);
        expect(slider.rotation).toBeCloseTo(0, 3);
    });

    it("catches on the joints of separate segments, where the chain does not", () => {
        const { world } = setup();

        flat(-2000, 1950, 50).forEach((point: Point) => {
            const ends = { a: { x: 0, y: 0 }, b: { x: 50, y: 0 } };
            world.spawn({ x: point.x, body: { type: "static", friction: 0 }, collider: { type: "segment", ...ends } });
        });

        const slider = crate(world, -1900, 10, 200);
        let lowest = Infinity;

        for (let i = 0; i < 1000; i++) {
            world.step(DT);
            lowest = Math.min(lowest, slider.vx);
        }

        expect(lowest).toBeLessThan(199);
    });

    it("keeps a crate on a slope whose angle changes, without a jump", () => {
        const { world, physics } = setup();
        const points = [
            { x: -600, y: 300 },
            { x: -400, y: 180 },
            { x: -200, y: 90 },
            { x: 0, y: 30 },
            { x: 200, y: 0 },
            { x: 20000, y: 0 },
        ];
        world.spawn({ body: { type: "static", friction: 0 }, collider: { type: "chain", points } });
        const slider = crate(world, -560, 290, 0);
        run(world, 10);
        let lastSpeed = Math.hypot(slider.vx, slider.vy);
        let worstLoss = 0;
        let airborne = 0;

        for (let i = 0; i < 1000; i++) {
            world.step(DT);
            const speed = Math.hypot(slider.vx, slider.vy);
            worstLoss = Math.max(worstLoss, lastSpeed - speed);
            lastSpeed = speed;

            if (physics.contactsOf(slider).length === 0) {
                airborne++;
            }
        }

        // a bend loses the part of the speed across the new slope, never more
        expect(worstLoss).toBeLessThan(lastSpeed * 0.1);
        expect(airborne).toBe(0);
        expect(slider.y).toBeCloseTo(10, 0);
    });

    it("lets a crate fall off a convex corner normally", () => {
        const { world } = setup();
        const points = [
            { x: -300, y: 0 },
            { x: 0, y: 0 },
            { x: 0, y: -300 },
        ];
        world.spawn({ body: { type: "static", friction: 0 }, collider: { type: "chain", points } });
        const slider = crate(world, -100, 10, 200);
        run(world, 60);
        expect(slider.x).toBeGreaterThan(90);
        expect(slider.vx).toBeCloseTo(200, 0);
        expect(slider.y).toBeLessThan(-50);
    });

    it("lets bodies through from behind, and holds them in front", () => {
        const { world } = setup(0);
        world.spawn({
            body: { type: "static", restitution: 0 },
            collider: { type: "chain", points: flat(-200, 200, 100) },
        });
        const rising = crate(world, -50, -50, 0);
        rising.vy = 300;
        const falling = crate(world, 50, 50, 0);
        falling.vy = -300;
        run(world, 30);
        expect(rising.y).toBeGreaterThan(50);
        expect(falling.y).toBeCloseTo(10, 0);
    });

    it("closes a loop: solid all around the outside, open from the inside", () => {
        const { world } = setup();
        // clockwise around the solid square
        const points = [
            { x: -100, y: -100 },
            { x: -100, y: 100 },
            { x: 100, y: 100 },
            { x: 100, y: -100 },
        ];
        world.spawn({ body: "static", collider: { type: "chain", points, loop: true } });
        const above = crate(world, 0, 150, 0);
        const inside = crate(world, 0, 0, 0);
        const side = crate(world, 150, -50, -300);
        side.gravityScale = 0;
        run(world, 60);
        expect(above.y).toBeCloseTo(110, 0);
        expect(inside.y).toBeLessThan(-150);
        expect(side.x).toBeGreaterThanOrEqual(109);
    });

    it("fires one collisionStart for a crate that slides over many segments, and no collisionEnd", () => {
        const { world, physics } = setup();
        world.spawn({
            body: { type: "static", friction: 0 },
            collider: { type: "chain", points: flat(-1000, 1000, 40) },
        });
        const events: string[] = [];

        physics.on("collisionStart", () => {
            events.push("start");
        });

        physics.on("collisionEnd", () => {
            events.push("end");
        });

        crate(world, -900, 12, 300);
        run(world, 300);
        expect(events).toEqual(["start"]);
        expect(physics.stats.colliders).toBe(2);
    });

    it("answers the queries segment by segment, one-sided for rays", () => {
        const { world, physics } = setup(0);
        const ground = world.spawn({ body: "static", collider: { type: "chain", points: flat(-200, 200, 100) } });
        world.step(DT);
        expect(physics.raycast({ x: 30, y: 50 }, { x: 30, y: -50 })?.entity.index).toBe(ground.index);
        expect(physics.raycast({ x: 30, y: -50 }, { x: 30, y: 50 })).toBeNull();
        expect(physics.overlap({ type: "circle", radius: 5 }, { x: 150, y: 2 })).toHaveLength(1);
        expect(physics.overlap({ type: "circle", radius: 5 }, { x: 150, y: 20 })).toHaveLength(0);
        const cast = physics.shapeCast({ type: "circle", radius: 5 }, { x: -150, y: 50 }, { x: -150, y: -50 });
        expect(cast?.fraction).toBeCloseTo(0.45, 2);
    });

    it("is saved with its points and its loop", () => {
        const { world } = setup();
        const points = [
            { x: 0, y: 0 },
            { x: 0, y: 50 },
            { x: 50, y: 50 },
        ];
        world.spawn({ x: 10, body: "static", collider: { type: "chain", points, loop: true } });
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const next = setup();
        const { entities } = loadWorld(next.world, data);
        const chain = entities.find((e: Entity) => next.world.has(e.index, Collider)) as Entity;
        const c = next.world.fields(Collider);
        expect(c.kind[chain.index]).toBe(ColliderKind.Chain);
        expect(c.loop[chain.index]).toBe(1);
        expect(Array.from(c.points[chain.index] ?? [])).toEqual([0, 0, 0, 50, 50, 50]);
    });

    it("needs distinct points: 2 for a chain, 3 for a loop", () => {
        const { world } = setup();
        const same = [
            { x: 0, y: 0 },
            { x: 0, y: 0 },
        ];
        expect(() => world.spawn({ body: "static", collider: { type: "chain", points: same } })).toThrow(/2 distinct/);
        const closed = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 0 },
        ];
        const spec = { type: "chain" as const, points: closed, loop: true };
        expect(() => world.spawn({ body: "static", collider: spec })).toThrow(/3 distinct/);
    });

    it("keeps the colliders after a long chain: each one its record", () => {
        const { world } = setup();
        // a chain of 120 segments first, then more colliders than the records it left room for
        world.spawn({ body: "static", collider: { type: "chain", points: flat(-2400, 2400, 40) } });

        for (let i = 0; i < 20; i++) {
            world.spawn({ x: 1000 + i * 20, y: -5, body: "static", collider: { type: "box", width: 19, height: 10 } });
        }

        const ball = world.spawn({ y: 50, body: "dynamic", collider: { type: "circle", radius: 20 } });
        run(world, 60);
        expect(ball.y).toBeCloseTo(20, 0);
    });
});
