/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Mat3, SpriteSheet } from "../../src/index";
import type { Graphics } from "../../src/render/graphics";
import { BitmapFont, parseBmfont, type TextSegment, textBlock, textTemplate } from "../../src/text/index";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";
import { TEXT_FONT } from "./bmfont-files";

let g: Graphics;
let page0: HTMLCanvasElement;
let page1: HTMLCanvasElement;
let font: BitmapFont;

function canvasOf(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** The pictures drawn on the canvas of the sketch: [source, crop x, y, w, h, x, y, w, h]. */
function images(fn: () => unknown): unknown[][] {
    return record(fn)
        .filter((entry: CtxEntry): boolean => entry[0] === "drawImage" && entry.length === 10)
        .map((entry: CtxEntry): unknown[] => entry.slice(1));
}

beforeAll(() => {
    const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
    context.measureText = (text: string): { width: number } => {
        const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1] ?? "10");
        return { width: [...text].length * size * 0.5 };
    };
});

beforeEach(() => {
    g = createGraphics(200, 100);
    g.setBaseTransform(new Mat3(), false);
    page0 = canvasOf(64, 16);
    page1 = canvasOf(64, 16);
    font = new BitmapFont(parseBmfont(TEXT_FONT), [page0, page1]);
    (fakeCtx as unknown as { globalAlpha: number; fillStyle: string }).globalAlpha = 1;
    (fakeCtx as unknown as { globalAlpha: number; fillStyle: string }).fillStyle = "#ffffff";
});

describe("TextBlock with a bitmap font, in 2D", () => {
    it("draws each glyph from its page, from the pen, on the baseline of the font", () => {
        const block = textBlock("AVa", { font, size: 10 });
        expect(images(() => g.text(block, 5, 6))).toEqual([
            [page1, 1, 1, 5, 7, 0, 3, 5, 7],
            [page0, 8, 1, 5, 7, 4, 3, 5, 7],
            [page0, 15, 3, 4, 5, 11, 5, 4, 5],
        ]);
    });

    it("keeps the pixels sharp when the file says the glyphs are not smoothed", () => {
        const block = textBlock("A", { font, size: 10 });
        const entries = record(() => g.text(block, 0, 0));
        const smoothing = entries.findIndex((entry: CtxEntry): boolean => entry[0] === "imageSmoothingEnabled=");
        const draw = entries.findIndex((entry: CtxEntry): boolean => entry[0] === "drawImage");
        expect(entries[smoothing]).toEqual(["imageSmoothingEnabled=", false]);
        expect(smoothing).toBeLessThan(draw);
    });

    it("scales the glyphs with the size, the line with the line height of the font", () => {
        const block = textBlock("a\na", { font, size: 20 });
        expect(images(() => g.text(block, 0, 0))).toEqual([
            [page0, 15, 3, 4, 5, 2, 10, 8, 10],
            [page0, 15, 3, 4, 5, 2, 34, 8, 10],
        ]);
        expect(block.measure().height).toBe(48);
    });

    it("lands the edges of the glyphs on whole device pixels when the transform keeps the axes", () => {
        const target = fakeCtx as unknown as Record<string, unknown>;
        // the transform the renderer reads back: the block drawn at 0.2, scaled by 1.5
        target.getTransform = (): DOMMatrix2DInit => ({ a: 1.5, b: 0, c: 0, d: 1.5, e: 0.3, f: 0 });
        const block = textBlock("Va", { font, size: 10 });
        const drawn = images(() => g.text(block, 0, 0));
        delete target.getTransform;

        for (const entry of drawn) {
            const left = (entry[5] as number) * 1.5 + 0.3;
            const right = ((entry[5] as number) + (entry[7] as number)) * 1.5 + 0.3;
            expect(left).toBeCloseTo(Math.round(left), 6);
            expect(right).toBeCloseTo(Math.round(right), 6);
        }

        expect(drawn.map((entry: unknown[]): unknown => entry[5])).toEqual([
            expect.closeTo(-0.2),
            expect.closeTo(10.7 / 1.5),
        ]);
    });

    it("draws a colored run from a copy of the page tinted once for that color", () => {
        const block = textBlock("[color=#f00]V[/color][color=#0f0]V[/color][color=#f00]V[/color]", { font, size: 10 });
        const drawn = images(() => g.text(block, 0, 0));
        const red = drawn[0]?.[0];
        expect(red).not.toBe(page0);
        expect(drawn[1]?.[0]).not.toBe(red);
        expect(drawn[2]?.[0]).toBe(red);
        // white changes nothing: the page itself
        const white = textBlock("[color=#fff]V[/color]", { font, size: 10 });
        expect(images(() => g.text(white, 0, 0))[0]?.[0]).toBe(page0);
        // the next frame makes no copy
        expect(images(() => g.text(block, 0, 0))[0]?.[0]).toBe(red);
        const tinting = record(() => g.text(block, 0, 0)).filter(
            (entry: CtxEntry): boolean => entry[0] === "globalCompositeOperation=" && entry[1] === "multiply",
        );
        expect(tinting).toHaveLength(0);
    });

    it("takes the opacity of a translucent color", () => {
        const block = textBlock("V", { font, size: 10, color: "rgba(255, 255, 255, 0.5)" });
        const entries = record(() => g.text(block, 0, 0));
        const alphas = entries.filter((entry: CtxEntry): boolean => entry[0] === "globalAlpha=");
        expect(alphas).toEqual([
            ["globalAlpha=", 0.5],
            ["globalAlpha=", 1],
        ]);
    });

    it("draws the characters without glyphs with the fallback font, at the same size", () => {
        const block = textBlock("aéV", { font, size: 10 });
        const entries = record(() => g.text(block, 0, 0));
        expect(entries).toContainEqual(["font=", "normal 10px sans-serif"]);
        expect(entries).toContainEqual(["fillText", "é", 6, 10]);
        expect(images(() => g.text(block, 0, 0))[1]?.slice(5)).toEqual([11, 3, 5, 7]);
    });

    it("makes a bold by drawing each glyph again one texel to the right, and an italic by slanting", () => {
        const bold = textBlock("[b]V[/b]a", { font, size: 20 });
        expect(images(() => g.text(bold, 0, 0)).map((entry: unknown[]): unknown => entry[5])).toEqual([0, 2, 16]);
        const italic = textBlock("[i]V[/i]", { font, size: 10 });
        expect(record(() => g.text(italic, 0, 0))).toContainEqual(["transform", 1, 0, -0.2, 1, 2, 0]);
    });

    it("uses the variant of the font when there is one", () => {
        const heavy = new BitmapFont(parseBmfont(TEXT_FONT), [page1, page0]);
        const block = textBlock("[b]V[/b]", { font: { regular: font, bold: heavy }, size: 10 });
        expect(images(() => g.text(block, 0, 0))).toEqual([[page1, 8, 1, 5, 7, 0, 3, 5, 7]]);
    });

    it("outlines the glyphs by drawing them around, in the color of the outline", () => {
        const block = textBlock("V", { font, size: 10, outline: { color: "#000", width: 1 } });
        const drawn = images(() => g.text(block, 0, 0));
        expect(drawn).toHaveLength(9);
        expect(drawn.slice(0, 8).map((entry: unknown[]): unknown[] => entry.slice(5, 7))).toEqual([
            [-1, 2],
            [0, 2],
            [1, 2],
            [-1, 3],
            [1, 3],
            [-1, 4],
            [0, 4],
            [1, 4],
        ]);
        expect(drawn[0]?.[0]).not.toBe(page0);
        expect(drawn[8]?.slice(5, 7)).toEqual([0, 3]);
    });
});

describe("Icons in a line", () => {
    let sheet: SpriteSheet;
    let picture: HTMLCanvasElement;

    beforeEach(() => {
        picture = canvasOf(16, 8);
        sheet = new SpriteSheet(picture, {
            coin: { x: 0, y: 0, width: 8, height: 8 },
            gem: { x: 8, y: 0, width: 8, height: 8 },
        });
    });

    it("reads [icon=name] alone, in the style around it", () => {
        expect(
            textTemplate("[size=20]a[icon=coin]{{n}}[/size]").parts.map((part): TextSegment => part.segment),
        ).toEqual([
            { text: "a", size: 20 },
            { icon: "coin", size: 20 },
            { text: "", size: 20 },
        ]);
    });

    it("draws a frame of the sheet as high as the text, on the baseline", () => {
        const block = textBlock("a[icon=coin][icon=gem]", { font, size: 10, icons: sheet });
        const drawn = images(() => g.text(block, 0, 0));
        expect(drawn.slice(1)).toEqual([
            [picture, 0, 0, 8, 8, 6, 0, 10, 10],
            [picture, 8, 0, 8, 8, 16, 0, 10, 10],
        ]);
        expect(block.measure().width).toBe(26);
    });

    it("takes a frame of a sheet for each name, and the segments", () => {
        const block = textBlock([{ icon: "money" }, { text: "a" }], {
            font,
            size: 8,
            icons: { money: { sheet, frame: "gem" } },
        });
        const drawn = images(() => g.text(block, 0, 0));
        expect(drawn[0]).toEqual([picture, 8, 0, 8, 8, 0, 0, 8, 8]);
    });

    it("writes an icon it cannot find as it is", () => {
        const block = textBlock("[icon=ruby]", { size: 10, icons: sheet });
        const texts = record(() => g.text(block, 0, 0)).filter((entry: CtxEntry): boolean => entry[0] === "fillText");
        expect(texts.map((entry: CtxEntry): unknown => entry[1])).toEqual(["[icon=ruby]"]);
    });
});
