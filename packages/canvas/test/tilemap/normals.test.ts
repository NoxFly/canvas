/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import "../helpers/env";
import { clearAssetCache } from "../../src/assets/index";
import {
    type LdtkProjectData,
    loadLdtk,
    loadTiled,
    parseLdtk,
    parseTiled,
    type TiledMapData,
    Tilemap,
    Tileset,
} from "../../src/tilemap/index";
import { normalMap, normalMapOf } from "../../src/webgl/index";
import { type CtxEntry, createGraphics, record } from "../helpers/env";
import { picture } from "./picture";

/** A picture of `width` × `height` pixels. */
function canvasOf(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** The `drawImage` calls made from `source`, without the source. */
function drawsOf(calls: readonly CtxEntry[], source: object): unknown[][] {
    return calls
        .filter((call: CtxEntry): boolean => call[0] === "drawImage" && call[1] === source)
        .map((call: CtxEntry): unknown[] => call.slice(2));
}

/** The normal map declared on the picture of a tileset. */
function normalsOf(tileset: Tileset | undefined): CanvasImageSource | undefined {
    return tileset ? normalMapOf(tileset.sheet.image)?.normals : undefined;
}

/** The address an image was loaded from. */
function srcOf(image: unknown): string | undefined {
    return (image as { src?: string } | undefined)?.src;
}

let warn: MockInstance<(...args: unknown[]) => void>;

beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("Tileset.grid({ normals })", () => {
    it("declares the normal map on the picture of the tileset", () => {
        const normals = picture();
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, normals });
        expect(normalMapOf(tiles.sheet.image)).toEqual({ normals, format: "opengl" });
    });

    it("extrudes the normal map as the picture: the extruded copy gets the copy of its normals", () => {
        const normals = picture();
        let tiles: Tileset | undefined;
        const calls = record(() => {
            tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, extrude: 1, normals });
        });
        const copy = normalsOf(tiles) as HTMLCanvasElement;
        expect(copy).toBeInstanceOf(HTMLCanvasElement);
        expect(copy).not.toBe(normals);
        expect([copy.width, copy.height]).toEqual([4 * 18, 2 * 18]);
        const draws = drawsOf(calls, normals);
        // 8 tiles, each drawn with its 4 sides and 4 corners
        expect(draws).toHaveLength(8 * 9);
        // the tile 5 (column 1, row 1): the tile, then its top edge stretched from its first row
        expect(draws[5 * 9]).toEqual([16, 16, 16, 16, 18 + 1, 18 + 1, 16, 16]);
        expect(draws[5 * 9 + 1]).toEqual([16, 16, 16, 1, 18 + 1, 18, 16, 1]);
        // its bottom-right corner, from its last pixel
        expect(draws[5 * 9 + 8]).toEqual([31, 31, 1, 1, 18 + 17, 18 + 17, 1, 1]);
    });

    it("extrudes a normal map of another resolution at its own scale", () => {
        const normals = canvasOf(128, 64);
        let tiles: Tileset | undefined;
        const calls = record(() => {
            tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, extrude: 1, normals });
        });
        const copy = normalMapOf((tiles as Tileset).sheet.image)?.normals as HTMLCanvasElement;
        expect([copy.width, copy.height]).toEqual([4 * 36, 2 * 36]);
        const draws = drawsOf(calls, normals);
        expect(draws[0]).toEqual([0, 0, 32, 32, 2, 2, 32, 32]);
        // the left edge: one pixel of the normal map, stretched over the two pixels of the extrusion
        expect(draws[3]).toEqual([0, 0, 1, 32, 0, 2, 2, 32]);
        expect(draws[4]).toEqual([31, 0, 1, 32, 34, 2, 2, 32]);
    });

    it("extrudes a normal map declared later on the tileset, and takes it back with null", () => {
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, extrude: 2 });
        const normals = picture();
        const calls = record(() => normalMap(tiles, normals, { format: "directx" }));
        const entry = normalMapOf(tiles.sheet.image);
        expect(entry?.format).toBe("directx");
        expect(entry?.normals).toBeInstanceOf(HTMLCanvasElement);
        expect(entry?.normals).not.toBe(normals);
        expect(drawsOf(calls, normals)).toHaveLength(8 * 9);
        normalMap(tiles, null);
        expect(normalMapOf(tiles.sheet.image)).toBeNull();
    });

    it("refuses a normal map that is not loaded", () => {
        const tiles = Tileset.grid(picture(), { tileWidth: 16, tileHeight: 16, extrude: 1 });
        expect(() => normalMap(tiles, canvasOf(0, 0))).toThrow(/not loaded/);
    });
});

describe("Tilemap.draw with normal maps", () => {
    function setup(normals: boolean): { map: Tilemap; webgl: ReturnType<typeof createGraphics> } {
        const tiles = Tileset.grid(picture(), {
            tileWidth: 16,
            tileHeight: 16,
            ...(normals ? { normals: picture() } : {}),
        });
        const map = new Tilemap({ tileWidth: 16, tileHeight: 16, tilesets: [tiles], yUp: false });
        map.layer("ground").set(0, 0, 1).set(1, 0, 2);
        const webgl = createGraphics(64, 64, 1);
        Object.defineProperty(webgl.renderer, "kind", { value: "webgl" });
        return { map, webgl };
    }

    it('draws the tiles one by one in WebGL instead of "bake", with a warning', () => {
        const { map, webgl } = setup(true);
        map.draw(webgl, { strategy: "bake" });
        expect(map.stats).toMatchObject({ tiles: 2, chunks: 0, baked: 0 });
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"tiles" is used instead'));
    });

    it("still bakes without normal maps, and in Canvas2D", () => {
        const flat = setup(false);
        flat.map.draw(flat.webgl, { strategy: "bake" });
        expect(flat.map.stats).toMatchObject({ tiles: 0, chunks: 1, baked: 1 });

        const lit = setup(true);
        lit.map.draw(createGraphics(64, 64, 1));
        expect(lit.map.stats).toMatchObject({ tiles: 0, chunks: 1, baked: 1 });
        expect(warn).not.toHaveBeenCalled();
    });
});

/** A Tiled map with one embedded tileset. */
function tiledMap(properties?: { name: string; type: string; value: unknown }[]): TiledMapData {
    return {
        orientation: "orthogonal",
        width: 4,
        height: 2,
        tilewidth: 16,
        tileheight: 16,
        layers: [],
        tilesets: [
            {
                firstgid: 1,
                name: "cave",
                image: "art/tiles.png",
                tilewidth: 16,
                tileheight: 16,
                tilecount: 8,
                columns: 4,
                ...(properties ? { properties } : {}),
            },
        ],
    };
}

describe("parseTiled and parseLdtk: normals", () => {
    it("takes the property normals of a Tiled tileset, a file relative to the file that holds the tileset", async () => {
        const normals = picture();
        const map = tiledMap([{ name: "normals", type: "file", value: "art/tiles_n.png" }]);
        const images = { "maps/art/tiles.png": picture(), "maps/art/tiles_n.png": normals };
        const { tilesets } = await parseTiled(map, { url: "maps/one.tmj", images });
        expect(normalMapOf((tilesets[0] as Tileset).sheet.image)?.normals).toBe(normals);
    });

    it("lets the option normals, by tileset name, replace the property", async () => {
        const given = picture();
        const map = tiledMap([{ name: "normals", type: "file", value: "art/tiles_n.png" }]);
        const images = { "art/tiles.png": picture(), "art/tiles_n.png": picture() };
        const { tilesets } = await parseTiled(map, { images, normals: { cave: given } });
        expect(normalMapOf((tilesets[0] as Tileset).sheet.image)?.normals).toBe(given);
    });

    it("warns when the normal map the property names was not given, and draws flat", async () => {
        const map = tiledMap([{ name: "normals", type: "file", value: "art/missing_n.png" }]);
        const { tilesets } = await parseTiled(map, { images: { "art/tiles.png": picture() } });
        expect(normalMapOf((tilesets[0] as Tileset).sheet.image)).toBeNull();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("art/missing_n.png"));
    });

    it("gives an LDtk tileset its normal map by its identifier", () => {
        const normals = picture();
        const project: LdtkProjectData = {
            levels: [],
            defs: {
                tilesets: [
                    { uid: 1, identifier: "Cave", relPath: "tiles.png", pxWid: 64, pxHei: 32, tileGridSize: 16 },
                ],
            },
        };
        const { tilesets } = parseLdtk(project, { images: { "tiles.png": picture() }, normals: { Cave: normals } });
        expect(normalMapOf((tilesets[0] as Tileset).sheet.image)?.normals).toBe(normals);
    });
});

describe("loadTiled and loadLdtk: normals", () => {
    /** Files the fake network serves, by address: JSON for fetch, anything for an image. */
    let files: Record<string, unknown> = {};
    const requested: string[] = [];

    class FakeImage {
        public onload: (() => void) | null = null;
        public onerror: (() => void) | null = null;
        public crossOrigin: string | null = null;
        public width = 64;
        public height = 32;
        #src = "";

        public set src(value: string) {
            this.#src = value;
            requested.push(value);
            queueMicrotask(() => (value in files ? this.onload?.() : this.onerror?.()));
        }

        public get src(): string {
            return this.#src;
        }

        public decode(): Promise<void> {
            return Promise.resolve();
        }
    }

    beforeEach(() => {
        files = {};
        requested.length = 0;
        clearAssetCache();
        vi.stubGlobal("Image", FakeImage);
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string) => {
                const found = url in files;
                return Promise.resolve({
                    ok: found,
                    status: found ? 200 : 404,
                    statusText: found ? "OK" : "Not Found",
                    json: (): Promise<unknown> => Promise.resolve(files[url]),
                });
            }),
        );
    });

    it("loads the file the property normals names with the picture", async () => {
        files = {
            "maps/one.tmj": tiledMap([{ name: "normals", type: "file", value: "art/tiles_n.png" }]),
            "maps/art/tiles.png": 1,
            "maps/art/tiles_n.png": 1,
        };
        const { tilesets } = await loadTiled("maps/one.tmj");
        expect(srcOf(normalsOf(tilesets[0]))).toBe("maps/art/tiles_n.png");
    });

    it("loads a file given by name, relative to the map, in place of the property", async () => {
        files = {
            "maps/one.tmj": tiledMap([{ name: "normals", type: "file", value: "art/tiles_n.png" }]),
            "maps/art/tiles.png": 1,
            "maps/lit/cave_n.png": 1,
        };
        const { tilesets } = await loadTiled("maps/one.tmj", { normals: { cave: "lit/cave_n.png" } });
        expect(srcOf(normalsOf(tilesets[0]))).toBe("maps/lit/cave_n.png");
        expect(requested).not.toContain("maps/art/tiles_n.png");
    });

    it("makes the normal map with a function, given the picture and the size of the tiles, and warns of a typo", async () => {
        files = { "one.tmj": tiledMap(), "art/tiles.png": 1 };
        const made = picture();
        const bake = vi.fn((_image: unknown, _cell: unknown): Promise<HTMLCanvasElement> => Promise.resolve(made));
        const { tilesets } = await loadTiled("one.tmj", { normals: { cave: bake, Cave: bake } });
        expect(bake).toHaveBeenCalledOnce();
        expect(srcOf(bake.mock.calls[0]?.[0])).toBe("art/tiles.png");
        expect(bake.mock.calls[0]?.[1]).toEqual({ width: 16, height: 16 });
        expect(normalMapOf((tilesets[0] as Tileset).sheet.image)?.normals).toBe(made);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"Cave", which the map does not have (cave)'));
    });

    it("loads the normal maps of an LDtk project, by file or by function", async () => {
        const made = picture();
        files = {
            "w/world.ldtk": {
                levels: [],
                defs: {
                    tilesets: [
                        { uid: 1, identifier: "Cave", relPath: "a.png", pxWid: 64, pxHei: 32, tileGridSize: 16 },
                        { uid: 2, identifier: "Moss", relPath: "b.png", pxWid: 64, pxHei: 32, tileGridSize: 8 },
                    ],
                },
            },
            "w/a.png": 1,
            "w/b.png": 1,
            "w/a_n.png": 1,
        };
        const bake = vi.fn((_image: unknown, _cell: unknown): HTMLCanvasElement => made);
        const project = await loadLdtk("w/world.ldtk", { normals: { Cave: "a_n.png", Moss: bake } });
        const [cave, moss] = project.tilesets as Tileset[];
        expect(srcOf(normalsOf(cave))).toBe("w/a_n.png");
        expect(normalsOf(moss)).toBe(made);
        expect(bake.mock.calls[0]?.[1]).toEqual({ width: 8, height: 8 });
    });
});
