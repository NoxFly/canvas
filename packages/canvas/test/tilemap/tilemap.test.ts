/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import "../helpers/env";
import { FLIP_D, FLIP_H, FLIP_V, Tilemap, Tileset } from "../../src/tilemap/index";
import { picture } from "./picture";

function empty(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = 0;
    canvas.height = 0;
    return canvas;
}

describe("Tileset", () => {
    it("cuts a picture in a grid and numbers the ids from firstGid", () => {
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16 });
        expect(tiles.count).toBe(8);
        expect(tiles.columns).toBe(4);
        expect(tiles.gid(0)).toBe(1);
        expect(tiles.has(0)).toBe(false);
        expect(tiles.has(8)).toBe(true);
        expect(tiles.has(9)).toBe(false);
        expect(tiles.indexOf(tiles.gid(5))).toBe(5);

        const second = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, firstGid: 100, count: 3 });
        expect(second.count).toBe(3);
        expect(second.has(102)).toBe(true);
        expect(second.has(103)).toBe(false);
    });

    it("keeps the flips out of the id", () => {
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16 });
        const id = (tiles.gid(2) | FLIP_H | FLIP_V | FLIP_D) >>> 0;
        expect(tiles.has(id)).toBe(true);
        expect(tiles.indexOf(id)).toBe(2);
    });

    it("says which tiles are solid, and plays animations from the time", () => {
        const tiles = Tileset.grid(picture(), {
            tileWidth: 16,
            tileHeight: 16,
            tiles: {
                1: { solid: true, properties: { kind: "wall" } },
                4: {
                    animation: [
                        { tile: 4, duration: 0.5 },
                        { tile: 5, duration: 0.25 },
                    ],
                },
            },
        });
        expect(tiles.solid(tiles.gid(1))).toBe(true);
        expect(tiles.solid(tiles.gid(0))).toBe(false);
        expect(tiles.props(tiles.gid(1))?.properties).toEqual({ kind: "wall" });
        expect(tiles.animated(tiles.gid(4))).toBe(true);
        expect(tiles.animated(tiles.gid(1))).toBe(false);
        expect(tiles.frameAt(tiles.gid(1), 9)).toBe(1);
        expect(tiles.frameAt(tiles.gid(4), 0)).toBe(4);
        expect(tiles.frameAt(tiles.gid(4), 0.49)).toBe(4);
        expect(tiles.frameAt(tiles.gid(4), 0.5)).toBe(5);
        expect(tiles.frameAt(tiles.gid(4), 0.75)).toBe(4);
        expect(tiles.frameAt(tiles.gid(4), -0.1)).toBe(5);
    });

    it("refuses an empty picture, a null size and a null duration", () => {
        expect(() => Tileset.grid(empty(), { tileWidth: 16, tileHeight: 16 })).toThrow(/not loaded/);
        expect(() => Tileset.grid(picture(), { tileWidth: 0, tileHeight: 16 })).toThrow(RangeError);
        expect(() =>
            Tileset.grid(picture(), {
                tileWidth: 16,
                tileHeight: 16,
                tiles: { 0: { animation: [{ tile: 1, duration: 0 }] } },
            }),
        ).toThrow(RangeError);
    });

    it("skips the margin and the spacing", () => {
        const canvas = document.createElement("canvas");
        canvas.width = 2 + 3 * 8 + 2 * 1;
        canvas.height = 2 + 8;
        const tiles = Tileset.grid(canvas, { tileWidth: 8, tileHeight: 8, margin: 1, spacing: 1 });
        expect(tiles.columns).toBe(3);
        expect(tiles.count).toBe(3);
        expect(tiles.sheet.frame(1)).toMatchObject({ x: 10, y: 1, width: 8, height: 8 });
    });

    it("extrudes: a copy of the picture where each tile has its own edge around it", () => {
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, extrude: 1 });
        expect(tiles.count).toBe(8);
        expect(tiles.sheet.frame(0)).toMatchObject({ x: 1, y: 1, width: 16, height: 16 });
        expect(tiles.sheet.frame(5)).toMatchObject({ x: 18 + 1, y: 18 + 1 });
        expect(tiles.sheet.image).not.toBeUndefined();
    });
});

describe("Tilemap geometry", () => {
    const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16 });

    it("refuses a null cell size", () => {
        expect(() => new Tilemap({ tileWidth: 0, tileHeight: 16, tilesets: [tiles] })).toThrow(RangeError);
    });

    it("puts the top-left corner of the cell (0, 0) on the origin, rows going down", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });
        expect(map.tileBounds(0, 0)).toMatchObject({ x: 0, y: -16, width: 16, height: 16 });
        expect(map.tileBounds(2, 3)).toMatchObject({ x: 32, y: -64 });
        expect(map.tileToWorld(1, 1)).toEqual({ x: 24, y: -24 });
        expect(map.worldToTile(24, -24)).toEqual({ column: 1, row: 1 });
        expect(map.worldToTile(-1, 1)).toEqual({ column: -1, row: -1 });
    });

    it("in a Y-down space, the rows go down the screen too", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], yUp: false });
        expect(map.tileBounds(0, 0)).toMatchObject({ x: 0, y: 0 });
        expect(map.tileBounds(0, 2)).toMatchObject({ y: 32 });
        expect(map.worldToTile(8, 40)).toEqual({ column: 0, row: 2 });
    });

    it("centers the cell (0, 0) on the origin", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], origin: "center" });
        expect(map.tileToWorld(0, 0)).toEqual({ x: 0, y: 0 });
        expect(map.tileToWorld(1, 1)).toEqual({ x: 16, y: -16 });
        expect(map.worldToTile(7, 7)).toEqual({ column: 0, row: 0 });
        expect(map.worldToTile(9, -9)).toEqual({ column: 1, row: 1 });
    });

    it("bottom-left: the rows go up", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], origin: "bottom-left" });
        expect(map.tileBounds(0, 0)).toMatchObject({ x: 0, y: 0 });
        expect(map.tileBounds(0, 2)).toMatchObject({ y: 32 });
        expect(map.worldToTile(8, 40)).toEqual({ column: 0, row: 2 });
        expect(map.worldToTile(8, -1)).toEqual({ column: 0, row: -1 });
    });

    it("every origin converts back: worldToTile(tileToWorld(c, r)) is (c, r)", () => {
        for (const origin of ["top-left", "center", "bottom-left"] as const) {
            for (const yUp of [true, false]) {
                const map = new Tilemap({ tileWidth: 16, tileHeight: 8, tilesets: [tiles], origin, yUp });

                for (const [column, row] of [
                    [0, 0],
                    [5, -3],
                    [-7, 4],
                ] as const) {
                    const p = map.tileToWorld(column, row);
                    expect(map.worldToTile(p.x, p.y)).toEqual({ column, row });
                }
            }
        }
    });

    it("gives the cells a rectangle touches, with a margin", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });
        expect(map.tileRange({ x: 0, y: -32, width: 32, height: 32 })).toEqual({
            column0: 0,
            row0: 0,
            column1: 2,
            row1: 2,
        });
        expect(map.tileRange({ x: 1, y: -31, width: 30, height: 30 }, 1)).toEqual({
            column0: -1,
            row0: -1,
            column1: 2,
            row1: 2,
        });
    });

    it("finds the tileset of an id, the last firstGid first", () => {
        const other = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, firstGid: 9 });
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles, other] });
        expect(map.tilesetOf(3)).toBe(tiles);
        expect(map.tilesetOf(10)).toBe(other);
        expect(map.tilesetOf(99)).toBeUndefined();
    });

    it("advances the time of its animations", () => {
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });
        expect(map.update(0.25).update(0.25).time).toBe(0.5);
    });
});

describe("Tilemap layers", () => {
    const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16 });
    const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles] });

    it("creates a layer once, then returns it and updates its options", () => {
        const a = map.layer("a", { opacity: 0.5, order: 2 });
        expect(map.layer("a")).toBe(a);
        expect(a.opacity).toBe(0.5);
        map.layer("a", { opacity: 1, visible: false, parallax: 0.5, tint: "#f00" });
        expect(a).toMatchObject({ opacity: 1, visible: false, parallax: { x: 0.5, y: 0.5 } });
        expect(a.tint).toBe("#f00");
        map.layer("b", { order: 1, parallax: { x: 0.25, y: 1 } });
        expect(map.layers.map(layer => layer.name)).toEqual(["b", "a"]);
        expect(map.hasLayer("b")).toBe(true);
        expect(map.removeLayer("b")).toBe(true);
        expect(map.hasLayer("b")).toBe(false);
    });

    it("reads and writes cells over the chunks, negative ones included", () => {
        const layer = map.layer("cells");
        expect(layer.get(3, 3)).toBe(0);
        layer.set(3, 3, 5).set(-1, -1, 6).set(40, -20, 7);
        expect(layer.get(3, 3)).toBe(5);
        expect(layer.get(-1, -1)).toBe(6);
        expect(layer.get(40, -20)).toBe(7);
        expect(layer.count).toBe(3);
        expect([...layer.chunks()]).toHaveLength(3);
        expect(layer.chunk(-1, -1)?.tiles[255]).toBe(6);
        expect(layer.bounds()).toEqual({ column: -1, row: -20, width: 42, height: 24 });
    });

    it("counts the cells set, and counts a rewritten one once", () => {
        const layer = map.layer("count");
        layer.set(0, 0, 1).set(0, 0, 2);
        expect(layer.count).toBe(1);
        layer.set(0, 0, 0);
        expect(layer.count).toBe(0);
        expect(layer.bounds()).toBeNull();
    });

    it("bumps the version of the chunk that changed, and only when it changed", () => {
        const layer = map.layer("version");
        layer.set(0, 0, 1);
        const chunk = layer.chunk(0, 0);
        const before = chunk?.version ?? 0;
        layer.set(0, 0, 1);
        expect(chunk?.version).toBe(before);
        layer.set(1, 0, 1);
        expect(chunk?.version).toBe(before + 1);
    });

    it("fills, pastes and clears", () => {
        const layer = map.layer("blocks");
        layer.fill(2, 2, 3, 2, 4);
        expect(layer.count).toBe(6);
        layer.paste(
            [
                [1, 2, 3],
                [0, 5, 0],
            ],
            10,
            10,
        );
        expect(layer.get(10, 10)).toBe(1);
        expect(layer.get(12, 10)).toBe(3);
        expect(layer.get(11, 11)).toBe(5);
        expect(layer.get(10, 11)).toBe(0);
        const seen: number[] = [];

        layer.forEach((id: number): void => {
            seen.push(id);
        });

        expect(seen).toHaveLength(10);
        layer.clear();
        expect(layer.count).toBe(0);
        expect(layer.get(2, 2)).toBe(0);
    });
});
