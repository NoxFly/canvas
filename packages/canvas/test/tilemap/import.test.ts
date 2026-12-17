/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { deflateSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import "../helpers/env";
import {
    FLIP_H,
    FLIP_V,
    type LdtkLevelData,
    type LdtkProjectData,
    type LdtkTile,
    type MapObject,
    parseLdtk,
    parseTiled,
    spawnObjects,
    type TiledMapData,
    tileColliders,
} from "../../src/tilemap/index";
import { createWorld } from "../../src/world/index";
import { picture } from "./picture";

/** Tile ids (32 bits, little endian) of a layer, as Tiled writes them in base64. */
function base64Of(ids: number[]): string {
    const bytes = Buffer.alloc(ids.length * 4);

    ids.forEach((id, i) => {
        bytes.writeUInt32LE(id >>> 0, i * 4);
    });

    return bytes.toString("base64");
}

const GZIP = (ids: number[]): string => gzipSync(Buffer.from(base64Of(ids), "base64")).toString("base64");
const ZLIB = (ids: number[]): string => deflateSync(Buffer.from(base64Of(ids), "base64")).toString("base64");

const IMAGES = { "tiles.png": picture() };

function tiledMap(extra: Partial<TiledMapData> = {}): TiledMapData {
    return {
        orientation: "orthogonal",
        width: 4,
        height: 2,
        tilewidth: 16,
        tileheight: 16,
        layers: [],
        tilesets: [
            { firstgid: 1, name: "t", image: "tiles.png", tilewidth: 16, tileheight: 16, tilecount: 8, columns: 4 },
        ],
        ...extra,
    };
}

describe("parseTiled", () => {
    it("reads a CSV layer: ids, opacity, visibility, parallax and tint", async () => {
        const result = await parseTiled(
            tiledMap({
                layers: [
                    {
                        type: "tilelayer",
                        name: "ground",
                        opacity: 0.5,
                        visible: false,
                        parallaxx: 0.5,
                        tintcolor: "#80ff0000",
                        data: [1, 2, 0, 0, 0, 0, 3, 4],
                    },
                ],
            }),
            { images: IMAGES },
        );
        const ground = result.tilemap.layer("ground");
        expect(ground.get(0, 0)).toBe(1);
        expect(ground.get(1, 0)).toBe(2);
        expect(ground.get(2, 0)).toBe(0);
        expect(ground.get(3, 1)).toBe(4);
        expect(ground).toMatchObject({ opacity: 0.5, visible: false, parallax: { x: 0.5, y: 1 }, tint: "#ff0000" });
        expect(result.bounds).toEqual({ column: 0, row: 0, width: 4, height: 2 });
        expect(result.tilesets[0]?.count).toBe(8);
    });

    it("keeps the flip bits of the ids", async () => {
        const id = (3 | FLIP_H | FLIP_V) >>> 0;
        const result = await parseTiled(
            tiledMap({ layers: [{ type: "tilelayer", name: "a", data: [id, 0, 0, 0, 0, 0, 0, 0] }] }),
            { images: IMAGES },
        );
        expect(result.tilemap.layer("a").get(0, 0)).toBe(id);
    });

    it("decodes base64, plain, gzip and zlib", async () => {
        const ids = [5, 6, 7, 8, 1, 2, 3, 4];
        const layers = [
            { type: "tilelayer" as const, name: "plain", encoding: "base64" as const, data: base64Of(ids) },
            {
                type: "tilelayer" as const,
                name: "gzip",
                encoding: "base64" as const,
                compression: "gzip" as const,
                data: GZIP(ids),
            },
            {
                type: "tilelayer" as const,
                name: "zlib",
                encoding: "base64" as const,
                compression: "zlib" as const,
                data: ZLIB(ids),
            },
        ];
        const result = await parseTiled(tiledMap({ layers }), { images: IMAGES });

        for (const name of ["plain", "gzip", "zlib"]) {
            expect(result.tilemap.layer(name).get(0, 0)).toBe(5);
            expect(result.tilemap.layer(name).get(3, 1)).toBe(4);
        }
    });

    it("refuses zstd with the way out", async () => {
        const layers = [
            {
                type: "tilelayer" as const,
                name: "z",
                encoding: "base64" as const,
                compression: "zstd" as const,
                data: "AAAA",
            },
        ];
        await expect(parseTiled(tiledMap({ layers }), { images: IMAGES })).rejects.toThrow(/zstd.*Base64 \(zlib\)/);
    });

    it("reads an infinite map by chunks, negative ones included", async () => {
        const result = await parseTiled(
            tiledMap({
                infinite: true,
                layers: [
                    {
                        type: "tilelayer",
                        name: "world",
                        chunks: [
                            { x: -2, y: -1, width: 2, height: 2, data: [1, 0, 0, 2] },
                            { x: 16, y: 0, width: 2, height: 1, data: [3, 4] },
                        ],
                    },
                ],
            }),
            { images: IMAGES },
        );
        const layer = result.tilemap.layer("world");
        expect(layer.get(-2, -1)).toBe(1);
        expect(layer.get(-1, 0)).toBe(2);
        expect(layer.get(17, 0)).toBe(4);
        expect(result.bounds).toEqual({ column: -2, row: -1, width: 20, height: 2 });
    });

    it("flattens the groups, folding in their opacity, and names duplicates apart", async () => {
        const result = await parseTiled(
            tiledMap({
                layers: [
                    {
                        type: "group",
                        name: "far",
                        opacity: 0.5,
                        parallaxx: 0.5,
                        layers: [{ type: "tilelayer", name: "hills", opacity: 0.5, data: [1, 0, 0, 0, 0, 0, 0, 0] }],
                    },
                    { type: "tilelayer", name: "a", data: [] },
                    { type: "tilelayer", name: "a", data: [] },
                ],
            }),
            { images: IMAGES },
        );
        expect(result.tilemap.layer("far/hills")).toMatchObject({ opacity: 0.25, parallax: { x: 0.5, y: 1 } });
        expect(result.tilemap.hasLayer("a")).toBe(true);
        expect(result.tilemap.hasLayer("a 2")).toBe(true);
        expect(result.tilemap.layers.map(layer => layer.name)).toEqual(["far/hills", "a", "a 2"]);
    });

    it("takes an external tileset, from the address beside the map", async () => {
        const map = tiledMap({ tilesets: [{ firstgid: 10, source: "sets/ground.tsj" } as never] });
        const tileset = {
            name: "ground",
            image: "../pics/tiles.png",
            tilewidth: 16,
            tileheight: 16,
            tilecount: 8,
            columns: 4,
        };
        const result = await parseTiled(map, {
            url: "levels/one.tmj",
            tilesets: { "levels/sets/ground.tsj": tileset },
            images: { "levels/sets/../pics/tiles.png": picture() },
        });
        expect(result.tilesets[0]?.firstGid).toBe(10);
        await expect(parseTiled(map, { url: "levels/one.tmj", images: {} })).rejects.toThrow(/was not given/);
    });

    it("reads tile properties, animations (ms to s) and solid shapes", async () => {
        const map = tiledMap({
            tilesets: [
                {
                    firstgid: 1,
                    image: "tiles.png",
                    tilewidth: 16,
                    tileheight: 16,
                    tilecount: 8,
                    columns: 4,
                    tiles: [
                        { id: 0, properties: [{ name: "solid", type: "bool", value: true }] },
                        {
                            id: 1,
                            class: "water",
                            animation: [
                                { tileid: 1, duration: 250 },
                                { tileid: 2, duration: 500 },
                            ],
                        },
                        { id: 2, objectgroup: { objects: [{ id: 1, x: 0, y: 0, width: 16, height: 16 }] } },
                        { id: 3, objectgroup: { objects: [{ id: 2, x: 0, y: 8, width: 16, height: 8 }] } },
                        { id: 4, properties: [{ name: "solid", type: "bool", value: false }] },
                    ],
                },
            ],
        });
        const { tilesets } = await parseTiled(map, { images: IMAGES });
        const [tiles] = tilesets;
        expect(tiles?.solid(1)).toBe(true);
        expect(tiles?.props(2)?.properties).toEqual({ class: "water" });
        expect(tiles?.frameAt(2, 0.3)).toBe(2);
        expect(tiles?.frameAt(2, 0.1)).toBe(1);
        expect(tiles?.solid(3)).toBe(true);
        expect(tiles?.solid(4)).toBe(false);
        expect(tiles?.solid(5)).toBe(false);
    });

    it("turns the objects into data in world units", async () => {
        const result = await parseTiled(
            tiledMap({
                properties: [{ name: "title", type: "string", value: "One" }],
                layers: [
                    {
                        type: "objectgroup",
                        name: "things",
                        objects: [
                            {
                                id: 1,
                                name: "box",
                                class: "crate",
                                x: 10,
                                y: 20,
                                width: 8,
                                height: 4,
                                properties: [{ name: "hp", type: "int", value: 3 }],
                            },
                            { id: 2, name: "spot", type: "start", x: 5, y: 6, point: true },
                            {
                                id: 3,
                                x: 0,
                                y: 0,
                                polygon: [
                                    { x: 0, y: 0 },
                                    { x: 4, y: 0 },
                                    { x: 4, y: 4 },
                                ],
                            },
                            { id: 4, x: 16, y: 32, width: 16, height: 16, gid: 7 },
                            { id: 5, x: 0, y: 0, width: 10, height: 10, rotation: 90 },
                            { id: 6, x: 0, y: 0, width: 4, height: 4, ellipse: true, visible: false },
                        ],
                    },
                ],
            }),
            { images: IMAGES },
        );
        const [box, spot, polygon, tile, turned, ellipse] = result.objects;
        expect(result.properties).toEqual({ title: "One" });
        expect(box).toMatchObject({
            id: 1,
            name: "box",
            type: "crate",
            x: 14,
            y: -22,
            width: 8,
            height: 4,
            shape: "rect",
            layer: "things",
            properties: { hp: 3 },
        });
        expect(spot).toMatchObject({ type: "start", x: 5, y: -6, shape: "point" });
        expect(polygon?.points).toEqual([
            { x: 0, y: -0 },
            { x: 4, y: -0 },
            { x: 4, y: -4 },
        ]);
        expect(polygon?.shape).toBe("polygon");
        // a tile object stands on its bottom-left corner
        expect(tile).toMatchObject({ shape: "tile", tile: 7, x: 24, y: -24 });
        // 90 degrees clockwise around the top-left corner: the center of a 10 × 10 box goes from (5, 5) to (-5, 5)
        expect(turned?.x).toBeCloseTo(-5);
        expect(turned?.y).toBeCloseTo(-5);
        expect(turned?.rotation).toBeCloseTo(-Math.PI / 2);
        expect(ellipse).toMatchObject({ shape: "ellipse", visible: false });
    });

    it("refuses what it cannot draw: isometric maps and collections of images", async () => {
        await expect(parseTiled(tiledMap({ orientation: "isometric" }), { images: IMAGES })).rejects.toThrow(
            /isometric/,
        );
        const collection = tiledMap({ tilesets: [{ firstgid: 1, name: "c", tilewidth: 16, tileheight: 16 }] });
        await expect(parseTiled(collection, { images: IMAGES })).rejects.toThrow(/collection of images/);
        await expect(parseTiled(tiledMap(), { images: {} })).rejects.toThrow(/was not given/);
    });

    it("makes colliders of the tiles that are solid", async () => {
        const map = tiledMap({
            tilesets: [
                {
                    firstgid: 1,
                    image: "tiles.png",
                    tilewidth: 16,
                    tileheight: 16,
                    tilecount: 8,
                    columns: 4,
                    tiles: [{ id: 0, properties: [{ name: "solid", type: "bool", value: true }] }],
                },
            ],
            layers: [{ type: "tilelayer", name: "ground", data: [1, 1, 0, 0, 1, 1, 1, 1] }],
        });
        const { tilemap } = await parseTiled(map, { images: IMAGES });
        expect(tileColliders(tilemap.layer("ground"))).toHaveLength(2);
    });
});

describe("spawnObjects", () => {
    it("calls the factory of each type, then the default one, and skips the rest", () => {
        const world = createWorld();
        const base = {
            name: "",
            width: 0,
            height: 0,
            rotation: 0,
            shape: "point" as const,
            visible: true,
            layer: "l",
            properties: {},
        };
        const objects = [
            { ...base, id: 1, type: "coin", x: 1, y: 2 },
            { ...base, id: 2, type: "coin", x: 3, y: 4 },
            { ...base, id: 3, type: "door", x: 5, y: 6 },
            { ...base, id: 4, type: "none", x: 0, y: 0 },
        ];
        const seen: string[] = [];
        const made = spawnObjects(world, objects, {
            coin: (o: MapObject) => world.spawn({ x: o.x, y: o.y }),
            "*": (o: MapObject): undefined => {
                seen.push(o.type);
            },
        });
        expect(made).toHaveLength(2);
        expect(made[1]?.x).toBe(3);
        expect(seen).toEqual(["door", "none"]);
        expect(spawnObjects(world, objects, { door: (o: MapObject) => world.spawn({ x: o.x }) })).toHaveLength(1);
    });
});

function ldtk(extra: Partial<LdtkProjectData> = {}): LdtkProjectData {
    return {
        defs: {
            tilesets: [
                {
                    uid: 1,
                    identifier: "Tiles",
                    relPath: "tiles.png",
                    pxWid: 64,
                    pxHei: 32,
                    tileGridSize: 16,
                    enumTags: [{ enumValueId: "Solid", tileIds: [0, 1] }],
                    customData: [{ tileId: 5, data: "solid" }],
                },
            ],
        },
        levels: [
            {
                identifier: "Level_0",
                pxWid: 64,
                pxHei: 32,
                __bgColor: "#102030",
                fieldInstances: [{ __identifier: "title", __type: "String", __value: "Meadow" }],
                layerInstances: [
                    {
                        __identifier: "Things",
                        __type: "Entities",
                        __cWid: 4,
                        __cHei: 2,
                        __gridSize: 16,
                        entityInstances: [
                            {
                                __identifier: "Door",
                                __pivot: [0.5, 1],
                                iid: "abc",
                                px: [32, 32],
                                width: 16,
                                height: 32,
                                fieldInstances: [
                                    { __identifier: "target", __type: "String", __value: "Level_1" },
                                    { __identifier: "spot", __type: "Point", __value: { cx: 1, cy: 0 } },
                                ],
                            },
                        ],
                    },
                    {
                        __identifier: "Ground",
                        __type: "IntGrid",
                        __cWid: 4,
                        __cHei: 2,
                        __gridSize: 16,
                        __opacity: 0.8,
                        __tilesetDefUid: 1,
                        intGridCsv: [0, 0, 0, 0, 1, 1, 0, 1],
                        autoLayerTiles: [
                            { px: [0, 16], t: 0, f: 0 },
                            { px: [16, 16], t: 1, f: 1 },
                            { px: [16, 16], t: 4, f: 3 },
                        ],
                    },
                    {
                        __identifier: "Back",
                        __type: "Tiles",
                        __cWid: 4,
                        __cHei: 2,
                        __gridSize: 16,
                        __tilesetDefUid: 1,
                        gridTiles: [{ px: [0, 0], t: 2, f: 0 }],
                    },
                ],
            },
            {
                identifier: "Level_1",
                pxWid: 32,
                pxHei: 32,
                externalRelPath: "world/Level_1.ldtkl",
                layerInstances: null,
            },
        ],
        ...extra,
    };
}

describe("parseLdtk", () => {
    it("makes the tilesets, with the enum tags and custom data as properties and solid tiles", async () => {
        const project = parseLdtk(ldtk(), { images: IMAGES });
        expect(project.levels).toEqual(["Level_0", "Level_1"]);
        const [tiles] = project.tilesets;
        expect(tiles?.firstGid).toBe(1);
        expect(tiles?.solid(1)).toBe(true);
        expect(tiles?.solid(6)).toBe(true);
        expect(tiles?.solid(3)).toBe(false);
        expect(tiles?.props(1)?.properties).toEqual({ tags: ["Solid"] });
    });

    it("reads a level: layers in LDtk's order, stacked tiles, flips, hidden IntGrid", async () => {
        const project = parseLdtk(ldtk(), { images: IMAGES });
        const level = await project.level("Level_0");
        const { tilemap } = level;
        // LDtk lists the top layer first: the first one listed is drawn last
        expect(tilemap.layers.map(layer => layer.name)).toEqual(["Back", "Ground", "Ground.grid", "Ground (2)"]);
        expect(tilemap.layer("Back").get(0, 0)).toBe(3);
        expect(tilemap.layer("Ground").get(0, 1)).toBe(1);
        expect(tilemap.layer("Ground").get(1, 1)).toBe((2 | FLIP_H) >>> 0);
        expect(tilemap.layer("Ground (2)").get(1, 1)).toBe((5 | FLIP_H | FLIP_V) >>> 0);
        expect(tilemap.layer("Ground").opacity).toBe(0.8);
        const grid = tilemap.layer("Ground.grid");
        expect(grid.visible).toBe(false);
        expect(grid.get(0, 1)).toBe(1);
        expect(grid.get(2, 1)).toBe(0);
        expect(tileColliders(grid, { solid: (id: number): boolean => id === 1 })).toHaveLength(2);
        expect(level).toMatchObject({
            name: "Level_0",
            width: 64,
            height: 32,
            background: "#102030",
            properties: { title: "Meadow" },
        });
        // a fresh map at each call
        expect((await project.level("Level_0")).tilemap).not.toBe(tilemap);
    });

    it("turns the entities into data: pivot, fields and points in world units", async () => {
        const level = await parseLdtk(ldtk(), { images: IMAGES }).level("Level_0");
        expect(level.entities).toHaveLength(1);
        expect(level.entities[0]).toMatchObject({
            id: "abc",
            name: "Door",
            type: "Door",
            // its feet are at (32, 32): the box is 16 × 32 over them
            x: 32,
            y: -16,
            width: 16,
            height: 32,
            layer: "Things",
            properties: { target: "Level_1", spot: { x: 24, y: -8 } },
        });
    });

    it("reads an external level on demand, and says when it cannot", async () => {
        const external = { identifier: "Level_1", pxWid: 32, pxHei: 32, layerInstances: [] };
        const paths: string[] = [];
        const project = parseLdtk(ldtk(), {
            images: IMAGES,
            loadLevel: async (path: string): Promise<LdtkLevelData> => {
                paths.push(path);
                return external;
            },
        });
        expect((await project.level("Level_1")).name).toBe("Level_1");
        expect(paths).toEqual(["world/Level_1.ldtkl"]);
        await expect(parseLdtk(ldtk(), { images: IMAGES }).level("Level_1")).rejects.toThrow(/own file/);
        await expect(project.level("Nope")).rejects.toThrow(/no level "Nope"/);
    });

    it("lets the game decide which tiles are solid", async () => {
        const project = parseLdtk(ldtk(), {
            images: IMAGES,
            solid: (tile: LdtkTile): boolean => tile.data === "solid",
        });
        expect(project.tilesets[0]?.solid(1)).toBe(false);
        expect(project.tilesets[0]?.solid(6)).toBe(true);
    });

    it("asks for the picture of a tileset", () => {
        expect(() => parseLdtk(ldtk(), { images: {} })).toThrow(/was not given/);
    });
});
