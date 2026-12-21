/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Rect } from "../../src/core/geometry/rect";
import { createPathfinding, PathAgent } from "../../src/pathfinding/index";
import { createPhysics } from "../../src/physics/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    arrive,
    avoidObstacles,
    createSteering,
    drawSteering,
    flock,
    followPath,
    Steering,
    type SteeringBehavior,
    SteeringHelper,
    seek,
    stayWithin,
    wander,
} from "../../src/steering/index";
import { createWorld, type Entity, Velocity, type World } from "../../src/world/index";
import { createGraphics, record } from "../helpers/env";

const DT = 1 / 60;

function run(world: World, steps: number, each?: () => void): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
        each?.();
    }
}

describe("createSteering", () => {
    it("writes Velocity, never faster than maxSpeed, and moves an entity without a body", () => {
        const world = createWorld();
        createSteering(world);
        const target = { x: 300, y: 0 };
        const boid = world
            .spawn({ x: 0, y: 0 })
            .add(Steering, { maxSpeed: 90, maxForce: 400, behaviors: [seek(target)] });
        world.step(DT);
        expect(world.has(boid.index, Velocity)).toBe(true);
        expect(boid.vx).toBeGreaterThan(0);
        expect(boid.vy).toBeCloseTo(0, 9);

        run(world, 60, () => {
            expect(Math.hypot(boid.vx, boid.vy)).toBeLessThanOrEqual(90 + 1e-9);
        });

        expect(boid.x).toBeGreaterThan(60);
    });

    it("turns the entity toward its velocity, turnRate at most", () => {
        const world = createWorld();
        createSteering(world);
        const boid = world
            .spawn({ x: 0, y: 0 })
            .add(Steering, { maxSpeed: 50, maxForce: 1000, turnRate: 1, behaviors: [seek({ x: 0, y: 10_000 })] });
        world.step(DT);
        expect(boid.rotation).toBeCloseTo(1 / 60, 9);
        run(world, 200);
        expect(boid.rotation).toBeCloseTo(Math.PI / 2, 6);
    });

    it("turns a body that turns by its angular velocity, the engine turning it", () => {
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: 0 } });
        createSteering(world);
        const boid = world
            .spawn({ x: 0, y: 0, collider: { type: "circle", radius: 5 }, body: "dynamic" })
            .add(Steering, { maxSpeed: 50, maxForce: 1000, turnRate: 2, behaviors: [seek({ x: 0, y: 100 })] });
        world.step(DT);
        expect(boid.angularVelocity).toBeCloseTo(2, 6);
        run(world, 120);
        expect(boid.rotation).toBeCloseTo(Math.PI / 2, 2);
    });

    it("leaves a dynamic body to the physics: a wall stops it", () => {
        const world = createWorld();
        createPhysics(world, { gravity: { x: 0, y: 0 } });
        createSteering(world);
        world.spawn({ x: 50, y: 0, shape: { type: "rect", width: 10, height: 400 }, body: "static" });
        const boid = world
            .spawn({
                x: 0,
                y: 0,
                collider: { type: "circle", radius: 5 },
                body: { type: "dynamic", lockRotation: true },
            })
            .add(Steering, { maxSpeed: 120, maxForce: 600, behaviors: [seek({ x: 200, y: 0 })] });

        run(world, 180, () => {
            expect(boid.x).toBeLessThan(45 + 0.5);
        });

        expect(boid.x).toBeGreaterThan(38);
    });

    it("steers around the colliders of the World without touching them", () => {
        const world = createWorld();
        createSteering(world);
        world.spawn({ x: 0, y: 2, collider: { type: "circle", radius: 30 }, body: "static" });
        world.spawn({
            x: 0,
            y: 120,
            rotation: 0.4,
            collider: { type: "box", width: 30, height: 60 },
            body: "static",
        });
        const boid = world.spawn({ x: -150, y: 0 }).add(Steering, {
            maxSpeed: 80,
            maxForce: 300,
            radius: 6,
            combine: "priority",
            behaviors: [avoidObstacles(), arrive({ x: 150, y: 0 })],
        });
        let closest = Number.POSITIVE_INFINITY;

        run(world, 600, () => {
            closest = Math.min(closest, Math.hypot(boid.x, boid.y - 2) - 30);
        });

        // it may brush the rock, never sink into it
        expect(closest).toBeGreaterThan(6 * 0.75);
        expect(Math.hypot(boid.x - 150, boid.y)).toBeLessThan(2.5);
    });

    it("steers along a chain, segment by segment, over the bump it makes", () => {
        const world = createWorld();
        createSteering(world);
        // a floor, empty side up (on the left of the way it runs), with a bump in the way of the agent
        const points = [
            { x: -200, y: -12 },
            { x: -20, y: -12 },
            { x: 0, y: 6 },
            { x: 20, y: -12 },
            { x: 200, y: -12 },
        ];
        world.spawn({ collider: { type: "chain", points }, body: "static" });
        const boid = world.spawn({ x: -150, y: 0 }).add(Steering, {
            maxSpeed: 80,
            maxForce: 300,
            radius: 6,
            combine: "priority",
            behaviors: [avoidObstacles(), arrive({ x: 150, y: 0 })],
        });
        let closest = Number.POSITIVE_INFINITY;
        let lowest = Number.POSITIVE_INFINITY;

        run(world, 600, () => {
            // distance to the bump (its two slopes)
            const t = Math.max(0, Math.min(1, (boid.x + 20) / 20));
            const u = Math.max(0, Math.min(1, boid.x / 20));
            const left = Math.hypot(boid.x - (-20 + 20 * t), boid.y - (-12 + 18 * t));
            const right = Math.hypot(boid.x - 20 * u, boid.y - (6 - 18 * u));
            closest = Math.min(closest, left, right);
            lowest = Math.min(lowest, boid.y);
        });

        // over the bump, never through it, and never pushed away by a hull of the whole floor
        expect(closest).toBeGreaterThan(6 * 0.75);
        expect(lowest).toBeGreaterThan(-12);
        expect(Math.hypot(boid.x - 150, boid.y)).toBeLessThan(2.5);
    });

    it("follows the path of its PathAgent with followPath()", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 0, collider: { type: "box", width: 10, height: 120 }, body: "static" });
        const pathfinding = createPathfinding(world);
        createSteering(world);
        const hero = world
            .spawn({ x: -80, y: 0 })
            .add(PathAgent, { radius: 6, target: { x: 80, y: 0 } })
            .add(Steering, { maxSpeed: 90, maxForce: 500, radius: 6, behaviors: [followPath()] });

        run(world, 500, () => {
            expect(Math.abs(hero.x) < 5 && Math.abs(hero.y) < 60).toBe(false);
        });

        expect(pathfinding.status(hero)).toBe("arrived");
        expect(Math.hypot(hero.x - 80, hero.y)).toBeLessThan(1);
    });

    it("keeps the agents apart with separation, found by its spatial hash", () => {
        const world = createWorld();
        const steering = createSteering(world);
        const crowd: Entity[] = [];

        for (let i = 0; i < 8; i++) {
            crowd.push(
                world.spawn({ x: i * 0.5, y: 0 }).add(Steering, {
                    maxSpeed: 60,
                    maxForce: 300,
                    behaviors: [flock({ radius: 30, alignment: 0, cohesion: 0 })],
                }),
            );
        }

        run(world, 240);
        const xs = crowd.map((e: Entity): number => e.x).sort((a: number, b: number): number => a - b);

        for (let i = 1; i < xs.length; i++) {
            expect((xs[i] as number) - (xs[i - 1] as number)).toBeGreaterThan(5);
        }

        expect(steering.agents).toHaveLength(8);
        expect(steering.agentOf(crowd[0] as Entity)?.maxSpeed).toBe(60);
    });

    it("saves its behaviors as data, targets that are entities by their id", () => {
        const world = createWorld();
        createSteering(world);
        const leader = world.spawn({ x: 40, y: 0 });
        const behaviors: SteeringBehavior[] = [
            seek(leader, { weight: 2 }),
            stayWithin(new Rect(-100, -50, 200, 100), { margin: 20 }),
            wander({ jitter: 2 }),
            flock({ radius: 25 }),
            followPath(),
        ];
        world.spawn({ x: 0, y: 0 }).add(Steering, { maxSpeed: 70, behaviors, combine: "priority" });
        const data = JSON.parse(JSON.stringify(saveWorld(world)));
        const copy = createWorld();
        createSteering(copy);
        const warnings: unknown[] = [];
        const { entities } = loadWorld(copy, data, {
            onWarning: (warning: unknown): void => {
                warnings.push(warning);
            },
        });
        expect(warnings).toEqual([]);
        const agent = entities.find((e: Entity): boolean => e.has(Steering)) as Entity;
        const loaded = copy.get(agent.index, Steering);
        expect(loaded.maxSpeed).toBe(70);
        expect(loaded.combine).toBe("priority");
        const list = loaded.behaviors as SteeringBehavior[];
        expect(list.map((b: SteeringBehavior): string => b.type)).toEqual([
            "seek",
            "stayWithin",
            "wander",
            "flock",
            "followPath",
        ]);
        const target = (list[0] as unknown as { target: Entity }).target;
        expect(target.world).toBe(copy);
        expect(target.x).toBe(40);
        expect((list[1] as { rect: unknown }).rect).toEqual({ x: -100, y: -50, width: 200, height: 100 });
        expect(list[2]).toEqual(behaviors[2]);
        expect(list[4]).toEqual({ type: "followPath", path: null, radius: 10, loop: false, weight: 1 });
        run(copy, 10);
    });

    it("draws its agents for F3 and for a helper given the World", () => {
        const world = createWorld();
        createSteering(world);
        world.spawn({ x: 0, y: 0 }).add(Steering, { radius: 4, behaviors: [seek({ x: 50, y: 0 })] });
        world.step(DT);
        const g = createGraphics(200, 100);
        const fromWorld = record(() => new SteeringHelper(world, { neighbors: null, wander: null }).draw(g));
        const direct = record(() => drawSteering(g, world, { neighbors: null, wander: null }));
        const overlay = record(() => world.debugDraw(g, undefined as never));
        const lines = (log: readonly unknown[][]): number =>
            log.filter((entry: readonly unknown[]): boolean => entry[0] === "lineTo").length;
        expect(lines(fromWorld)).toBe(2);
        expect(lines(direct)).toBe(2);
        expect(lines(overlay)).toBeGreaterThanOrEqual(2);
        expect(world.debugInfo()).toContain("steering: 1 agents");
    });
});
