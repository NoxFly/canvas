/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { NavGrid, type NavGridOrigin } from "../../src/pathfinding/index";

const ORIGINS: NavGridOrigin[] = ["top-left", "center", "bottom-left"];

describe("NavGrid placement", () => {
    for (const yUp of [true, false]) {
        for (const origin of ORIGINS) {
            it(`puts the cells in the world (yUp ${yUp}, origin ${origin})`, () => {
                const grid = new NavGrid({
                    columns: 4,
                    rows: 3,
                    cellWidth: 10,
                    cellHeight: 20,
                    origin,
                    x: 5,
                    y: 7,
                    yUp,
                });
                const area = grid.bounds();
                expect([area.width, area.height]).toEqual([40, 60]);

                // the anchor point sits where the origin says
                if (origin === "center") {
                    expect([area.x + 20, area.y + 30]).toEqual([5, 7]);
                } else {
                    expect(area.x).toBe(5);
                    const topOnScreen = yUp ? area.y + area.height : area.y;
                    const bottomOnScreen = yUp ? area.y : area.y + area.height;
                    expect(origin === "top-left" ? topOnScreen : bottomOnScreen).toBe(7);
                }

                // rows run down the screen
                const first = grid.cellToWorld(0, 0);
                const below = grid.cellToWorld(0, 1);
                expect(yUp ? below.y < first.y : below.y > first.y).toBe(true);

                for (let row = 0; row < 3; row++) {
                    for (let column = 0; column < 4; column++) {
                        const center = grid.cellToWorld(column, row);
                        expect(grid.worldToCell(center.x, center.y)).toEqual({ column, row });
                        const box = grid.cellBounds(column, row);
                        expect(box.x + box.width / 2).toBeCloseTo(center.x);
                        expect(box.y + box.height / 2).toBeCloseTo(center.y);
                        expect(grid.nodeAt(center.x, center.y)).toBe(row * 4 + column);
                    }
                }
            });
        }
    }

    it("covers a world rectangle with whole cells from its top-left corner", () => {
        const grid = new NavGrid({ bounds: { x: -50, y: -20, width: 100, height: 41 }, cellSize: 10 });
        expect([grid.columns, grid.rows]).toEqual([10, 5]);
        expect(grid.cellBounds(0, 0)).toMatchObject({ x: -50, y: 11, width: 10, height: 10 });
    });

    it("rejects sizes that make no grid", () => {
        expect(() => new NavGrid({ columns: 0, rows: 2 })).toThrow(RangeError);
        expect(() => new NavGrid({ columns: 2, rows: 2, cellSize: -1 })).toThrow(RangeError);
        expect(() => NavGrid.fromRows(["..x"])).toThrow(/unknown sign "x"/);
    });
});

describe("NavGrid costs", () => {
    it("reads rows of text, with a legend of its own", () => {
        const grid = NavGrid.fromRows([".#3", "~."], { legend: { "~": 5 } });
        expect([grid.columns, grid.rows]).toEqual([3, 2]);
        expect([grid.cost(0, 0), grid.cost(1, 0), grid.cost(2, 0)]).toEqual([1, Infinity, 3]);
        expect([grid.cost(0, 1), grid.cost(1, 1), grid.cost(2, 1)]).toEqual([5, 1, 1]);
        expect(grid.blocked(1, 0)).toBe(true);
        expect(grid.blocked(-1, 0)).toBe(true);
        expect(grid.cost(9, 9)).toBe(Infinity);
    });

    it("keeps a cost of at least 1 and refuses NaN", () => {
        const grid = new NavGrid({ columns: 2, rows: 2 });
        grid.setCost(0, 0, 0.2);
        expect(grid.cost(0, 0)).toBe(1);
        expect(() => grid.setCost(0, 0, Number.NaN)).toThrow(RangeError);
    });

    it("counts the changes and says where they were", () => {
        const grid = new NavGrid({ columns: 10, rows: 10 });
        const start = grid.version;
        expect(grid.changedSince(start)).toBeNull();

        grid.setCost(2, 3, 4);
        grid.setCost(2, 3, 4);
        expect(grid.version).toBe(start + 1);
        const mark = grid.version;
        grid.fill(5, 6, 2, 3, Infinity);
        expect(grid.changedSince(mark)).toEqual({ column0: 5, row0: 6, column1: 6, row1: 8 });
        expect(grid.changedSince(start)).toEqual({ column0: 2, row0: 3, column1: 6, row1: 8 });

        // too old to be remembered: the whole grid
        for (let i = 0; i < 40; i++) {
            grid.setCost(0, 0, 2 + i);
        }

        expect(grid.changedSince(start)).toEqual({ column0: 0, row0: 0, column1: 9, row1: 9 });
    });

    it("blocks the cells a world rectangle overlaps", () => {
        const grid = new NavGrid({ columns: 10, rows: 10, cellSize: 10, origin: "top-left", x: 0, y: 0 });
        // x 15 to 35, y -5 to -25 (rows 0 to 2): touching an edge does not count
        grid.block({ x: 15, y: -25, width: 20, height: 20 });
        expect(grid.cellRange({ x: 15, y: -25, width: 20, height: 20 })).toEqual({
            column0: 1,
            row0: 0,
            column1: 3,
            row1: 2,
        });
        expect(grid.blocked(1, 0)).toBe(true);
        expect(grid.blocked(3, 2)).toBe(true);
        expect(grid.blocked(4, 2)).toBe(false);
        expect(grid.blocked(1, 3)).toBe(false);
        expect(grid.cellRange({ x: 200, y: 0, width: 5, height: 5 })).toBeNull();
    });
});

describe("NavGrid clearance", () => {
    it("measures the room around each center to the walls and the edges, exactly", () => {
        const grid = NavGrid.fromRows([".....", ".....", "..#..", ".....", "....."], { cellSize: 10 });
        // the center cell of the edge column: 5 from the edge
        expect(grid.clearance(0, 2)).toBeCloseTo(5);
        // next to the wall: 5 from its side
        expect(grid.clearance(1, 2)).toBeCloseTo(5);
        // diagonal of the wall: to its corner
        expect(grid.clearance(1, 1)).toBeCloseTo(Math.hypot(5, 5));
        expect(grid.clearance(2, 2)).toBe(0);
        expect(grid.clearance(-1, 0)).toBe(0);
    });

    it("follows the changes of the grid, with cells that are not square", () => {
        const grid = new NavGrid({ columns: 9, rows: 9, cellWidth: 4, cellHeight: 10 });
        // 4.5 cells of 4 to the side edges, 1.5 cells of 10 to the top edge
        expect(grid.clearance(4, 4)).toBeCloseTo(18);
        expect(grid.clearance(4, 1)).toBeCloseTo(15);
        grid.setCost(4, 0, Infinity);
        // half a cell below the wall
        expect(grid.clearance(4, 1)).toBeCloseTo(5);
        expect(grid.clearance(4, 4)).toBeCloseTo(18);
    });
});

describe("NavGrid line of sight", () => {
    const grid = NavGrid.fromRows(["....", ".#..", "....", "...."], {
        cellSize: 10,
        origin: "top-left",
        x: 0,
        y: 0,
    });
    const at = (column: number, row: number): { x: number; y: number } => grid.cellToWorld(column, row);

    it("is cut by a blocked cell, and by a corner it goes through", () => {
        expect(grid.lineOfSight(at(0, 0), at(3, 0))).toBe(true);
        expect(grid.lineOfSight(at(0, 1), at(3, 1))).toBe(false);
        // through the corner between (0, 0) and (1, 1): (1, 0) and (0, 1) are free but (1, 1) is the wall
        expect(grid.lineOfSight(at(0, 0), at(2, 2))).toBe(false);
        // exactly through a corner of the wall, without entering it: both cells beside the corner count
        expect(grid.lineOfSight(at(1, 0), at(3, 2))).toBe(false);
        expect(grid.lineOfSight(at(2, 0), at(3, 3))).toBe(true);
        expect(grid.lineOfSight({ x: 5, y: -5 }, { x: 60, y: -5 })).toBe(false);
    });

    it("keeps the radius away from walls and edges", () => {
        expect(grid.lineOfSight(at(0, 3), at(3, 3), 4)).toBe(true);
        expect(grid.lineOfSight(at(0, 3), at(3, 3), 6)).toBe(false);
        expect(grid.lineOfSight(at(2, 0), at(2, 3), 4)).toBe(true);
        expect(grid.lineOfSight(at(2, 0), at(2, 3), 6)).toBe(false);
        expect(grid.segmentCost(5, -5, 35, -5)).toBe(1);
    });
});
