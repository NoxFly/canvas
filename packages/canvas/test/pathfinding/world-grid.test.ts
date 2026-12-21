/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Rect } from "../../src/core/geometry/rect";
import { NavGrid, PathAgent } from "../../src/pathfinding/index";
import { type ColliderSpec, containsPoint, createWorld, type Entity, type World } from "../../src/world/index";

/** The blocked cells of a grid, as "column,row". */
function blockedCells(grid: NavGrid): Set<string> {
    const cells = new Set<string>();

    for (let row = 0; row < grid.rows; row++) {
        for (let column = 0; column < grid.columns; column++) {
            if (grid.blocked(column, row)) {
                cells.add(`${column},${row}`);
            }
        }
    }

    return cells;
}

/** The cells in which a collider holds one of 15 × 15 points strictly inside the cell. */
function sampledCells(grid: NavGrid, world: World, entity: Entity): Set<string> {
    const cells = new Set<string>();
    const box = new Rect();
    const steps = 15;

    for (let row = 0; row < grid.rows; row++) {
        for (let column = 0; column < grid.columns; column++) {
            grid.cellBounds(column, row, box);

            for (let i = 0; i < steps * steps; i++) {
                const x = box.x + (box.width * ((i % steps) + 0.5)) / steps;
                const y = box.y + (box.height * (Math.floor(i / steps) + 0.5)) / steps;

                if (containsPoint(world, entity.index, x, y)) {
                    cells.add(`${column},${row}`);
                    break;
                }
            }
        }
    }

    return cells;
}

/** True when every cell of `inner` is in `outer`. */
function within(inner: Set<string>, outer: Set<string>): boolean {
    return [...inner].every((cell: string): boolean => outer.has(cell));
}

function emptyGrid(): NavGrid {
    return new NavGrid({ bounds: new Rect(-100, -100, 200, 200), cellSize: 10 });
}

describe("NavGrid.blockColliders", () => {
    it("blocks the cells of a box that fits the cells, not the ones it only touches", () => {
        const world = createWorld();
        world.spawn({ x: 5, y: 5, collider: { type: "box", width: 30, height: 30 }, body: "static" });
        const grid = emptyGrid().blockColliders(world);
        // from x = -10 to 20 and y = -10 to 20: three columns, three rows
        expect(blockedCells(grid).size).toBe(9);
        expect(grid.blocked(grid.columnAt(-5), grid.rowAt(-5))).toBe(true);
        expect(grid.blocked(grid.columnAt(25), grid.rowAt(5))).toBe(false);
        expect(grid.blocked(grid.columnAt(-15), grid.rowAt(5))).toBe(false);
    });

    const shapes: [string, ColliderSpec, number][] = [
        ["a circle", { type: "circle", radius: 27 }, 0],
        ["a turned box", { type: "box", width: 70, height: 16 }, 0.6],
        [
            "a polygon",
            {
                type: "polygon",
                points: [
                    { x: -30, y: -20 },
                    { x: 35, y: -10 },
                    { x: 10, y: 30 },
                ],
            },
            0.3,
        ],
        ["a capsule", { type: "capsule", radius: 9, height: 60 }, 1.1],
    ];

    for (const [name, collider, rotation] of shapes) {
        it(`follows the exact shape of ${name}`, () => {
            const world = createWorld();
            const entity = world.spawn({ x: 3, y: -4, rotation, collider, body: "static" });
            const grid = emptyGrid().blockColliders(world);
            const blocked = blockedCells(grid);
            const sampled = sampledCells(grid, world, entity);
            expect(sampled.size).toBeGreaterThan(4);
            expect(within(sampled, blocked)).toBe(true);
            // no more than the cells the shape really overlaps: a few slivers the samples miss, never a whole ring
            expect(blocked.size).toBeLessThanOrEqual(sampled.size + Math.ceil(sampled.size * 0.25));
        });
    }

    it("blocks the cells a segment crosses", () => {
        const world = createWorld();
        world.spawn({ collider: { type: "segment", a: { x: -42, y: -33 }, b: { x: 47, y: 18 } }, body: "static" });
        const grid = emptyGrid().blockColliders(world);
        const blocked = blockedCells(grid);
        expect(blocked.size).toBeGreaterThan(9);

        for (let t = 0.01; t < 1; t += 0.01) {
            const x = -42 + 89 * t;
            const y = -33 + 51 * t;
            expect(grid.blocked(grid.columnAt(x), grid.rowAt(y))).toBe(true);
        }

        expect(grid.lineOfSight({ x: -60, y: 40 }, { x: 60, y: -60 })).toBe(false);
    });

    it("leaves out dynamic bodies, sensors and other layers, and keeps room with padding", () => {
        const world = createWorld();
        world.spawn({ x: -50, y: 0, collider: { type: "circle", radius: 8 }, body: "dynamic" });
        world.spawn({ x: 0, y: 0, collider: { type: "circle", radius: 8, sensor: true }, body: "static" });
        world.spawn({ x: 50, y: 0, collider: { type: "circle", radius: 8, layer: 2 }, body: "static" });
        expect(blockedCells(emptyGrid().blockColliders(world)).size).toBe(4);
        expect(blockedCells(emptyGrid().blockColliders(world, { mask: 1 })).size).toBe(0);
        const padded = emptyGrid().blockColliders(world, { padding: 10 });
        expect(blockedCells(padded).size).toBeGreaterThan(4);
    });
});

describe("NavGrid.fromWorld and chains", () => {
    /** A square loop of side 80 around (0, 0): clockwise (Y up) holds matter inside, anticlockwise a hole. */
    function square(half: number, clockwise: boolean): { x: number; y: number }[] {
        const points = [
            { x: -half, y: -half },
            { x: -half, y: half },
            { x: half, y: half },
            { x: half, y: -half },
        ];
        return clockwise ? points : points.reverse();
    }

    const bounds = new Rect(-100, -100, 200, 200);

    it("lays an L-shaped chain segment by segment, never its convex hull", () => {
        const world = createWorld();
        const points = [
            { x: -60, y: -55 },
            { x: 55, y: -55 },
            { x: 55, y: 60 },
        ];
        world.spawn({ collider: { type: "chain", points }, body: "static" });
        const grid = NavGrid.fromWorld(world, { bounds, cellSize: 10 });

        for (let t = 0.01; t < 1; t += 0.01) {
            expect(grid.blocked(grid.columnAt(-60 + 115 * t), grid.rowAt(-55))).toBe(true);
            expect(grid.blocked(grid.columnAt(55), grid.rowAt(-55 + 115 * t))).toBe(true);
        }

        // inside the hull, away from the two legs: free; a path goes into the corner of the L
        expect(grid.blocked(grid.columnAt(0), grid.rowAt(0))).toBe(false);
        expect(grid.blocked(grid.columnAt(40), grid.rowAt(-40))).toBe(false);
        expect(blockedCells(grid).size).toBeLessThanOrEqual(2 * 13);
    });

    it("blocks the inside of a closed loop of matter, and leaves a hole in it free", () => {
        const world = createWorld();
        world.spawn({ collider: { type: "chain", points: square(40, true), loop: true }, body: "static" });
        const solid = NavGrid.fromWorld(world, { bounds, cellSize: 10 });
        expect(solid.blocked(solid.columnAt(0), solid.rowAt(0))).toBe(true);
        expect(solid.blocked(solid.columnAt(35), solid.rowAt(-35))).toBe(true);
        expect(solid.blocked(solid.columnAt(55), solid.rowAt(0))).toBe(false);
        // the 8 × 8 cells inside: no more, no fewer
        expect(blockedCells(solid).size).toBe(64);

        // a ring: the outline of the matter and the outline of its hole, as tileContours makes them
        world.spawn({ collider: { type: "chain", points: square(20, false), loop: true }, body: "static" });
        const ring = NavGrid.fromWorld(world, { bounds, cellSize: 10 });
        expect(ring.blocked(ring.columnAt(0), ring.rowAt(0))).toBe(false);
        expect(ring.blocked(ring.columnAt(5), ring.rowAt(-5))).toBe(false);
        expect(ring.blocked(ring.columnAt(30), ring.rowAt(30))).toBe(true);
        expect(blockedCells(ring).size).toBe(64 - 16);

        // a lone loop that runs the other way holds no matter: only its outline blocks
        const lone = createWorld();
        lone.spawn({ collider: { type: "chain", points: square(35, false), loop: true }, body: "static" });
        const arena = NavGrid.fromWorld(lone, { bounds, cellSize: 10 });
        expect(arena.blocked(arena.columnAt(0), arena.rowAt(0))).toBe(false);
        expect(arena.blocked(arena.columnAt(35), arena.rowAt(0))).toBe(true);
        expect(arena.blocked(arena.columnAt(25), arena.rowAt(0))).toBe(false);
    });

    it("reads the inside of a loop again when it moves", () => {
        const world = createWorld();
        const loop = world.spawn({ collider: { type: "chain", points: square(20, true), loop: true }, body: "static" });
        const grid = NavGrid.fromWorld(world, { bounds, cellSize: 10 });
        expect(grid.blocked(grid.columnAt(0), grid.rowAt(0))).toBe(true);
        loop.x = 50;
        grid.refreshColliders(new Rect(-30, -30, 110, 60));
        expect(grid.blocked(grid.columnAt(0), grid.rowAt(0))).toBe(false);
        expect(grid.blocked(grid.columnAt(50), grid.rowAt(0))).toBe(true);
        expect(blockedCells(grid).size).toBe(16);
    });
});

describe("NavGrid.fromWorld", () => {
    it("covers the static colliders, the agents and their targets, with a margin", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 0, collider: { type: "box", width: 40, height: 40 }, body: "static" });
        world.spawn({ x: 120, y: 0 }).add(PathAgent, { radius: 5, target: { x: -100, y: 60 } });
        const grid = NavGrid.fromWorld(world, {
            include: [
                { x: 120, y: 0 },
                { x: -100, y: 60 },
            ],
        });
        expect(grid.cellWidth).toBe(10);
        const bounds = grid.bounds();
        expect(bounds.x).toBeLessThanOrEqual(-110);
        expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(130);
        expect(bounds.y + bounds.height).toBeGreaterThanOrEqual(70);
        expect(grid.blocked(grid.columnAt(0), grid.rowAt(0))).toBe(true);
        expect(grid.world).toBe(world);
        expect(grid.version).toBe(0);
    });

    it("takes larger cells rather than more than maxCells", () => {
        const world = createWorld();
        world.spawn({ x: 0, y: 0, collider: { type: "circle", radius: 4 }, body: "static" });
        const grid = NavGrid.fromWorld(world, {
            cellSize: 4,
            include: [
                { x: -1000, y: -1000 },
                { x: 1000, y: 1000 },
            ],
            maxCells: 10_000,
        });
        expect(grid.columns * grid.rows).toBeLessThanOrEqual(10_000);
        expect(grid.cellWidth).toBeGreaterThan(4);
    });

    it("reads an area again: cells freed get their cost back, a dearer cell stays dear", () => {
        const world = createWorld();
        const wall = world.spawn({ x: 0, y: 0, collider: { type: "box", width: 20, height: 20 }, body: "static" });
        const grid = NavGrid.fromWorld(world, { bounds: new Rect(-50, -50, 100, 100), cellSize: 10 });
        const column = grid.columnAt(5);
        const row = grid.rowAt(5);
        expect(grid.blocked(column, row)).toBe(true);
        // a cost given under a collider: kept for when it goes
        grid.setCost(column, row, 3);
        expect(grid.blocked(column, row)).toBe(true);
        const version = grid.version;
        wall.x = 30;
        grid.refreshColliders(new Rect(-20, -20, 60, 40));
        expect(grid.cost(column, row)).toBe(3);
        expect(grid.blocked(grid.columnAt(35), grid.rowAt(5))).toBe(true);
        expect(grid.version).toBe(version + 1);
        expect(grid.changedSince(version)).not.toBeNull();
        wall.destroy();
        grid.refreshColliders();
        expect(blockedCells(grid).size).toBe(0);
        expect(() => emptyGrid().refreshColliders()).toThrow(/fromWorld/);
    });
});
