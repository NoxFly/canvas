/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Color, Mat3 } from "../../src/index";
import type { AnyCanvas } from "../../src/render/canvas-factory";
import type { Graphics } from "../../src/render/graphics";
import * as images from "../../src/render/load-image";
import type { GlyphField, Renderer } from "../../src/render/renderer";
import { decodeField, drawFields, type PixelGrid } from "../../src/text/field";
import { BitmapFont, loadFont, parseBmfont, parseMsdfAtlas, textBlock } from "../../src/text/index";
import { fieldOfCoverage, nearestSites } from "../../src/text/sdf-generator";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";
import { MSDF_BOTTOM, MSDF_TOP } from "./msdf-files";

const FAR = 1e20;

/** A grid of one channel (red = green = blue) of `width × height`, its values from `value(x, y)` in [0, 1]. */
function gridOf(width: number, height: number, value: (x: number, y: number) => number[]): PixelGrid {
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b] = value(x, y) as [number, number?, number?];
            const o = (y * width + x) * 4;
            data[o] = Math.round(r * 255);
            data[o + 1] = Math.round((g ?? r) * 255);
            data[o + 2] = Math.round((b ?? r) * 255);
            data[o + 3] = 255;
        }
    }

    return { data, width, height };
}

describe("parseMsdfAtlas", () => {
    it("reads the atlas, the metrics and the glyphs in the texels of the atlas, from the bottom", () => {
        const data = parseMsdfAtlas(MSDF_BOTTOM);
        expect(data.face).toBe("DM Mono");
        expect(data.size).toBe(16);
        expect(data.field).toEqual({ type: "msdf", range: 4 });
        expect(data.lineHeight).toBeCloseTo(20.832, 6);
        expect(data.base).toBeCloseTo(15.872, 6);
        expect(data.smooth).toBe(true);
        const [space, a, g] = data.chars;
        expect(space).toMatchObject({ id: 32, width: 0, height: 0 });
        expect(space?.xadvance).toBeCloseTo(9.6, 6);
        expect(a).toMatchObject({ id: 65, x: 13.5, y: 0.5, width: 13, height: 16, page: 0 });
        expect(a?.xoffset).toBeCloseTo(-1.7, 6);
        expect(a?.yoffset).toBeCloseTo(15.872 - 13.5, 6);
        expect(g).toMatchObject({ id: 103, x: 0.5, y: 0.5, width: 12, height: 17 });
        expect(g?.yoffset).toBeCloseTo(15.872 - 10.5, 6);
    });

    it("reads the same glyphs from an atlas whose Y goes down", () => {
        const bottom = parseMsdfAtlas(MSDF_BOTTOM);
        const top = parseMsdfAtlas(JSON.parse(MSDF_TOP) as Record<string, unknown>);
        expect(top.base).toBeCloseTo(bottom.base, 9);
        expect(top.lineHeight).toBeCloseTo(bottom.lineHeight, 9);

        top.chars.forEach((glyph, index): void => {
            const other = bottom.chars[index];
            expect(glyph.id).toBe(other?.id);
            expect([glyph.x, glyph.y, glyph.width, glyph.height]).toEqual([
                other?.x,
                other?.y,
                other?.width,
                other?.height,
            ]);
            expect(glyph.yoffset).toBeCloseTo(other?.yoffset ?? Number.NaN, 9);
        });
    });

    it("reads the kerning in texels, the first font of a file of variants, and a mask as a picture", () => {
        const json = JSON.parse(MSDF_BOTTOM) as Record<string, unknown>;
        const kerned = { ...json, kerning: [{ unicode1: 65, unicode2: 103, advance: -0.125 }] };
        expect(parseMsdfAtlas(kerned).kernings).toEqual([{ first: 65, second: 103, amount: -2 }]);
        const variants = {
            atlas: json.atlas,
            variants: [
                { ...json, name: "First" },
                { ...json, name: "Second" },
            ],
        };
        expect(parseMsdfAtlas(variants).face).toBe("First");
        const mask = { ...json, atlas: { ...(json.atlas as object), type: "softmask" } };
        expect(parseMsdfAtlas(mask).field).toBeNull();
        expect(() => parseMsdfAtlas({ glyphs: [] })).toThrow(SyntaxError);
    });
});

describe("parseBmfont and distance fields", () => {
    it("reads the distanceField of a BMFont JSON file (msdf-bmfont)", () => {
        const json = {
            info: { face: "Field", size: 32 },
            common: { lineHeight: 36, base: 28 },
            pages: ["field.png"],
            chars: [],
            distanceField: { fieldType: "msdf", distanceRange: 4 },
        };
        expect(parseBmfont(json).field).toEqual({ type: "msdf", range: 4 });
        expect(parseBmfont({ ...json, distanceField: { fieldType: "other", distanceRange: 4 } }).field).toBeNull();
        expect(parseBmfont({ ...json, distanceField: undefined }).field).toBeNull();
    });
});

describe("nearestSites", () => {
    it("gives the exact squared distance to the nearest site, and the site, as brute force does", () => {
        const width = 23;
        const height = 17;
        const sites: number[] = [];
        let seed = 7;

        for (let k = 0; k < 12; k++) {
            seed = (seed * 48271) % 2147483647;
            sites.push(seed % (width * height));
        }

        const grid = new Float64Array(width * height).fill(FAR);

        sites.forEach((site: number): void => {
            grid[site] = 0;
        });

        const nearest = nearestSites(grid, width, height);

        for (let i = 0; i < width * height; i++) {
            const x = i % width;
            const y = Math.floor(i / width);
            const squared = (site: number): number => (x - (site % width)) ** 2 + (y - Math.floor(site / width)) ** 2;
            const best = Math.min(...sites.map(squared));
            expect(grid[i]).toBe(best);
            expect(squared(nearest[i] as number)).toBe(best);
        }
    });

    it("finds no site in a grid without one", () => {
        const grid = new Float64Array(6).fill(FAR);
        expect(Array.from(nearestSites(grid, 3, 2))).toEqual([-1, -1, -1, -1, -1, -1]);
    });
});

describe("fieldOfCoverage", () => {
    /** A square of 10 × 10 pixels (8 to 17), fully covered, in a picture of 26 × 26: its edges at 7.5 and 17.5. */
    const width = 26;
    const radius = 8;
    const alpha = new Uint8ClampedArray(width * width * 4);

    for (let y = 8; y <= 17; y++) {
        for (let x = 8; x <= 17; x++) {
            alpha[(y * width + x) * 4 + 3] = 255;
        }
    }

    const field = fieldOfCoverage(alpha, width, width, radius);
    const value = (x: number, y: number): number => (field[y * width + x] as number) / 255;
    /** The distance a value of the field says, positive inside. */
    const distance = (x: number, y: number): number => (value(x, y) - 0.5) * 2 * radius;

    it("holds the exact distance to the sides of the square, inside and outside", () => {
        // in front of the right side: (x − 17.5) outside, (17.5 − x) inside
        for (const x of [14, 15, 17, 18, 20, 23]) {
            expect(distance(x, 12)).toBeCloseTo(17.5 - x, 1);
        }

        // in front of the top side
        for (const y of [3, 6, 8, 11]) {
            expect(distance(12, y)).toBeCloseTo(y - 7.5, 1);
        }
    });

    it("is 0.5 on a pixel half covered, inside past it, and saturates outside past the radius", () => {
        const half = new Uint8ClampedArray(12 * 9 * 4);

        for (let y = 0; y < 9; y++) {
            for (let x = 0; x < 12; x++) {
                // columns 1 to 3 covered, column 4 half: the edge goes through the middle of column 4
                const covered = x >= 1 && x < 4 ? 255 : 0;
                half[(y * 12 + x) * 4 + 3] = x === 4 ? 128 : covered;
            }
        }

        const own = fieldOfCoverage(half, 12, 9, 2);
        const at = (x: number): number => (own[4 * 12 + x] as number) / 255;
        expect(at(4)).toBeCloseTo(0.5, 1);
        // one pixel inside of the edge: half the radius
        expect(at(3)).toBeCloseTo(0.75, 1);
        expect(at(5)).toBeCloseTo(0.25, 1);
        expect(own[4 * 12 + 8]).toBe(0);
    });
});

describe("decodeField", () => {
    const sdf: GlyphField = { channels: 1, range: 8, dilate: 0 };

    it("puts the edge where the field is 0.5, smooth over one pixel", () => {
        // the field goes from 0 to 1 across 17 texels: 0.5 at texel 8
        const grid = gridOf(17, 1, (x: number): number[] => [x / 16]);
        const out = decodeField(grid, [0, 0, 17, 1], 17, 1, sdf);
        // a texel is 1 / 16 of the field, the range 8 pixels wide: half a pixel of distance per texel (bytes round)
        expect(out[8]).toBeCloseTo(128, -1);
        expect(out[7]).toBeLessThan(4);
        expect(out[9]).toBeGreaterThan(251);
    });

    it("moves the edge out by the dilation, in texels", () => {
        const grid = gridOf(17, 1, (x: number): number[] => [x / 16]);
        // each texel is 1 / 16 of the field, the range 8 texels: one texel of distance is 1 / 8, two texels here
        const out = decodeField(grid, [0, 0, 17, 1], 17, 1, { ...sdf, dilate: 1 });
        expect(out[6]).toBeCloseTo(128, -1);
        expect(out[5]).toBeLessThan(4);
    });

    it("reads the median of three channels for an MSDF", () => {
        const grid = gridOf(3, 1, (x: number): number[] => [[0, 1, 0.6][x] ?? 0, [1, 0, 0.6][x] ?? 0, 0.55]);
        const out = decodeField(grid, [0, 0, 3, 1], 3, 1, { channels: 3, range: 4, dilate: 0 });
        // medians: 0.55 (inside by 0.05 × 4 texels = 0.2 pixel), 0.55, 0.6
        expect(out[0]).toBeCloseTo(0.7 * 255, -1);
        expect(out[2]).toBeCloseTo(0.9 * 255, -1);
    });

    it("stays inside its part of the page, and scales the range with the pixels per texel", () => {
        // a page of two parts: the right one is empty; the left one alone is decoded, at 4 pixels per texel
        const grid = gridOf(8, 1, (x: number): number[] => [x < 4 ? x / 3 : 0]);
        const out = decodeField(grid, [0, 0, 4, 1], 16, 1, { channels: 1, range: 1, dilate: 0 });
        // its last texel (1) is held: nothing bleeds from the right part
        expect(out[15]).toBe(255);
        // the edge (0.5) is at the center of texel 1.5, between pixels 7 and 8; a texel of distance is 4 pixels
        expect(out[5]).toBe(0);
        expect(out[7]).toBeCloseTo(255 / 3, -1);
        expect(out[8]).toBeCloseTo((255 * 2) / 3, -1);
    });
});

describe("BitmapFont.from", () => {
    beforeAll(() => {
        const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
        context.measureText = (text: string): { width: number } => {
            const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1] ?? "10");
            return { width: [...text].length * size * 0.5 };
        };
    });

    it("lists the characters of ASCII and Latin-1", () => {
        expect(BitmapFont.ASCII).toHaveLength(95);
        expect(BitmapFont.ASCII[0]).toBe(" ");
        expect(BitmapFont.ASCII.at(-1)).toBe("~");
        expect(BitmapFont.LATIN1).toHaveLength(191);
        expect(BitmapFont.LATIN1).toContain("é");
        expect(BitmapFont.LATIN1.at(-1)).toBe("ÿ");
    });

    it("makes an SDF font of the CSS font, its glyphs made when they are first asked for", () => {
        const font = BitmapFont.from("Georgia, serif", { size: 32 });
        expect(font.size).toBe(32);
        expect(font.field).toEqual({ type: "sdf", range: (32 / 6) * 2 });
        expect(font.fallback).toBe("Georgia, serif");
        expect(font.smoothing).toBe(true);
        expect(font.lineHeight).toBeCloseTo(38.4, 6);
        expect(font.pages).toHaveLength(1);
        const a = font.glyph(65);
        // half the size wide, 0.8 and 0.2 of it above and below the baseline (the fake metrics), the radius around
        const pad = Math.ceil(32 / 6);
        expect(a).toMatchObject({ id: 65, width: 16 + 2 * pad, height: 26 + 7 + 2 * pad, xadvance: 16, page: 0 });
        expect(font.glyph(65)).toBe(a);
        expect(font.glyph(66)?.x).toBe((a?.width ?? 0) + 1);
        expect(font.measure("AB", 16)).toBe(16);
        expect(font.kerning(65, 66)).toBe(0);
    });

    it("draws an emoji with the CSS font, a space without a picture, and makes its chars at once", () => {
        const font = BitmapFont.from("serif", { size: 20, field: "none", chars: "ab" });
        expect(font.field).toBeNull();
        expect(font.glyph("🎉".codePointAt(0) as number)).toBeUndefined();
        expect(font.glyph(32)).toMatchObject({ width: 0, height: 0, xadvance: 10 });
        // "a" and "b" were made first: "c" comes after them on the shelf, a texel apart (1 of margin each)
        expect(font.glyph(99)?.x).toBe(2 * (10 + 2 + 1));
    });

    it("refuses a size that is not positive", () => {
        expect(() => BitmapFont.from("serif", { size: 0 })).toThrow(RangeError);
    });
});

describe("TextBlock with a font of distance fields, in 2D", () => {
    let g: Graphics;
    let font: BitmapFont;
    let page: HTMLCanvasElement;

    beforeEach(() => {
        g = createGraphics(200, 100);
        g.setBaseTransform(new Mat3(), false);
        page = document.createElement("canvas");
        page.width = 28;
        page.height = 28;
        font = new BitmapFont(parseMsdfAtlas(MSDF_BOTTOM), [page]);
        (fakeCtx as unknown as { fillStyle: string }).fillStyle = "#ffffff";
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** The pictures drawn: [source, x, y, width, height]. */
    function drawn(fn: () => unknown): unknown[][] {
        return record(fn)
            .filter((entry: CtxEntry): boolean => entry[0] === "drawImage" && entry.length === 6)
            .map((entry: CtxEntry): unknown[] => entry.slice(1));
    }

    it("draws each glyph decoded from its field, over its box, smoothly", () => {
        const block = textBlock("Ag", { font, size: 32 });
        const entries = record(() => g.text(block, 0, 0));
        const pictures = drawn(() => g.text(block, 0, 0));
        expect(pictures).toHaveLength(2);
        // the box of "A" at twice the size of the font: its part of the atlas (13 × 16 texels) times 2
        const [, x, y, width, height] = pictures[0] as number[];
        expect(width).toBeCloseTo(26, 6);
        expect(height).toBeCloseTo(32, 6);
        expect(x).toBeCloseTo(-3.4, 6);
        // the baseline on a whole pixel (31.744 → 32), the top of the glyph 13.5 texels above it
        expect(y).toBeCloseTo(32 - 2 * 13.5, 6);
        expect(entries).toContainEqual(["imageSmoothingEnabled=", true]);
        // decoded once: the second drawing finds the same pictures
        expect(pictures[0]?.[0]).toBe(drawn(() => g.text(block, 0, 0))[0]?.[0]);
    });

    it("decodes again past a quarter of an octave of zoom, not within it", () => {
        const pictures: [CanvasImageSource, number][] = [];
        let zoom = 1;
        const renderer = {
            alpha: 1,
            getTransform: (): number[] => [zoom, 0, 0, zoom, 0, 0],
            setAlpha: (): void => {},
            image: (source: CanvasImageSource, _x: number, _y: number, width: number): void => {
                pictures.push([source, width]);
            },
        } as unknown as Renderer;
        const run = {
            count: 1,
            pages: [page],
            pageOf: [0],
            boxes: [0, 0, 13, 16],
            crops: [13.5, 0.5, 13, 16],
            color: null,
        };
        const field: GlyphField = { channels: 3, range: 4, dilate: 0 };
        const white = new Color(1, 1, 1);

        for (const step of [1, 1.05, 1.5, 48]) {
            zoom = step;
            drawFields(renderer, run, field, white);
        }

        const [first, near, far, huge] = pictures.map(([source]): AnyCanvas => source as AnyCanvas);
        expect(near).toBe(first);
        expect(far).not.toBe(first);
        // 2^(2 / 4) texels per pixel: 13 × 1.41; past 512 pixels, the decoding is scaled up by the renderer
        expect(far?.width).toBe(19);
        expect(huge?.height).toBe(512);
        expect(pictures.every(([, width]): boolean => width === 13)).toBe(true);
    });

    it("draws an outline by moving the edge out, and warns once past the range", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => {});
        const thin = textBlock("A", { font, size: 16, outline: { color: "#000", width: 0.5 } });
        expect(drawn(() => g.text(thin, 0, 0))).toHaveLength(2);
        expect(warn).not.toHaveBeenCalled();
        const thick = textBlock("A", { font, size: 16, outline: { color: "#000", width: 3 } });
        g.text(thick, 0, 0);
        g.text(thick, 0, 0);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toMatch(/wider than the range of the field of DM Mono/);
    });

    it("widens a made bold by the field and moves the pen further", () => {
        const regular = textBlock("AA", { font, size: 16 });
        const bold = textBlock("[b]AA[/b]", { font, size: 16 });
        expect(bold.measure().width).toBeCloseTo(regular.measure().width + 2, 6);
    });

    it("casts the shadow of the block from its first pass only", () => {
        const block = textBlock("A", {
            font,
            size: 16,
            outline: { color: "#000", width: 0.5 },
            shadow: { color: "#000", blur: 2, offsetX: 1, offsetY: 1 },
        });
        const entries = record(() => g.text(block, 0, 0));
        const images = entries.flatMap((entry: CtxEntry, index: number): number[] =>
            entry[0] === "drawImage" && entry.length === 6 ? [index] : [],
        );
        const colors = entries.flatMap((entry: CtxEntry, index: number): [number, unknown][] =>
            entry[0] === "shadowColor=" ? [[index, entry[1]]] : [],
        );
        // the outline with the shadow, then the fill without it
        const before = (index: number): unknown =>
            colors.filter(([at]: [number, unknown]): boolean => at < index).at(-1)?.[1];
        expect(before(images[0] as number)).not.toBe("rgba(0, 0, 0, 0)");
        expect(before(images[1] as number)).toBe("rgba(0, 0, 0, 0)");
    });
});

describe("loadFont of msdf-atlas-gen", () => {
    const loaded: string[] = [];

    beforeEach(() => {
        loaded.length = 0;

        vi.spyOn(images, "loadImage").mockImplementation((src: string): Promise<HTMLImageElement> => {
            loaded.push(src);
            return Promise.resolve(new Image());
        });

        vi.stubGlobal(
            "fetch",
            vi.fn((): Promise<Response> => Promise.resolve(new Response(MSDF_BOTTOM))),
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("loads the atlas of the same name in PNG, or the page given", async () => {
        const font = await loadFont("fonts/dm-mono-msdf.json?v=3");
        expect(loaded).toEqual(["fonts/dm-mono-msdf.png"]);
        expect(font.field).toEqual({ type: "msdf", range: 4 });
        await loadFont("fonts/dm-mono.json", { page: "atlas/mono.png" });
        expect(loaded[1]).toBe("fonts/atlas/mono.png");
    });
});
