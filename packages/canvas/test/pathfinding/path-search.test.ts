/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Vec2Like } from "../../src/core/geometry/vec-like";
import { Random } from "../../src/core/math/random.helper";
import { findPath, NavGraph, NavGrid, PathSearch } from "../../src/pathfinding/index";

/** A grid of `size` × `size` cells of 10: about a quarter walls, some cells dearer. */
function randomGrid(random: Random, size: number): NavGrid {
    const grid = new NavGrid({ columns: size, rows: size, cellSize: 10, origin: "top-left", x: 0, y: 0 });

    for (let row = 0; row < size; row++) {
        for (let column = 0; column < size; column++) {
            const roll = random.float();

            if (roll < 0.25) {
                grid.setCost(column, row, Infinity);
            } else if (roll < 0.4) {
                grid.setCost(column, row, random.int(2, 5));
            }
        }
    }

    grid.setCost(0, 0, 1);
    grid.setCost(size - 1, size - 1, 1);
    return grid;
}

/** Plain Dijkstra over the same moves as the search (no corner cut), to check A\* against. */
function referenceCost(grid: NavGrid, start: number, goal: number, diagonal: boolean): number {
    const count = grid.nodeCount;
    const cost = new Array<number>(count).fill(Infinity);
    const done = new Array<boolean>(count).fill(false);
    const nodes = new Int32Array(8);
    const steps = new Float64Array(8);
    cost[start] = 0;

    for (;;) {
        let best = -1;

        for (let node = 0; node < count; node++) {
            if (
                !done[node]
                && (cost[node] as number) < Infinity
                && (best < 0 || (cost[node] as number) < (cost[best] as number))
            ) {
                best = node;
            }
        }

        if (best < 0 || best === goal) {
            return cost[goal] as number;
        }

        done[best] = true;
        const n = grid.neighbors(best, { diagonal, radius: 0 }, nodes, steps);

        for (let i = 0; i < n; i++) {
            const next = nodes[i] as number;
            const through = (cost[best] as number) + (steps[i] as number);

            if (through < (cost[next] as number)) {
                cost[next] = through;
            }
        }
    }
}

/** True when the segment from a to b is a step of the path as A\* found it (a diagonal may touch a dear corner). */
function isStep(path: readonly Vec2Like[], a: Vec2Like, b: Vec2Like): boolean {
    return path.some((point: Vec2Like, k: number): boolean => {
        const next = path[k + 1];
        return next !== undefined && point.x === a.x && point.y === a.y && next.x === b.x && next.y === b.y;
    });
}

/** True when a diagonal step of the cells cuts the corner of a blocked cell. */
function cutsCorner(grid: NavGrid, cells: Int32Array): boolean {
    for (let i = 1; i < cells.length; i++) {
        const a = cells[i - 1] as number;
        const b = cells[i] as number;
        const ac = a % grid.columns;
        const ar = Math.floor(a / grid.columns);
        const bc = b % grid.columns;
        const br = Math.floor(b / grid.columns);

        if (ac !== bc && ar !== br && (grid.blocked(bc, ar) || grid.blocked(ac, br))) {
            return true;
        }
    }

    return false;
}

describe("findPath on a grid", () => {
    it("finds the cheapest path, as a plain Dijkstra, on 200 random grids", () => {
        const random = new Random(7);

        for (let i = 0; i < 200; i++) {
            const size = random.int(4, 16);
            const grid = randomGrid(random, size);
            const diagonal = i % 2 === 0;
            const from = grid.cellToWorld(0, 0);
            const to = grid.cellToWorld(size - 1, size - 1);
            const search = new PathSearch(grid, from, to, { diagonal });
            search.step();
            const expected = referenceCost(grid, 0, grid.nodeCount - 1, diagonal);

            if (expected === Infinity) {
                expect(search.status).toBe("none");
                expect(search.path).toBeNull();
                continue;
            }

            expect(search.status).toBe("found");
            expect(search.cost).toBeCloseTo(expected, 9);
            expect(cutsCorner(grid, search.cells as Int32Array)).toBe(false);
        }
    });

    it("gives the start, the centers in between and the goal, in world units", () => {
        const grid = NavGrid.fromRows(["....", "....", "...."], { cellSize: 10 });
        const path = findPath(grid, { x: -18, y: 12 }, { x: 17, y: -13 }, { diagonal: false }) as Vec2Like[];
        expect(path[0]).toMatchObject({ x: -18, y: 12 });
        expect(path.at(-1)).toMatchObject({ x: 17, y: -13 });
        expect(path).toHaveLength(6);

        for (const point of path.slice(1, -1)) {
            const cell = grid.worldToCell(point.x, point.y);
            expect(grid.cellToWorld(cell.column, cell.row)).toMatchObject(point);
        }
    });

    it("walks straight lines first when paths cost the same", () => {
        const grid = NavGrid.fromRows([".....", ".....", "....."], { cellSize: 10, origin: "top-left", x: 0, y: 0 });
        const search = new PathSearch(grid, grid.cellToWorld(0, 1), grid.cellToWorld(4, 1), { diagonal: false });
        search.step();
        expect([...(search.cells as Int32Array)]).toEqual([5, 6, 7, 8, 9]);
    });

    it("never cuts the corner of a wall", () => {
        const grid = NavGrid.fromRows(["..", "#."], { cellSize: 10 });
        const search = new PathSearch(grid, grid.cellToWorld(0, 0), grid.cellToWorld(1, 1));
        search.step();
        expect([...(search.cells as Int32Array)]).toEqual([0, 1, 3]);
    });

    it("says null when the goal cannot be reached, and the nearest cell with nearest", () => {
        const grid = NavGrid.fromRows(["..#.", "..#.", "..#."], { cellSize: 10, origin: "top-left", x: 0, y: 0 });
        const from = grid.cellToWorld(0, 1);
        const to = grid.cellToWorld(3, 1);
        expect(findPath(grid, from, to)).toBeNull();
        expect(findPath(grid, from, grid.cellToWorld(2, 1))).toBeNull();
        expect(findPath(grid, from, { x: 999, y: 0 })).toBeNull();

        const search = new PathSearch(grid, from, to, { nearest: true });
        search.step();
        expect(search.status).toBe("found");
        expect(search.reached).toBe(false);
        expect(search.path?.at(-1)).toMatchObject(grid.cellToWorld(1, 1));
    });

    it("gives up beyond maxCost", () => {
        const grid = NavGrid.fromRows(["........"], { cellSize: 10 });
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(7, 0);
        expect(findPath(grid, from, to, { maxCost: 69 })).toBeNull();
        expect(findPath(grid, from, to, { maxCost: 70 })).not.toBeNull();
    });

    it("finds the same path by steps of a small budget as in one go", () => {
        const random = new Random(3);
        let grid = randomGrid(random, 24);
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(23, 23);
        let whole = findPath(grid, from, to);

        while (!whole) {
            grid = randomGrid(random, 24);
            whole = findPath(grid, from, to);
        }

        const search = new PathSearch(grid, from, to);
        let rounds = 0;

        while (search.step(5) === "pending") {
            rounds++;
        }

        expect(rounds).toBeGreaterThan(3);
        expect(search.path).toEqual(whole);
        expect(search.step(5)).toBe(search.status);
    });

    it("explores less with a weight, and shows what it explored", () => {
        const grid = new NavGrid({ columns: 40, rows: 40, cellSize: 10 });
        grid.fill(20, 5, 1, 30, Infinity);
        const from = grid.cellToWorld(2, 20);
        const to = grid.cellToWorld(38, 20);
        const plain = new PathSearch(grid, from, to);
        plain.step();
        const greedy = new PathSearch(grid, from, to, { weight: 3 });
        greedy.step();
        expect(greedy.expanded).toBeLessThan(plain.expanded);
        expect(greedy.cost).toBeGreaterThanOrEqual(plain.cost - 1e-9);

        let closed = 0;

        plain.forEachVisited((_column: number, _row: number, cost: number, isClosed: boolean): void => {
            expect(cost).toBeLessThan(Infinity);

            if (isClosed) {
                closed++;
            }
        });

        expect(closed).toBe(plain.expanded);
    });

    it("takes a heuristic by name or as a function", () => {
        const grid = new NavGrid({ columns: 12, rows: 12, cellSize: 10 });
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(11, 7);
        const costs = ["octile", "euclidean", "chebyshev"].map((name: string): number => {
            const search = new PathSearch(grid, from, to, { heuristic: name as "octile" });
            search.step();
            return search.cost;
        });
        const custom = new PathSearch(grid, from, to, {
            heuristic: (dx: number, dy: number): number => Math.max(dx, dy),
        });
        custom.step();
        expect(costs[1]).toBeCloseTo(costs[0] as number);
        expect(costs[2]).toBeCloseTo(costs[0] as number);
        expect(custom.cost).toBeCloseTo(costs[0] as number);
        const manhattan = new PathSearch(grid, from, to, { diagonal: false });
        manhattan.step();
        expect(manhattan.cost).toBeCloseTo(180);
    });
});

describe("smoothing", () => {
    it("pulls the path straight without crossing a wall nor a dearer cell", () => {
        const random = new Random(11);

        for (let i = 0; i < 60; i++) {
            const grid = randomGrid(random, 20);
            const from = grid.cellToWorld(0, 0);
            const to = grid.cellToWorld(19, 19);
            const rough = new PathSearch(grid, from, to);
            rough.step();
            const smooth = findPath(grid, from, to, { smooth: true });

            if (!rough.path || !smooth) {
                expect(smooth).toBe(rough.path);
                continue;
            }

            expect(smooth.length).toBeLessThanOrEqual(rough.path.length);
            expect(smooth[0]).toEqual(rough.path[0]);
            expect(smooth.at(-1)).toEqual(rough.path.at(-1));
            let highest = 1;

            for (const cell of rough.cells as Int32Array) {
                highest = Math.max(highest, grid.nodeCost(cell));
            }

            for (let k = 1; k < smooth.length; k++) {
                const a = smooth[k - 1] as Vec2Like;
                const b = smooth[k] as Vec2Like;

                if (!isStep(rough.path, a, b)) {
                    expect(grid.segmentCost(a.x, a.y, b.x, b.y)).toBeLessThanOrEqual(highest);
                }

                // samples along the segment never stand in a wall
                for (let t = 0; t <= 1; t += 0.02) {
                    const x = a.x + (b.x - a.x) * t;
                    const y = a.y + (b.y - a.y) * t;
                    const cell = grid.worldToCell(x, y);
                    expect(grid.blocked(cell.column, cell.row)).toBe(false);
                }
            }
        }
    });

    it("goes straight across an open room", () => {
        const grid = new NavGrid({ columns: 20, rows: 10, cellSize: 10 });
        const path = findPath(grid, grid.cellToWorld(0, 0), grid.cellToWorld(19, 9), { smooth: true });
        expect(path).toHaveLength(2);
    });

    it("does not cut through mud to save distance", () => {
        const grid = NavGrid.fromRows(["..........", "..99999...", "..99999...", ".........."], { cellSize: 10 });
        const from = grid.cellToWorld(0, 0);
        const to = grid.cellToWorld(9, 3);
        const rough = findPath(grid, from, to) as Vec2Like[];
        const path = findPath(grid, from, to, { smooth: true }) as Vec2Like[];
        expect(path.length).toBeLessThan(rough.length);

        for (let k = 1; k < path.length; k++) {
            const a = path[k - 1] as Vec2Like;
            const b = path[k] as Vec2Like;
            expect(isStep(rough, a, b) || grid.segmentCost(a.x, a.y, b.x, b.y) === 1).toBe(true);
        }
    });
});

describe("radius", () => {
    it("keeps a large agent out of a narrow corridor, with one grid for every size", () => {
        // a wide way around at the top, a gap of one cell in the wall below
        const grid = NavGrid.fromRows(["..........", "..........", "..........", "#####.####", ".........."], {
            cellSize: 10,
        });
        const from = grid.cellToWorld(0, 4);
        const to = grid.cellToWorld(9, 0);
        const small = new PathSearch(grid, from, to, { radius: 4 });
        small.step();
        expect(small.status).toBe("found");
        const large = new PathSearch(grid, from, to, { radius: 6 });
        large.step();
        expect(large.status).toBe("none");

        for (const cell of small.cells as Int32Array) {
            const column = cell % grid.columns;
            const row = Math.floor(cell / grid.columns);

            if (cell !== (small.cells as Int32Array)[0]) {
                expect(grid.clearance(column, row)).toBeGreaterThanOrEqual(4);
            }
        }
    });

    it("smooths with the radius in mind", () => {
        const grid = NavGrid.fromRows(["........", "........", "...##...", "........", "........"], { cellSize: 10 });
        const from = grid.cellToWorld(0, 2);
        const to = grid.cellToWorld(7, 2);
        const path = findPath(grid, from, to, { smooth: true, radius: 4 }) as Vec2Like[];
        const tight = findPath(grid, from, to, { smooth: true }) as Vec2Like[];
        expect(path.length).toBeGreaterThan(2);

        for (let k = 1; k < path.length; k++) {
            expect(grid.lineOfSight(path[k - 1] as Vec2Like, path[k] as Vec2Like, 4)).toBe(true);
        }

        // without a radius, the line hugs the wall closer than 4
        const hugs = tight.some((point: Vec2Like, k: number): boolean => {
            const next = tight[k + 1];
            return next !== undefined && !grid.lineOfSight(point, next, 4);
        });
        expect(hugs).toBe(true);
    });
});

describe("NavGraph", () => {
    function roads(): { graph: NavGraph; nodes: number[] } {
        const graph = new NavGraph();
        const inn = graph.add(0, 0);
        const bridge = graph.add(100, 0);
        const mill = graph.add(200, 0);
        const ford = graph.add(100, 80);
        graph.connect(inn, bridge);
        graph.connect(bridge, mill);
        graph.connect(inn, ford);
        graph.connect(ford, mill);
        return { graph, nodes: [inn, bridge, mill, ford] };
    }

    it("goes from the node nearest the start to the node nearest the goal", () => {
        const { graph } = roads();
        const path = findPath(graph, { x: -5, y: 3 }, { x: 210, y: -4 }) as Vec2Like[];
        expect(path.map((p: Vec2Like): number[] => [p.x, p.y])).toEqual([
            [-5, 3],
            [100, 0],
            [210, -4],
        ]);
    });

    it("follows costs, one-way links and closed nodes", () => {
        const { graph, nodes } = roads();
        const [inn, bridge, mill, ford] = nodes as [number, number, number, number];
        graph.connect(inn, bridge, { cost: 500 });
        const around = new PathSearch(graph, { x: 0, y: 0 }, { x: 200, y: 0 });
        around.step();
        expect([...(around.cells as Int32Array)]).toEqual([inn, ford, mill]);

        graph.setBlocked(ford);
        const blocked = new PathSearch(graph, { x: 0, y: 0 }, { x: 200, y: 0 });
        blocked.step();
        expect([...(blocked.cells as Int32Array)]).toEqual([inn, bridge, mill]);
        expect(blocked.cost).toBe(600);

        graph.setBlocked(ford, false).disconnect(ford, mill).connect(mill, ford, { oneWay: true });
        const oneWay = new PathSearch(graph, { x: 0, y: 0 }, { x: 200, y: 0 });
        oneWay.step();
        expect([...(oneWay.cells as Int32Array)]).toEqual([inn, bridge, mill]);
        expect(graph.nearest(95, 70)).toBe(ford);
        expect(() => graph.connect(0, 99)).toThrow(RangeError);
    });

    it("stays optimal with links cheaper than their length", () => {
        const graph = new NavGraph();
        const a = graph.add(0, 0);
        const b = graph.add(100, 0);
        const c = graph.add(50, 200);
        graph.connect(a, b, { cost: 300 });
        graph.connect(a, c, { cost: 10 });
        graph.connect(c, b, { cost: 10 });
        const search = new PathSearch(graph, { x: 0, y: 0 }, { x: 100, y: 0 });
        search.step();
        expect(search.cost).toBe(20);
    });
});
