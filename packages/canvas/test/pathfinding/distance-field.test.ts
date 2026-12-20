/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Random } from "../../src/core/math/random.helper";
import { distanceField, NavGraph, NavGrid, PathSearch } from "../../src/pathfinding/index";

describe("distanceField", () => {
    it("gives, everywhere, the cost of the path findPath finds to the nearest target", () => {
        const random = new Random(5);
        const grid = new NavGrid({ columns: 14, rows: 10, cellSize: 10 });

        for (let i = 0; i < 30; i++) {
            grid.setCost(random.int(0, 13), random.int(0, 9), random.bool(0.6) ? Infinity : random.int(2, 6));
        }

        const doors = [grid.cellToWorld(1, 1), grid.cellToWorld(12, 8)];
        grid.setCost(1, 1, 1).setCost(12, 8, 1);
        const field = distanceField(grid, doors);
        expect(field.version).toBe(grid.version);

        for (let row = 0; row < grid.rows; row++) {
            for (let column = 0; column < grid.columns; column++) {
                const here = grid.cellToWorld(column, row);
                const costs = doors.map((door: { x: number; y: number }): number => {
                    const search = new PathSearch(grid, here, door);
                    search.step();
                    return search.cost;
                });
                const best = Math.min(...costs);

                if (grid.blocked(column, row)) {
                    expect(field.at(here.x, here.y)).toBe(Infinity);
                    continue;
                }

                expect(field.at(here.x, here.y)).toBeCloseTo(best, 9);

                if (best < Infinity && costs[0] !== costs[1]) {
                    expect(field.nearest(here.x, here.y)).toBe(costs.indexOf(best));
                }
            }
        }

        expect(field.at(9999, 0)).toBe(Infinity);
        expect(field.nearest(9999, 0)).toBe(-1);
    });

    it("stops at maxCost", () => {
        const grid = new NavGrid({ columns: 10, rows: 1, cellSize: 10 });
        const field = distanceField(grid, [grid.cellToWorld(0, 0)], { maxCost: 30, diagonal: false });
        expect(field.costs[3]).toBe(30);
        expect(field.costs[4]).toBe(Infinity);
        expect(field.sources[4]).toBe(-1);
    });

    it("follows one-way links backwards on a graph", () => {
        const graph = new NavGraph();
        const a = graph.add(0, 0);
        const b = graph.add(10, 0);
        const c = graph.add(20, 0);
        graph.connect(a, b, { oneWay: true }).connect(b, c, { cost: 5, oneWay: true });
        const field = distanceField(graph, [{ x: 20, y: 0 }]);
        expect([...field.costs]).toEqual([15, 5, 0]);
        const back = distanceField(graph, [{ x: 0, y: 0 }]);
        expect([...back.costs]).toEqual([0, Infinity, Infinity]);
    });
});
