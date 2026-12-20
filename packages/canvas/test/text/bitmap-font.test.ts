/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoaderContext } from "../../src/assets/types";
import * as images from "../../src/render/load-image";
import { BitmapFont, type BitmapGlyph, fontLoader, loadFont, parseBmfont } from "../../src/text/index";
import { fakeCtx } from "../helpers/env";
import { TEXT_FONT, XML_FONT } from "./bmfont-files";

function pageOf(width = 64, height = 16): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function tiny(): BitmapFont {
    return new BitmapFont(parseBmfont(TEXT_FONT), [pageOf(), pageOf()]);
}

beforeAll(() => {
    // the fallback font: each character is half the size of the font wide
    const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
    context.measureText = (text: string): { width: number } => {
        const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1] ?? "10");
        return { width: [...text].length * size * 0.5 };
    };
});

describe("BitmapFont", () => {
    it("finds its glyphs by code point and its kerning by pair", () => {
        const font = tiny();
        expect(font.glyph(65)?.page).toBe(1);
        expect(font.glyph(66)).toBeUndefined();
        expect(font.kerning(65, 86)).toBe(-2);
        expect(font.kerning(86, 65)).toBe(0);
        expect(font.size).toBe(10);
        expect(font.lineHeight).toBe(12);
        expect(font.base).toBe(10);
        expect(font.name).toBe("Tiny Test");
        // the file says the glyphs were not smoothed: pixel art
        expect(font.smoothing).toBe(false);
        expect(font.fallback).toBe("sans-serif");
    });

    it("measures the advances and the kerning, scaled to the size", () => {
        const font = tiny();
        expect(font.measure("Va")).toBe(12);
        expect(font.measure("AV")).toBe(10);
        expect(font.measure("AV", 20)).toBe(20);
        expect(font.measure("A a")).toBe(15);
    });

    it("measures the characters without glyphs in the fallback font, at the same size", () => {
        const font = new BitmapFont(parseBmfont(TEXT_FONT), [pageOf(), pageOf()], { fallback: "serif" });
        // "ée" in 20px serif: 2 characters of 10
        expect(font.measure("aée", 20)).toBe(12 + 20);
    });

    it("walks the glyphs at the pen, and gives the pieces without glyphs", () => {
        const font = tiny();
        const seen: [string, number][] = [];
        const width = font.walk("AVé a", 10, 0, 0, "10px sans-serif", {
            glyph: (glyph: BitmapGlyph, x: number): void => {
                seen.push([String.fromCodePoint(glyph.id), x]);
            },
            missing: (text: string, x: number): void => {
                seen.push([`?${text}`, x]);
            },
        });
        expect(seen).toEqual([
            ["A", 0],
            ["V", 4],
            ["?é", 10],
            [" ", 15],
            ["a", 18],
        ]);
        expect(width).toBe(24);
    });

    it("adds pixels of the pages to each advance (a made bold), and spacing without kerning", () => {
        const font = tiny();
        const none = null;
        expect(font.walk("AV", 20, 1, 0, "20px sans-serif", none)).toBe(24);
        expect(font.walk("AV", 10, 0, 2, "10px sans-serif", none)).toBe(16);
    });

    it("refuses a size or a line height that is not positive", () => {
        const data = { ...parseBmfont(TEXT_FONT), lineHeight: 0 };
        expect(() => new BitmapFont(data, [])).toThrow(RangeError);
    });
});

describe("loadFont", () => {
    const loaded: string[] = [];

    beforeEach(() => {
        loaded.length = 0;

        vi.spyOn(images, "loadImage").mockImplementation((src: string): Promise<HTMLImageElement> => {
            loaded.push(src);
            return Promise.resolve(new Image());
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    function serve(files: Record<string, string>): void {
        vi.stubGlobal(
            "fetch",
            vi.fn((url: string): Promise<Response> => {
                const body = files[url];
                const response = body === undefined ? new Response("", { status: 404 }) : new Response(body);
                return Promise.resolve(response);
            }),
        );
    }

    it("reads the file and loads its pages next to it", async () => {
        serve({ "fonts/tiny.fnt": TEXT_FONT });
        const font = await loadFont("fonts/tiny.fnt", { smoothing: true });
        expect(loaded).toEqual(["fonts/tiny_0.png", "fonts/sub/tiny_1.png"]);
        expect(font.pages).toHaveLength(2);
        expect(font.smoothing).toBe(true);
        expect(font.measure("AV")).toBe(10);
    });

    it("reads an XML file too, and fails on a missing one", async () => {
        serve({ "https://cdn.test/tiny.xml?v=2": XML_FONT });
        await loadFont("https://cdn.test/tiny.xml?v=2");
        expect(loaded[0]).toBe("https://cdn.test/tiny_0.png");
        await expect(loadFont("nowhere.fnt")).rejects.toThrow(/cannot load "nowhere.fnt" \(404\)/);
    });

    it("loads the pages through the cache of loadAssets as a loader", async () => {
        serve({ "assets/tiny.fnt": TEXT_FONT });
        const asked: [string, string, unknown][] = [];
        const context: LoaderContext = {
            url: "assets/tiny.fnt",
            spec: { url: "tiny.fnt", crossOrigin: "anonymous" },
            load: ((kind: string, url: string, options: unknown): Promise<unknown> => {
                asked.push([kind, url, options]);
                return Promise.resolve(pageOf());
            }) as LoaderContext["load"],
            loadEntry: (): Promise<unknown> => Promise.reject(new Error("not used")),
        };
        const font = await fontLoader(context);
        expect(asked).toEqual([
            ["image", "tiny_0.png", { crossOrigin: "anonymous" }],
            ["image", "sub/tiny_1.png", { crossOrigin: "anonymous" }],
        ]);
        expect(font).toBeInstanceOf(BitmapFont);
    });
});
