/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import {
    distanceField,
    drawFlowField,
    FlowField,
    FlowFieldHelper,
    flowField,
    NavGrid,
    type NavGridOrigin,
} from "../../src/pathfinding/index";
import { createGraphics, record } from "../helpers/env";

/** A grid with walls and dearer cells sown at random. */
function randomGrid(seed: number, options: { yUp?: boolean; origin?: NavGridOrigin } = {}): NavGrid {
    const random = new Random(seed);
    const grid = new NavGrid({ columns: 16, rows: 12, cellWidth: 10, cellHeight: 7, ...options });

    for (let i = 0; i < 60; i++) {
        const cost = random.bool(0.6) ? Infinity : random.int(2, 6);
        grid.setCost(random.int(0, 15), random.int(0, 11), cost);
    }

    return grid;
}

/** The cell a unit direction of a cell points to, by the sign of each axis in cells. */
function stepOf(grid: NavGrid, column: number, row: number, dx: number, dy: number): { column: number; row: number } {
    const here = grid.cellToWorld(column, row);
    const x = here.x + Math.sign(Math.round(dx * 1000)) * grid.cellWidth;
    const y = here.y + Math.sign(Math.round(dy * 1000)) * grid.cellHeight;
    return grid.worldToCell(x, y);
}

describe("flowField", () => {
    it("reaches the cells of distanceField and points every cell downhill, never toward a wall", () => {
        for (let seed = 1; seed <= 40; seed++) {
            const grid = randomGrid(seed, { yUp: seed % 2 === 0, origin: seed % 3 === 0 ? "top-left" : "center" });
            const targets = [grid.cellToWorld(2, 2), grid.cellToWorld(13, 9)];
            grid.setCost(2, 2, 1).setCost(13, 9, 1);
            const flow = flowField(grid, targets);
            const dijkstra = distanceField(grid, targets);
            const costs = flow.costs as Float64Array;
            const directions = flow.directions as Float32Array;
            expect(flow.current).toBe(true);
            const reach = (cost: number): boolean => cost < Infinity;
            expect(Array.from(costs, reach)).toEqual(Array.from(dijkstra.costs, reach));

            for (let row = 0; row < grid.rows; row++) {
                for (let column = 0; column < grid.columns; column++) {
                    const node = grid.index(column, row);
                    const cost = costs[node] as number;
                    const dx = directions[node * 2] as number;
                    const dy = directions[node * 2 + 1] as number;

                    if (cost === Infinity && grid.blocked(column, row)) {
                        // a wall: its way out, cell after cell, ends in a cell in reach (or on another way out)
                        let cell = { column, row };

                        for (let i = 0; i < 40 && grid.blocked(cell.column, cell.row); i++) {
                            const at = grid.index(cell.column, cell.row);
                            cell = stepOf(
                                grid,
                                cell.column,
                                cell.row,
                                directions[at * 2] as number,
                                directions[at * 2 + 1] as number,
                            );
                        }

                        const reached = costs[grid.index(cell.column, cell.row)] as number;
                        const walledIn = !grid.blocked(cell.column, cell.row) && reached === Infinity;
                        expect(reached < Infinity || walledIn).toBe(true);
                        continue;
                    }

                    if (cost === 0 || cost === Infinity) {
                        expect([dx, dy]).toEqual([0, 0]);
                        continue;
                    }

                    expect(Math.hypot(dx, dy)).toBeCloseTo(1, 5);
                    const next = stepOf(grid, column, row, dx, dy);

                    // along each axis the direction follows, the cell beside is free and cheaper
                    for (const side of [
                        { column: next.column, row },
                        { column, row: next.row },
                    ]) {
                        if (side.column === column && side.row === row) {
                            continue;
                        }

                        expect(grid.blocked(side.column, side.row)).toBe(false);
                        expect(costs[grid.index(side.column, side.row)] as number).toBeLessThan(cost);
                    }
                }
            }
        }
    });

    it("measures the way as the crow flies in the open, closer than steps of eight directions", () => {
        const grid = new NavGrid({ columns: 61, rows: 61, cellWidth: 10, cellHeight: 10 });
        const target = grid.cellToWorld(30, 30);
        const flow = flowField(grid, [target]);
        const dijkstra = distanceField(grid, [target]);
        let worstFlow = 0;
        let worstDijkstra = 0;

        for (const [column, row] of [
            [60, 30],
            [60, 45],
            [60, 50],
            [60, 60],
            [40, 32],
            [30, 0],
            [5, 12],
        ] as const) {
            const node = grid.index(column, row);
            const straight = Math.hypot(column - 30, row - 30) * 10;
            const flowError = Math.abs(((flow.costs as Float64Array)[node] as number) / straight - 1);
            const dijkstraError = Math.abs((dijkstra.costs[node] as number) / straight - 1);
            worstFlow = Math.max(worstFlow, flowError);
            worstDijkstra = Math.max(worstDijkstra, dijkstraError);
        }

        expect(worstFlow).toBeLessThan(0.05);
        expect(worstFlow).toBeLessThan(worstDijkstra / 2);
        // and the directions point at the target
        const out = { x: 0, y: 0 };
        const from = grid.cellToWorld(60, 45);
        flow.sample(from.x, from.y, out);
        const toX = target.x - from.x;
        const toY = target.y - from.y;
        const cos = (out.x * toX + out.y * toY) / Math.hypot(toX, toY);
        expect(cos).toBeGreaterThan(0.99);
    });

    it("gives the same field spread over updates as at once, and reads the old field meanwhile", () => {
        const grid = randomGrid(7);
        grid.setCost(0, 0, 1).setCost(15, 11, 1);
        const whole = flowField(grid, [grid.cellToWorld(0, 0)]);

        for (const budget of [1, 7, 50, 191]) {
            const field = new FlowField(grid, [grid.cellToWorld(0, 0)]);
            expect(field.ready).toBe(false);
            expect(field.sample(0, 0, { x: 1, y: 1 })).toEqual({ x: 0, y: 0 });
            expect(field.distance(0, 0)).toBe(Infinity);
            let calls = 0;

            while (!field.current) {
                const worked = field.update({ budget });
                expect(worked).toBeLessThanOrEqual(budget);
                calls++;
            }

            expect(calls).toBeGreaterThan(1);
            expect(field.costs).toEqual(whole.costs);
            expect(field.directions).toEqual(whole.directions);
            expect(field.update({ budget })).toBe(0);

            // new targets: the old field is read until the new one is finished
            const before = Array.from(field.costs as Float64Array);
            field.setTargets([grid.cellToWorld(15, 11)]);
            expect(field.current).toBe(false);
            field.update({ budget: 3 });
            expect(field.computing).toBe(true);
            expect(Array.from(field.costs as Float64Array)).toEqual(before);
            field.update();
            expect(field.distance(grid.cellToWorld(15, 11).x, grid.cellToWorld(15, 11).y)).toBe(0);
        }
    });

    it("starts again when the grid changes, even in the middle of a computation", () => {
        const grid = new NavGrid({ columns: 10, rows: 1, cellSize: 10 });
        const field = new FlowField(grid, [grid.cellToWorld(0, 0)]);
        field.update({ budget: 4 });
        grid.setCost(5, 0, Infinity);
        field.update();
        expect(field.version).toBe(grid.version);
        expect(field.costs?.[6]).toBe(Infinity);
        grid.setCost(5, 0, 1);
        expect(field.current).toBe(false);
        expect(field.update()).toBeGreaterThan(0);
        expect(field.costs?.[9]).toBe(90);
    });

    it("samples a smooth unit direction, (0, 0) at a target and out of reach, and leads out of a wall", () => {
        const grid = NavGrid.fromRows(
            [
                "........",
                "........",
                "....###.",
                "....#.#.", // the cell inside the walls is out of reach
                "....###.",
                "........",
            ],
            { cellSize: 10 },
        );
        const goal = grid.cellToWorld(0, 0);
        const flow = flowField(grid, [goal]);
        const out = { x: 0, y: 0 };
        expect(flow.sample(goal.x + 2, goal.y - 3, out)).toEqual({ x: 0, y: 0 });
        const inside = grid.cellToWorld(5, 3);
        expect(flow.sample(inside.x, inside.y, out)).toEqual({ x: 0, y: 0 });
        expect(flow.distance(inside.x, inside.y)).toBe(Infinity);
        expect(flow.sample(9999, 0, out)).toEqual({ x: 0, y: 0 });

        // anywhere else: unit, toward the goal (left and up, the rows run down)
        const far = grid.cellToWorld(7, 5);
        flow.sample(far.x + 1.3, far.y + 2.1, out);
        expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 6);
        expect(out.x).toBeLessThan(0);
        expect(out.y).toBeGreaterThan(0);

        // inside a wall cell: out by the nearest side
        const wall = grid.cellToWorld(4, 3);
        flow.sample(wall.x + 2, wall.y, out);
        expect(out).toEqual({ x: -1, y: 0 });
        const corner = grid.cellToWorld(6, 2);
        flow.sample(corner.x, corner.y, out);
        expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 6);

        // between two cells, the direction turns gradually
        const a = grid.cellToWorld(2, 5);
        const left = flow.sample(a.x - 4.9, a.y, { x: 0, y: 0 });
        const right = flow.sample(a.x + 4.9, a.y, { x: 0, y: 0 });
        const middle = flow.sample(a.x, a.y, { x: 0, y: 0 });
        const turn = Math.abs(Math.atan2(left.y, left.x) - Math.atan2(right.y, right.x));
        expect(Math.abs(Math.atan2(middle.y, middle.x) - Math.atan2(left.y, left.x))).toBeLessThanOrEqual(turn);
    });

    it("walks agents to the goal round the walls, Y up or down, on cells that are not square", () => {
        for (const yUp of [true, false]) {
            const grid = NavGrid.fromRows(
                [
                    "..........",
                    ".######...",
                    "......#...",
                    "..###.#...",
                    "......#...",
                    "..........",
                    "..........",
                    "..........",
                    "..........",
                ],
                { cellWidth: 12, cellHeight: 9, yUp, origin: "top-left" },
            );
            const goal = grid.cellToWorld(3, 2);
            const flow = flowField(grid, [goal]);
            const out = { x: 0, y: 0 };

            for (const [column, row] of [
                [9, 8],
                [0, 8],
                [9, 0],
                [0, 0],
            ]) {
                const point = grid.cellToWorld(column as number, row as number);
                let steps = 0;

                while (flow.distance(point.x, point.y) > 0 && steps < 2000) {
                    flow.sample(point.x, point.y, out);
                    point.x += out.x * 0.5;
                    point.y += out.y * 0.5;
                    const cell = grid.worldToCell(point.x, point.y);
                    expect(grid.blocked(cell.column, cell.row)).toBe(false);
                    steps++;
                }

                expect(flow.distance(point.x, point.y)).toBe(0);
            }
        }
    });

    it("never leads into a wall, nor through its corner, with steps of an eighth of a cell", () => {
        const out = { x: 0, y: 0 };
        let walks = 0;

        for (let seed = 1; seed <= 120; seed++) {
            const random = new Random(seed);
            const grid = new NavGrid({ columns: 20, rows: 14, cellWidth: 10, cellHeight: 8, yUp: seed % 2 === 0 });

            for (let i = 0; i < 70; i++) {
                const cost = random.bool(0.7) ? Infinity : random.int(2, 5);
                grid.setCost(random.int(0, 19), random.int(0, 13), cost);
            }

            grid.setCost(10, 7, 1);
            const flow = flowField(grid, [grid.cellToWorld(10, 7)]);

            for (let k = 0; k < 10; k++) {
                const point = grid.cellToWorld(random.int(0, 19), random.int(0, 13));

                if (flow.distance(point.x, point.y) === Infinity) {
                    continue;
                }

                point.x += random.float(-4, 4);
                point.y += random.float(-3, 3);
                let steps = 0;
                walks++;

                while (flow.distance(point.x, point.y) > 0 && steps < 3000) {
                    flow.sample(point.x, point.y, out);
                    point.x += out.x;
                    point.y += out.y;
                    const cell = grid.worldToCell(point.x, point.y);
                    expect(grid.blocked(cell.column, cell.row)).toBe(false);
                    steps++;
                }

                expect(steps).toBeLessThan(3000);
            }
        }

        expect(walks).toBeGreaterThan(500);
    });

    it("is drawn as arrows, a heat map and its targets", () => {
        const grid = NavGrid.fromRows(["..#", "..."], { cellSize: 20 });
        const flow = flowField(grid, [grid.cellToWorld(0, 0)]);
        const g = createGraphics(200, 100);
        const bounds = { x: -100, y: -100, width: 200, height: 200 };
        const log = record(() => drawFlowField(g, flow, { bounds, spacing: 1 }));
        const count = (entries: readonly unknown[][], name: string): number =>
            entries.filter((entry: readonly unknown[]): boolean => entry[0] === name).length;
        // the target cell, then four arrows of four segments each
        expect(count(log, "fillRect") + count(log, "rect")).toBe(1);
        expect(count(log, "lineTo")).toBe(16);
        const heat = record(() => drawFlowField(g, flow, { bounds, heat: true, arrows: null, targets: null }));
        expect(count(heat, "fillRect") + count(heat, "rect")).toBe(5);
        expect(record(() => drawFlowField(g, new FlowField(grid, []), { bounds }))).toEqual([]);

        const helper = new FlowFieldHelper(() => null);
        expect(record(() => helper.draw(g))).toEqual([]);
        helper.source = flow;
        helper.options = { bounds, spacing: 1 };
        expect(record(() => helper.draw(g))).toEqual(log);
    });
});
