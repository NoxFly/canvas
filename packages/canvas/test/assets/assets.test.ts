/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    AssetError,
    type AssetKinds,
    clearAssetCache,
    loadAssets,
    loadingScreen,
    registerLoader,
} from "../../src/assets/index";
import type { Graphics, Sketch } from "../../src/index";
import { SpriteSheet } from "../../src/index";
import { createGraphics } from "../helpers/env";

/** Files the fake network serves, by address. */
let files: Record<string, unknown> = {};
const requested: string[] = [];
const decorated: string[] = [];

class FakeImage {
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public crossOrigin: string | null = null;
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

class FakeFontFace {
    public readonly family: string;
    public readonly source: string;

    public constructor(family: string, source: string) {
        this.family = family;
        this.source = source;
    }

    public load(): Promise<this> {
        return Promise.resolve(this);
    }
}

beforeEach(() => {
    files = {};
    requested.length = 0;
    decorated.length = 0;
    clearAssetCache();
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("FontFace", FakeFontFace);
    Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { add: (face: FakeFontFace): number => decorated.push(face.family), delete: (): boolean => true },
    });
    vi.stubGlobal(
        "fetch",
        vi.fn((url: string) => {
            requested.push(url);
            const found = url in files;
            const body = files[url];
            return Promise.resolve({
                ok: found,
                status: found ? 200 : 404,
                statusText: found ? "OK" : "Not Found",
                json: () => Promise.resolve(body),
                text: () => Promise.resolve(String(body)),
            });
        }),
    );

    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("loadAssets", () => {
    it("loads each entry by the kind its extension gives", async () => {
        files = {
            "a/hero.png": 1,
            "a/notes.txt": "hello",
            "a/data.json": { speed: 3 },
            "a/Pixel.woff2": 1,
        };
        const assets = await loadAssets(
            { hero: "hero.png", notes: "notes.txt", data: "data.json", font: "Pixel.woff2" },
            { baseUrl: "a" },
        );
        expect(assets.hero).toBeInstanceOf(FakeImage);
        expect(assets.notes).toBe("hello");
        expect(assets.data).toEqual({ speed: 3 });
        expect(assets.font).toBeInstanceOf(FakeFontFace);
        expect(decorated).toEqual(["Pixel"]);
    });

    it("adds a font to the font set of a worker, where there is no document, and takes it back on unload", async () => {
        files = { "Pixel.woff2": 1 };
        const added: string[] = [];
        const removed: string[] = [];
        vi.stubGlobal("document", undefined);
        vi.stubGlobal("fonts", {
            add: (face: FakeFontFace): number => added.push(face.family),
            delete: (face: FakeFontFace): number => removed.push(face.family),
        });
        const bundle = loadAssets({ font: "Pixel.woff2" });
        await bundle;
        bundle.unload("font");
        expect(added).toEqual(["Pixel"]);
        expect(removed).toEqual(["Pixel"]);
    });

    it("types what it loads from the manifest", async () => {
        files = { "x.png": 1, "y.txt": "t" };
        const assets = await loadAssets({
            image: "x.png",
            text: { url: "y.txt" },
            forced: { url: "x.png", type: "image" },
        });
        const image: AssetKinds["image"] = assets.image;
        const text: string = assets.text;
        const forced: AssetKinds["image"] = assets.forced;
        expect([image, text, forced].length).toBe(3);
    });

    it("reads an atlas from its JSON, its picture being found beside it", async () => {
        files = {
            "art/hero.json": {
                frames: { idle: { frame: { x: 0, y: 0, w: 8, h: 8 } } },
                meta: { image: "hero.png" },
            },
            "art/hero.png": 1,
        };
        const spy = vi.spyOn(SpriteSheet, "atlas");
        const { hero } = await loadAssets({ hero: "art/hero.json" });
        expect(hero).toBeInstanceOf(SpriteSheet);
        expect(requested).toContain("art/hero.png");
        expect(spy).toHaveBeenCalledTimes(1);
    });

    it("keeps a JSON file that is not an atlas as data, and any file when the type says json", async () => {
        files = { "level.json": { frames: [1, 2] }, "n.json": { meta: {} } };
        const loaded = await loadAssets({ level: { url: "level.json", type: "json" }, other: "n.json" });
        expect(loaded.level).toEqual({ frames: [1, 2] });
        expect(loaded.other).toEqual({ meta: {} });
    });

    it("loads an atlas given as such, with the picture named by the entry", async () => {
        const frames = [{ filename: "a", frame: { x: 0, y: 0, w: 2, h: 2 } }];
        files = { "h.json": { frames }, "bare.json": { frames }, "sheet/h.png": 1 };
        const { hero } = await loadAssets({ hero: { url: "h.json", type: "atlas", image: "sheet/h.png" } });
        expect((hero as SpriteSheet).names).toEqual(["a"]);
        await expect(loadAssets({ hero: { url: "bare.json", type: "atlas" } })).rejects.toThrow("names no picture");
    });

    it("applies the base url to the relative addresses only", async () => {
        files = { "base/a.png": 1, "/b.png": 1, "https://x.test/c.png": 1 };
        await loadAssets({ a: "a.png", b: "/b.png", c: "https://x.test/c.png" }, { baseUrl: "base" });
        expect(requested.sort()).toEqual(["/b.png", "base/a.png", "https://x.test/c.png"]);
    });

    it("follows the progress, file after file", async () => {
        files = { "a.png": 1, "b.png": 1 };
        const seen: number[] = [];
        const bundle = loadAssets(
            { a: "a.png", b: "b.png" },
            { onProgress: (progress: number): number => seen.push(progress) },
        );
        expect([bundle.total, bundle.progress, bundle.done]).toEqual([2, 0, false]);
        await bundle;
        expect(seen).toEqual([0.5, 1]);
        expect([bundle.loaded, bundle.progress, bundle.done]).toEqual([2, 1, true]);
        expect(bundle.get("a")).toBeInstanceOf(FakeImage);
    });

    it("is done at once for an empty manifest", async () => {
        const bundle = loadAssets({});
        expect([bundle.progress, bundle.done]).toEqual([1, true]);
        expect(await bundle).toEqual({});
    });

    it("fetches a file asked for twice once, and again after unload()", async () => {
        files = { "a.png": 1 };
        const first = loadAssets({ one: "a.png", two: "a.png" });
        await first;
        expect(requested).toEqual(["a.png"]);
        const again = loadAssets({ one: "a.png" });
        await again;
        expect(requested).toEqual(["a.png"]);
        again.unload("one");
        expect(again.get("one")).toBeUndefined();
        await loadAssets({ one: "a.png" });
        expect(requested).toEqual(["a.png", "a.png"]);
    });

    it("fails with the name and the address of the file, by default", async () => {
        files = { "ok.png": 1 };
        const bundle = loadAssets({ ok: "ok.png", gone: "gone.txt" });
        const failure = await bundle.then(
            () => null,
            (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(AssetError);
        expect((failure as AssetError).key).toBe("gone");
        expect((failure as AssetError).url).toBe("gone.txt");
        expect((failure as AssetError).message).toContain("404 Not Found");
        expect(bundle.errors).toHaveLength(1);
    });

    it("skips the files that fail when asked to, with a warning", async () => {
        files = { "ok.png": 1 };
        const bundle = loadAssets({ ok: "ok.png", gone: "gone.png" }, { onError: "skip" });
        const assets = await bundle;
        expect(assets.ok).toBeInstanceOf(FakeImage);
        expect(assets.gone).toBeUndefined();
        expect(bundle.errors.map(error => error.key)).toEqual(["gone"]);
        expect(bundle.done).toBe(true);
        expect(console.warn).toHaveBeenCalledTimes(1);
    });

    it("asks for a type when the extension does not say", async () => {
        const failure = await loadAssets({ thing: "thing.xyz" }).then(
            () => null,
            (error: unknown) => error as AssetError,
        );
        expect(failure?.message).toContain("give a `type`");
    });

    it("runs the loaders other entries register, which load other files through the cache", async () => {
        files = { "map.map": { tiles: "tiles.png" }, "tiles.png": 1 };

        registerLoader("testmap", ["map"], async context => {
            const response = await fetch(context.url);
            const data = (await response.json()) as { tiles: string };
            const image = await context.load("image", data.tiles);
            return { image };
        });

        const loaded = (await loadAssets({ level: "map.map" })) as { level: { image: unknown } };
        expect(loaded.level.image).toBeInstanceOf(FakeImage);
    });
});

describe("loadingScreen", () => {
    let g: Graphics;
    let sketch: Sketch;
    let now = 0;

    beforeEach(() => {
        g = createGraphics(200, 100, 1);
        sketch = { width: 200, height: 100 } as unknown as Sketch;
        now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now * 1000);
    });

    it("draws the progress it is given, until it has faded out", () => {
        const progress = { progress: 0 };
        const render = vi.fn();
        const screen = loadingScreen(progress, { render, fade: 0.5 });
        screen(g, sketch, false);
        expect(render).toHaveBeenLastCalledWith(g, 0, sketch);
        progress.progress = 1;
        now = 1;
        screen(g, sketch, false);
        expect(render.mock.calls.at(-1)?.[1]).toBeGreaterThan(0.9);
        now = 2;
        expect(screen(g, sketch, true)).toBe(true);
        now = 2.25;
        expect(screen(g, sketch, true)).toBe(true);
        now = 2.6;
        expect(screen(g, sketch, true)).toBe(false);
    });

    it("stays for its minimum time even when the loading is over", () => {
        const screen = loadingScreen({ progress: 1 }, { render: vi.fn(), minTime: 1, fade: 0.2 });
        screen(g, sketch, false);
        now = 0.5;
        expect(screen(g, sketch, true)).toBe(true);
        now = 1.1;
        expect(screen(g, sketch, true)).toBe(true);
        now = 1.3;
        expect(screen(g, sketch, true)).toBe(false);
    });

    it("draws a bar of its own without a custom render", () => {
        const screen = loadingScreen({ progress: 0.5 });
        expect(() => screen(g, sketch, false)).not.toThrow();
    });
});
