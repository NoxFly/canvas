/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import "../helpers/env";
import { NavGrid } from "../../src/pathfinding/index";
import { Tilemap, type TilemapOrigin, Tileset } from "../../src/tilemap/index";
import { picture } from "../tilemap/picture";

const WALL = 1;
const MUD = 2;
const SAND = 3;

function tileset(): Tileset {
    return Tileset.grid(picture(), {
        tileWidth: 16,
        tileHeight: 16,
        tiles: {
            0: { solid: true },
            1: { properties: { cost: 4 } },
            2: { properties: { cost: "3" } },
            // as LDtk keeps the custom data of a tile
            3: { properties: { tags: [], data: '{"cost": 6}' } },
            4: { properties: { tags: [], data: "2" } },
        },
    });
}

function makeMap(origin: TilemapOrigin, yUp: boolean): Tilemap {
    const map = new Tilemap({ tileWidth: 16, tileHeight: 8, tilesets: [tileset()], origin, yUp });
    map.layer("ground").paste(
        [
            [SAND, 0, 0, 0],
            [0, WALL, 0, 0],
            [0, 0, MUD, 0],
        ],
        2,
        5,
    );
    map.layer("deco").set(5, 7, SAND);
    return map;
}

describe("NavGrid.fromTilemap", () => {
    for (const yUp of [true, false]) {
        for (const origin of ["top-left", "center", "bottom-left"] as TilemapOrigin[]) {
            it(`lines its cells up with the tiles (yUp ${yUp}, origin ${origin})`, () => {
                const map = makeMap(origin, yUp);
                const grid = NavGrid.fromTilemap(map);
                expect([grid.columns, grid.rows]).toEqual([4, 3]);
                expect([grid.cellWidth, grid.cellHeight, grid.yUp]).toEqual([16, 8, yUp]);

                for (let row = 5; row <= 7; row++) {
                    for (let column = 2; column <= 5; column++) {
                        const center = map.tileToWorld(column, row);
                        const cell = grid.worldToCell(center.x, center.y);
                        expect(grid.cellToWorld(cell.column, cell.row)).toMatchObject(center);
                        expect(grid.cellBounds(cell.column, cell.row)).toEqual(map.tileBounds(column, row));
                    }
                }

                // the tiles' properties, wherever the cells are
                const at = (column: number, row: number): number => {
                    const center = map.tileToWorld(column, row);
                    const cell = grid.worldToCell(center.x, center.y);
                    return grid.cost(cell.column, cell.row);
                };

                expect(at(3, 6)).toBe(Infinity);
                expect(at(4, 7)).toBe(4);
                expect(at(2, 5)).toBe(3);
                expect(at(5, 7)).toBe(3);
                expect(at(3, 5)).toBe(1);
            });
        }
    }

    it("reads only the layers asked, with costs and walls of its own", () => {
        const map = makeMap("top-left", true);
        const grid = NavGrid.fromTilemap(map, {
            layers: ["ground", "missing"],
            solid: (id: number): boolean => id === MUD,
            cost: (id: number): number => (id === WALL ? 7 : 2),
            bounds: { column: 0, row: 0, width: 8, height: 10 },
        });
        expect([grid.columns, grid.rows]).toEqual([8, 10]);
        expect(grid.cost(3, 6)).toBe(7);
        expect(grid.cost(4, 7)).toBe(Infinity);
        expect(grid.cost(5, 7)).toBe(1);
        expect(grid.cost(0, 0)).toBe(1);
    });

    it("reads the cost in the custom data of an LDtk tile", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tileset()] });
        map.layer("ground").paste([[4, 5, MUD]]);
        const grid = NavGrid.fromTilemap(map);
        expect([grid.cost(0, 0), grid.cost(1, 0), grid.cost(2, 0)]).toEqual([6, 2, 4]);
    });

    it("refuses a map without tiles", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tileset()] });
        expect(() => NavGrid.fromTilemap(map)).toThrow(RangeError);
    });
});

describe("NavGrid.syncWith", () => {
    it("reads again only what changed, after layer.set, clear and a new layer", () => {
        const map = makeMap("top-left", true);
        const grid = NavGrid.fromTilemap(map, { bounds: { column: 0, row: 0, width: 40, height: 40 } });
        const version = grid.version;
        grid.syncWith(map);
        expect(grid.version).toBe(version);

        map.layer("ground").set(20, 30, WALL);
        grid.syncWith(map);
        expect(grid.cost(20, 30)).toBe(Infinity);
        expect(grid.changedSince(version)).toEqual({ column0: 16, row0: 16, column1: 31, row1: 31 });

        map.layer("ground").set(20, 30, 0);
        grid.syncWith(map);
        expect(grid.cost(20, 30)).toBe(1);

        map.layer("ground").clear();
        grid.syncWith(map);
        expect(grid.cost(3, 6)).toBe(1);
        expect(grid.cost(5, 7)).toBe(3);

        map.layer("rocks").set(1, 1, WALL);
        grid.syncWith(map);
        expect(grid.blocked(1, 1)).toBe(true);
    });

    it("follows a map whose rows go up", () => {
        const map = makeMap("bottom-left", true);
        const grid = NavGrid.fromTilemap(map, { bounds: { column: 0, row: 0, width: 20, height: 20 } });
        map.layer("ground").set(18, 2, WALL);
        grid.syncWith(map);
        const center = map.tileToWorld(18, 2);
        const cell = grid.worldToCell(center.x, center.y);
        expect(grid.blocked(cell.column, cell.row)).toBe(true);
        expect(cell).toEqual({ column: 18, row: 17 });
    });

    it("refuses a map it was not made from", () => {
        const grid = new NavGrid({ columns: 2, rows: 2 });
        expect(() => grid.syncWith(makeMap("top-left", true))).toThrow(/fromTilemap/);
    });
});
