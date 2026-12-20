/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import { findPath, NavGraph, NavGrid, type PathOptions, PathSearch } from "../../src/pathfinding/index";

const GRIDS = 200;

/** A grid of walls scattered at random, every free cell of the same cost, cells square or not. */
function randomGrid(random: Random): NavGrid {
    const columns = random.int(5, 40);
    const rows = random.int(5, 30);
    const square = random.float() < 0.5;
    const grid = new NavGrid({
        columns,
        rows,
        cellWidth: square ? 10 : 12,
        cellHeight: square ? 10 : 7,
        yUp: random.float() < 0.5,
        cost: random.float() < 0.25 ? 2.5 : 1,
    });
    const walls = random.float(0.1, 0.4);

    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            if (random.float() < walls) {
                grid.setCost(column, row, Infinity);
            }
        }
    }

    return grid;
}

/** A free cell picked at random, as a world point; `null` when the grid is all walls. */
function freeCell(random: Random, grid: NavGrid): { x: number; y: number } | null {
    for (let tries = 0; tries < 200; tries++) {
        const column = random.int(0, grid.columns - 1);
        const row = random.int(0, grid.rows - 1);

        if (!grid.blocked(column, row)) {
            return grid.cellToWorld(column, row);
        }
    }

    return null;
}

/** Runs a search to its end. */
function search(
    grid: NavGrid | NavGraph,
    from: { x: number; y: number },
    to: { x: number; y: number },
    options: PathOptions,
): PathSearch {
    const run = new PathSearch(grid, from, to, options);
    run.step();
    return run;
}

/** True when the cells go from neighbour to neighbour over free cells, without cutting the corner of a wall. */
function isWalk(grid: NavGrid, cells: Int32Array): boolean {
    for (let i = 0; i < cells.length; i++) {
        const b = cells[i] as number;
        const bc = b % grid.columns;
        const br = Math.floor(b / grid.columns);

        if (grid.blocked(bc, br)) {
            return false;
        }

        if (i === 0) {
            continue;
        }

        const a = cells[i - 1] as number;
        const ac = a % grid.columns;
        const ar = Math.floor(a / grid.columns);

        if (Math.max(Math.abs(ac - bc), Math.abs(ar - br)) !== 1) {
            return false;
        }

        if (ac !== bc && ar !== br && (grid.blocked(bc, ar) || grid.blocked(ac, br))) {
            return false;
        }
    }

    return true;
}

/** The cost of the walk from cell to cell: length of each step times the cost of the cell entered. */
function walkCost(grid: NavGrid, cells: Int32Array): number {
    let total = 0;

    for (let i = 1; i < cells.length; i++) {
        const a = cells[i - 1] as number;
        const b = cells[i] as number;
        const columnStep = Math.abs((a % grid.columns) - (b % grid.columns)) * grid.cellWidth;
        const rowStep = Math.abs(Math.floor(a / grid.columns) - Math.floor(b / grid.columns)) * grid.cellHeight;
        total += Math.hypot(columnStep, rowStep) * (grid.costs[b] as number);
    }

    return total;
}

describe("Jump Point Search", () => {
    it(`finds a path as short as A* on ${GRIDS} random grids, developing fewer nodes`, () => {
        const random = new Random(2026);
        let astarNodes = 0;
        let jpsNodes = 0;
        let found = 0;

        for (let i = 0; i < GRIDS; i++) {
            const grid = randomGrid(random);
            const from = freeCell(random, grid);
            const to = freeCell(random, grid);

            if (!from || !to) {
                continue;
            }

            const astar = search(grid, from, to, {});
            const jps = search(grid, from, to, { algorithm: "jps" });
            expect(jps.algorithm).toBe("jps");
            expect(jps.status).toBe(astar.status);

            if (astar.status !== "found") {
                expect(jps.path).toBeNull();
                continue;
            }

            found++;
            expect(jps.cost).toBeCloseTo(astar.cost, 9);
            expect(isWalk(grid, jps.cells as Int32Array)).toBe(true);
            expect(jps.path?.[0]).toMatchObject(from);
            expect(jps.path?.at(-1)).toMatchObject(to);
            expect(walkCost(grid, jps.cells as Int32Array)).toBeCloseTo(jps.cost, 9);
            astarNodes += astar.expanded;
            jpsNodes += jps.expanded;
        }

        expect(found).toBeGreaterThan(GRIDS / 2);
        expect(jpsNodes).toBeLessThan(astarNodes / 2);
    });

    it("develops a handful of nodes across an open room", () => {
        const grid = new NavGrid({ columns: 64, rows: 64, cellSize: 10 });
        grid.fill(30, 10, 2, 44, Infinity);
        const from = grid.cellToWorld(2, 32);
        const to = grid.cellToWorld(61, 30);
        const astar = search(grid, from, to, {});
        const jps = search(grid, from, to, { algorithm: "jps" });
        expect(jps.cost).toBeCloseTo(astar.cost, 9);
        expect(jps.expanded).toBeLessThan(20);
        expect(astar.expanded).toBeGreaterThan(200);
    });

    it("finds the same path by steps of a small budget as in one go", () => {
        const random = new Random(5);
        const grid = new NavGrid({ columns: 40, rows: 30, cellSize: 10 });
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(39, 29);

        do {
            grid.clear();

            for (let k = 0; k < 300; k++) {
                grid.setCost(random.int(0, 39), random.int(0, 29), Infinity);
            }

            grid.setCost(0, 0, 1).setCost(39, 29, 1);
        } while (!findPath(grid, from, to));

        const whole = findPath(grid, from, to, { algorithm: "jps" });
        const stepped = new PathSearch(grid, from, to, { algorithm: "jps" });
        let rounds = 0;

        while (stepped.step(1) === "pending") {
            rounds++;
        }

        expect(rounds).toBeGreaterThan(2);
        expect(stepped.path).toEqual(whole);
    });

    it("keeps out of narrow ways with a radius, and smooths like A*", () => {
        const random = new Random(9);

        for (let i = 0; i < 40; i++) {
            const grid = randomGrid(random);
            const from = freeCell(random, grid);
            const to = freeCell(random, grid);

            if (!from || !to) {
                continue;
            }

            const options: PathOptions = { radius: 4, smooth: true };
            const astar = search(grid, from, to, options);
            const jps = search(grid, from, to, { ...options, algorithm: "jps" });
            expect(jps.algorithm).toBe("jps");
            expect(jps.status).toBe(astar.status);
            expect(jps.cost).toBeCloseTo(astar.cost, 9);

            for (const cell of jps.cells ?? []) {
                const column = cell % grid.columns;
                expect(grid.clearance(column, (cell - column) / grid.columns)).toBeGreaterThanOrEqual(4);
            }
        }
    });

    it("leaves a start in a wall, and gives up beyond maxCost", () => {
        const grid = NavGrid.fromRows(["#.......", "........", "........"], { cellSize: 10 });
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(7, 2);
        const astar = search(grid, from, to, {});
        const jps = search(grid, from, to, { algorithm: "jps" });
        expect(jps.status).toBe("found");
        expect(jps.cost).toBeCloseTo(astar.cost, 9);
        expect(findPath(grid, from, to, { algorithm: "jps", maxCost: jps.cost - 1 })).toBeNull();
        expect(findPath(grid, from, to, { algorithm: "jps", maxCost: jps.cost })).not.toBeNull();
    });

    it("falls back on A* where it does not hold", () => {
        const plain = NavGrid.fromRows(["......", "..##..", "......"], { cellSize: 10 });
        const from = plain.cellToWorld(0, 1);
        const to = plain.cellToWorld(5, 1);
        expect(search(plain, from, to, { algorithm: "jps" }).algorithm).toBe("jps");
        expect(search(plain, from, to, {}).algorithm).toBe("astar");

        // four neighbours, nearest
        expect(search(plain, from, to, { algorithm: "jps", diagonal: false }).algorithm).toBe("astar");
        expect(search(plain, from, to, { algorithm: "jps", nearest: true }).algorithm).toBe("astar");

        // cells of different costs, and the same grid once they are even again
        const mud = NavGrid.fromRows(["......", "..33..", "......"], { cellSize: 10 });
        const dear = search(mud, from, to, { algorithm: "jps" });
        expect(dear.algorithm).toBe("astar");
        expect(dear.cost).toBeCloseTo(search(mud, from, to, {}).cost, 9);
        mud.fill(2, 1, 2, 1, 1);
        expect(search(mud, from, to, { algorithm: "jps" }).algorithm).toBe("jps");

        // a graph
        const roads = new NavGraph();
        const a = roads.add(0, 0);
        const b = roads.add(100, 0);
        roads.connect(a, b);
        const route = search(roads, { x: 0, y: 0 }, { x: 100, y: 0 }, { algorithm: "jps" });
        expect(route.algorithm).toBe("astar");
        expect(route.status).toBe("found");
    });
});
