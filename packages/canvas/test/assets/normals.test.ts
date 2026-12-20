/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetError, clearAssetCache, type LoaderContext, loadAssets, registerLoader } from "../../src/assets/index";
import { SpriteSheet } from "../../src/index";
import { normalMapOf } from "../../src/webgl/index";

/** Files the fake network serves, by address. */
let files: Record<string, unknown> = {};
const requested: string[] = [];

class FakeImage {
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public crossOrigin: string | null = null;
    public width = 16;
    public height = 16;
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

/** The address of the normal map declared on `image`, or `null`. */
function normalsOf(image: unknown): string | null {
    const entry = normalMapOf(image as CanvasImageSource);
    return entry ? (entry.normals as unknown as FakeImage).src : null;
}

beforeEach(() => {
    files = {};
    requested.length = 0;
    clearAssetCache();
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal(
        "fetch",
        vi.fn((url: string) => {
            requested.push(url);
            const found = url in files;
            return Promise.resolve({
                ok: found,
                status: found ? 200 : 404,
                statusText: found ? "OK" : "Not Found",
                json: (): Promise<unknown> => Promise.resolve(files[url]),
            });
        }),
    );

    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("loadAssets: normals", () => {
    it("loads the normal map of an image beside it, at the same time, and declares it", async () => {
        files = { "a/stone.png": 1, "a/stone_n.png": 1 };
        const { stone } = await loadAssets({ stone: { url: "stone.png", normals: "stone_n.png" } }, { baseUrl: "a" });
        // both files asked for before either has loaded
        expect(requested.slice(0, 2).sort()).toEqual(["a/stone.png", "a/stone_n.png"]);
        expect(normalsOf(stone)).toBe("a/stone_n.png");
    });

    it("declares the normal map of an atlas on its picture, relative to the JSON file", async () => {
        files = {
            "art/hero.json": { frames: { idle: { frame: { x: 0, y: 0, w: 8, h: 8 } } }, meta: { image: "hero.png" } },
            "art/hero.png": 1,
            "art/hero_n.png": 1,
        };
        const { hero } = await loadAssets({ hero: { url: "art/hero.json", normals: "hero_n.png" } });
        expect(hero).toBeInstanceOf(SpriteSheet);
        expect(normalsOf((hero as SpriteSheet).image)).toBe("art/hero_n.png");
    });

    it("makes the normal map with a function once the picture is loaded", async () => {
        files = { "hero.png": 1 };
        const made = document.createElement("canvas");
        const bake = vi.fn((_image: unknown): Promise<HTMLCanvasElement> => Promise.resolve(made));
        const { hero } = await loadAssets({ hero: { url: "hero.png", normals: bake } });
        expect(bake).toHaveBeenCalledWith(hero);
        expect(normalMapOf(hero as unknown as CanvasImageSource)?.normals).toBe(made);
    });

    it("fails an entry that is neither an image nor an atlas, or whose normal map is missing", async () => {
        files = { "notes.json": { speed: 1 }, "a.png": 1 };
        const data = loadAssets({ data: { url: "notes.json", normals: "n.png" } });
        await expect(data).rejects.toThrow(AssetError);
        await expect(data).rejects.toThrow('the option "normals" is for images and atlases, not for a "json"');
        await expect(loadAssets({ a: { url: "a.png", normals: "a_n.png" } })).rejects.toThrow("a_n.png");
    });

    it("forgets the normal map on unload, and loads it again after", async () => {
        files = { "a.png": 1, "a_n.png": 1 };
        const bundle = loadAssets({ a: { url: "a.png", normals: "a_n.png" } });
        const { a } = await bundle;
        expect(normalsOf(a)).toBe("a_n.png");
        bundle.unload("a");
        expect(normalsOf(a)).toBeNull();
        requested.length = 0;
        await loadAssets({ a: { url: "a.png", normals: "a_n.png" } });
        expect(requested.sort()).toEqual(["a.png", "a_n.png"]);
    });

    it("declares the normal map of an entry loaded by another file (loadEntry of a scene file)", async () => {
        files = { "levels/one.scene": 1, "levels/art/wall.png": 1, "levels/art/wall_n.png": 1 };
        registerLoader(
            "scene",
            ["scene"],
            (context: LoaderContext): Promise<unknown> =>
                context.loadEntry({ url: "art/wall.png", normals: "wall_n.png" }),
        );
        const { wall } = await loadAssets({ wall: { url: "levels/one.scene", type: "scene" as never } });
        expect(normalsOf(wall)).toBe("levels/art/wall_n.png");
    });
});
