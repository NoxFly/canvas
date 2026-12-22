/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { createPathfinding, FlowField, NavGraph, NavGrid, PathAgent } from "../../src/pathfinding/index";
import { loadWorld, saveWorld } from "../../src/save/index";
import {
    createSteering,
    followField,
    followPath,
    Steering,
    type SteeringBehavior,
    separation,
} from "../../src/steering/index";
import { createWorld, type Entity, type World } from "../../src/world/index";

const DT = 1 / 60;

function run(world: World, steps: number, each?: () => void): void {
    for (let i = 0; i < steps; i++) {
        world.step(DT);
        each?.();
    }
}

/** A wall from y = -60 to 60 at x = 0, ten wide. */
function wall(world: World): Entity {
    return world.spawn({ x: 0, y: 0, collider: { type: "box", width: 10, height: 120 }, body: "static" });
}

function insideWall(e: Entity): boolean {
    return Math.abs(e.x) < 5 && Math.abs(e.y) < 60;
}

function group(world: World, count: number, values: Record<string, unknown> = {}): Entity[] {
    const list: Entity[] = [];

    for (let i = 0; i < count; i++) {
        list.push(world.spawn({ x: -90, y: -40 + i * 20 }).add(PathAgent, { speed: 90, radius: 3, ...values }));
    }

    return list;
}

describe("moveGroup", () => {
    it("walks a group along one shared flow field round a wall", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world, { cellSize: 8 });
        const units = group(world, 5);
        pathfinding.moveGroup(units, { x: 90, y: 0 });
        world.step(DT);

        const fields: [FlowField, number][] = [];

        pathfinding.forEachField((field: FlowField, users: number): void => {
            fields.push([field, users]);
        });

        expect(fields).toHaveLength(1);
        expect(fields[0]?.[1]).toBe(5);
        const field = fields[0]?.[0] as FlowField;

        for (const unit of units) {
            expect(pathfinding.fieldOf(unit)).toBe(field);
            expect(pathfinding.pathOf(unit)).toBe(null);
            expect(pathfinding.status(unit)).toBe("moving");
        }

        run(world, 400, () => {
            for (const unit of units) {
                expect(insideWall(unit)).toBe(false);
            }
        });

        // within the room the group takes round the point: discs of radius 3, five of them
        const room = Math.sqrt((5 * 9) / 0.8);

        for (const unit of units) {
            expect(pathfinding.status(unit)).toBe("arrived");
            expect(unit.vx).toBe(0);
            expect(field.distance(unit.x, unit.y)).toBeLessThanOrEqual(room);
        }
    });

    it("keeps one field per cell of the goal, fieldCache of them once no one follows them", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world, { cellSize: 8, fieldCache: 2 });
        const [a, b, c] = group(world, 3);
        pathfinding.moveGroup([a as Entity], { x: 90, y: 1 });
        pathfinding.moveGroup([b as Entity], { x: 91, y: 2 });
        world.step(DT);
        expect(pathfinding.fieldOf(a as Entity)).toBe(pathfinding.fieldOf(b as Entity));

        const count = (): number => {
            let n = 0;

            pathfinding.forEachField((): void => {
                n++;
            });

            return n;
        };

        for (const y of [-80, -40, 40, 80]) {
            pathfinding.moveGroup([c as Entity], { x: 90, y });
            world.step(DT);
            // the one of a and b, the one c follows: the ones c left are forgotten beyond fieldCache
            expect(count()).toBe(2);
        }

        pathfinding.moveTo(a as Entity, { x: 90, y: 0 });
        world.step(DT);
        expect(pathfinding.fieldOf(a as Entity)).toBe(null);
        expect(pathfinding.pathOf(a as Entity)).not.toBe(null);
        pathfinding.stop(b as Entity);
        world.step(DT);
        expect(pathfinding.status(b as Entity)).toBe("idle");
        expect(pathfinding.fieldOf(b as Entity)).toBe(null);
        (c as Entity).destroy();
        world.step(DT);
        let users = 0;

        pathfinding.forEachField((_field: FlowField, n: number): void => {
            users += n;
        });

        expect(users).toBe(0);
        expect(count()).toBeLessThanOrEqual(2);
    });

    it("computes the field within the budget of the step, pending meanwhile", () => {
        const world = createWorld();
        wall(world);
        world.spawn({ x: 300, y: 200, collider: { type: "circle", radius: 2 }, body: "static" });
        world.spawn({ x: -300, y: -200, collider: { type: "circle", radius: 2 }, body: "static" });
        const pathfinding = createPathfinding(world, { cellSize: 4, budget: 500 });
        const units = group(world, 3);
        const update = vi.spyOn(FlowField.prototype, "update");
        pathfinding.moveGroup(units, { x: 90, y: 0 });
        world.step(DT);
        expect(pathfinding.status(units[0] as Entity)).toBe("pending");
        expect(pathfinding.fieldOf(units[0] as Entity)).toBe(null);
        let steps = 1;

        while (pathfinding.status(units[0] as Entity) === "pending" && steps < 500) {
            world.step(DT);
            steps++;
        }

        for (const result of update.mock.results) {
            expect(result.value as number).toBeLessThanOrEqual(500);
        }

        update.mockRestore();
        const grid = pathfinding.grid as NavGrid;
        expect(steps).toBeGreaterThanOrEqual(Math.floor((grid.columns * grid.rows) / 500));
        expect(pathfinding.status(units[0] as Entity)).toBe("moving");
    });

    it("is unreachable when walled in, and goes once the wall is open", () => {
        const world = createWorld();
        const ring = [
            world.spawn({ x: 0, y: 40, collider: { type: "box", width: 100, height: 10 }, body: "static" }),
            world.spawn({ x: 0, y: -40, collider: { type: "box", width: 100, height: 10 }, body: "static" }),
            world.spawn({ x: 45, y: 0, collider: { type: "box", width: 10, height: 90 }, body: "static" }),
            world.spawn({ x: -45, y: 0, collider: { type: "box", width: 10, height: 90 }, body: "static" }),
        ];
        const pathfinding = createPathfinding(world, { cellSize: 10 });
        const hero = world.spawn({ x: 0, y: 0 }).add(PathAgent, { speed: 60 });
        pathfinding.moveGroup([hero], { x: 120, y: 0 });
        run(world, 2);
        expect(pathfinding.status(hero)).toBe("unreachable");
        (ring[2] as Entity).destroy();
        run(world, 2);
        expect(pathfinding.status(hero)).toBe("moving");
        run(world, 300);
        expect(pathfinding.status(hero)).toBe("arrived");
    });

    it("searches a path each on a space that is not a grid", () => {
        const roads = new NavGraph();
        const a = roads.add(-100, 0);
        const b = roads.add(100, 0);
        roads.connect(a, b);
        const world = createWorld();
        const pathfinding = createPathfinding(world, { grid: roads });
        const units = group(world, 2);
        pathfinding.moveGroup(units, { x: 100, y: 0 });
        world.step(DT);
        expect(pathfinding.fieldOf(units[0] as Entity)).toBe(null);
        expect(pathfinding.pathOf(units[0] as Entity)).not.toBe(null);
    });

    it("is followed by followField() and followPath() of a Steering, kept apart by separation", () => {
        const world = createWorld();
        wall(world);
        const pathfinding = createPathfinding(world, { cellSize: 8 });
        createSteering(world);
        const behaviors: SteeringBehavior[][] = [[followField(), separation({ radius: 12 })], [followPath()]];
        const units: Entity[] = [];

        for (let i = 0; i < 6; i++) {
            const unit = world
                .spawn({ x: -90, y: -30 + i * 12 })
                .add(PathAgent, { radius: 4 })
                .add(Steering, {
                    maxSpeed: 80,
                    maxForce: 400,
                    radius: 4,
                    behaviors: behaviors[i % 2] as SteeringBehavior[],
                });
            units.push(unit);
        }

        pathfinding.moveGroup(units, { x: 90, y: 0 });

        run(world, 600, () => {
            for (const unit of units) {
                expect(insideWall(unit)).toBe(false);
            }
        });

        for (const unit of units) {
            expect(Math.hypot(unit.x - 90, unit.y)).toBeLessThan(30);
            expect(pathfinding.status(unit)).toBe("arrived");
        }
    });

    it("saves followField as data, without its field", () => {
        const world = createWorld();
        createSteering(world);
        const grid = new NavGrid({ columns: 4, rows: 4 });
        const flow = new FlowField(grid, [{ x: 0, y: 0 }]);
        world
            .spawn({ x: 0, y: 0 })
            .add(Steering, { behaviors: [followField(flow, { slowRadius: 40 }), followField()] });
        const warnings: unknown[] = [];
        const data = JSON.parse(
            JSON.stringify(
                saveWorld(world, {
                    onWarning: (warning: unknown): void => {
                        warnings.push(warning);
                    },
                }),
            ),
        );
        expect(warnings).toHaveLength(1);
        const copy = createWorld();
        createSteering(copy);
        const { entities } = loadWorld(copy, data);
        const loaded = copy.get((entities[0] as Entity).index, Steering).behaviors as SteeringBehavior[];
        expect(loaded).toEqual([
            { type: "followField", field: null, slowRadius: 40, weight: 1 },
            { type: "followField", field: null, slowRadius: 0, weight: 1 },
        ]);
    });
});
