/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import {
    createPathfinding,
    NavGrid,
    PathAgent,
    PathAgentStatus,
    type Pathfinding,
    PathHelper,
} from "../../src/pathfinding/index";
import type { Sketch } from "../../src/sketch/sketch";
import { createWorld, type Entity, type World } from "../../src/world/index";
import { createGraphics, record } from "../helpers/env";

const DT = 1 / 60;

function run(world: World, steps: number, each?: () => void): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
        each?.();
    }
}

/** A wall from y = -60 to 60 at x = 0, ten wide: an agent from the left to the right goes round it. */
function wall(world: World, height = 120): Entity {
    return world.spawn({ x: 0, y: 0, collider: { type: "box", width: 10, height }, body: "static" });
}

/** True when a segment crosses the box of the wall (x from -5 to 5, y from -60 to 60), sampled finely. */
function crossesWall(path: readonly Vec2Like[], half = 60): boolean {
    for (let i = 1; i < path.length; i++) {
        const a = path[i - 1] as Vec2Like;
        const b = path[i] as Vec2Like;

        for (let t = 0; t <= 1; t += 0.01) {
            const x = a.x + (b.x - a.x) * t;
            const y = a.y + (b.y - a.y) * t;

            if (Math.abs(x) < 5 && Math.abs(y) < half) {
                return true;
            }
        }
    }

    return false;
}

function agent(world: World, x: number, y: number, values: Record<string, unknown> = {}): Entity {
    return world.spawn({ x, y }).add(PathAgent, { speed: 120, radius: 4, ...values });
}

describe("createPathfinding", () => {
    it("makes its grid from the World and walks an agent round a wall, to the exact point", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world);
        const hero = agent(world, -80, 0, { target: { x: 80, y: 10 } });
        world.step(DT);
        expect(pathfinding.status(hero)).toBe("moving");
        const path = pathfinding.pathOf(hero) as readonly Vec2Like[];
        expect(path.length).toBeGreaterThan(2);
        expect(crossesWall(path)).toBe(false);
        run(world, 300);
        expect(pathfinding.status(hero)).toBe("arrived");
        expect(hero.x).toBeCloseTo(80, 6);
        expect(hero.y).toBeCloseTo(10, 6);
        expect(hero.vx).toBe(0);
        expect(pathfinding.grid).toBeInstanceOf(NavGrid);
        expect((pathfinding.grid as NavGrid).cellWidth).toBe(8);
    });

    it("searches again when a wall cuts what is left of the path", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 150, collider: { type: "circle", radius: 2 }, body: "static" });
        world.spawn({ x: 0, y: -150, collider: { type: "circle", radius: 2 }, body: "static" });
        const pathfinding = createPathfinding(world);
        const hero = agent(world, -100, 0, { target: { x: 100, y: 0 } });
        run(world, 2);
        const straight = pathfinding.pathOf(hero) as readonly Vec2Like[];
        expect(straight).toHaveLength(2);
        wall(world);
        run(world, 1);
        const around = pathfinding.pathOf(hero) as readonly Vec2Like[];
        expect(around).not.toBe(straight);
        expect(crossesWall(around)).toBe(false);

        run(world, 400, () => {
            expect(Math.abs(hero.x) < 5 && Math.abs(hero.y) < 60).toBe(false);
        });

        expect(pathfinding.status(hero)).toBe("arrived");
    });

    it("does not search again for a change away from the path", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 200, collider: { type: "circle", radius: 2 }, body: "static" });
        world.spawn({ x: 0, y: -200, collider: { type: "circle", radius: 2 }, body: "static" });
        const pathfinding = createPathfinding(world);
        const hero = agent(world, -100, 0, { target: { x: 100, y: 0 }, speed: 10 });
        run(world, 2);
        const path = pathfinding.pathOf(hero);
        world.spawn({ x: 0, y: 150, collider: { type: "box", width: 20, height: 20 }, body: "static" });
        run(world, 2);
        expect(pathfinding.pathOf(hero)).toBe(path);
    });

    it("is unreachable while walled in, and finds its way once the wall goes", () => {
        const world = createWorld();
        const ring = [
            world.spawn({ x: 0, y: 40, collider: { type: "box", width: 100, height: 10 }, body: "static" }),
            world.spawn({ x: 0, y: -40, collider: { type: "box", width: 100, height: 10 }, body: "static" }),
            world.spawn({ x: 45, y: 0, collider: { type: "box", width: 10, height: 90 }, body: "static" }),
            world.spawn({ x: -45, y: 0, collider: { type: "box", width: 10, height: 90 }, body: "static" }),
        ];
        const pathfinding = createPathfinding(world, { cellSize: 10 });
        const hero = agent(world, 0, 0, { target: { x: 120, y: 0 } });
        run(world, 2);
        expect(pathfinding.status(hero)).toBe("unreachable");
        (ring[2] as Entity).destroy();
        run(world, 2);
        expect(pathfinding.status(hero)).toBe("moving");
        run(world, 200);
        expect(pathfinding.status(hero)).toBe("arrived");
    });

    it("follows a target that moves, and stops when it has none", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world);
        const goal = { x: 60, y: 0 };
        const hero = agent(world, -60, 0, { target: goal, speed: 60 });
        run(world, 30);
        goal.x = 60;
        goal.y = 90;
        run(world, 600);
        expect(hero.x).toBeCloseTo(60, 6);
        expect(hero.y).toBeCloseTo(90, 6);
        pathfinding.moveTo(hero, { x: -60, y: 0 });
        expect(pathfinding.status(hero)).toBe("pending");
        run(world, 30);
        pathfinding.stop(hero);
        expect(pathfinding.status(hero)).toBe("idle");
        expect(pathfinding.pathOf(hero)).toBeNull();
        const x = hero.x;
        run(world, 10);
        expect(hero.x).toBe(x);
    });

    it("gives up the search of an entity destroyed while it waits", () => {
        const world = createWorld();
        wall(world, 600);
        const pathfinding = createPathfinding(world, { budget: 5 });
        const hero = agent(world, -200, 0, { target: { x: 200, y: 0 } });
        world.step(DT);
        expect(pathfinding.queue.pending).toBe(1);
        expect(pathfinding.status(hero)).toBe("pending");
        hero.destroy();
        expect(pathfinding.queue.pending).toBe(0);
        run(world, 5);
    });

    it("shares its budget of nodes between the agents, step by step", () => {
        const world = createWorld();
        wall(world, 300);
        const pathfinding = createPathfinding(world, { budget: 50, cellSize: 8 });
        const agents: Entity[] = [];

        for (let i = 0; i < 20; i++) {
            agents.push(agent(world, -120, -100 + i * 10, { target: { x: 120, y: 100 - i * 10 }, speed: 0 }));
        }

        let steps = 0;

        while (pathfinding.queue.pending > 0 || steps === 0) {
            world.step(DT);
            expect(pathfinding.queue.expanded).toBeLessThanOrEqual(50);
            steps++;
        }

        expect(steps).toBeGreaterThan(10);
        expect(agents.every((e: Entity): boolean => pathfinding.status(e) === "moving")).toBe(true);
    });

    it("does nothing while the World is paused", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world);
        const hero = agent(world, -80, 0, { target: { x: 80, y: 0 } });
        const ticker = { stepCount: 0 };
        const sketch = { ticker } as unknown as Sketch;
        world.paused = true;

        for (let i = 0; i < 20; i++) {
            ticker.stepCount++;
            world.beforeUpdate(DT, sketch);
        }

        expect(hero.x).toBe(-80);
        expect(pathfinding.status(hero)).toBe("idle");
        world.paused = false;
        ticker.stepCount++;
        world.beforeUpdate(DT, sketch);
        expect(pathfinding.status(hero)).toBe("moving");
    });

    it("grows its grid for a target out of it", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world);
        const hero = agent(world, -20, 0, { target: { x: -40, y: 0 } });
        run(world, 2);
        const first = pathfinding.grid as NavGrid;
        pathfinding.moveTo(hero, { x: 900, y: -400 });
        run(world, 2);
        expect(pathfinding.grid).not.toBe(first);
        expect(pathfinding.status(hero)).toBe("moving");
    });

    it("walks a grid of its own, and draws the paths of its agents", () => {
        const world = createWorld();
        const grid = NavGrid.fromRows(["......", ".####.", "......"], { cellSize: 20 });
        const pathfinding: Pathfinding = createPathfinding(world, { grid });
        const hero = agent(world, -50, 0, { target: { x: 50, y: 0 } });
        world.step(DT);
        expect(world.get(hero.index, PathAgent).status).toBe(PathAgentStatus.Moving);
        expect(pathfinding.grid).toBe(grid);
        const g = createGraphics(200, 100);
        const log = record(() => new PathHelper(pathfinding).draw(g));
        expect(log.filter((entry: readonly unknown[]): boolean => entry[0] === "lineTo").length).toBeGreaterThan(1);
        pathfinding.destroy();
        run(world, 5);
    });
});
