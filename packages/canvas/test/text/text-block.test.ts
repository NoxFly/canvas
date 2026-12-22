/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Mat3 } from "../../src/index";
import type { Graphics } from "../../src/render/graphics";
import { TextBlock, textBlock } from "../../src/text/index";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";

let g: Graphics;

/** What a block draws, without the font and style writes. */
function draws(fn: () => unknown): CtxEntry[] {
    const kept = new Set(["save", "restore", "translate", "scale", "fillText", "strokeText", "rect", "roundRect"]);
    return record(fn).filter((entry: CtxEntry): boolean => kept.has(entry[0]) || entry[0] === "fillStyle=");
}

beforeAll(() => {
    // a fixed-width font: each character is half the size wide
    const context = fakeCtx as unknown as { font: string; measureText: (text: string) => { width: number } };
    context.measureText = (text: string): { width: number } => {
        const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1] ?? "10");
        return { width: [...text].length * size * 0.5 };
    };
});

beforeEach(() => {
    g = createGraphics(200, 100);
    g.setBaseTransform(new Mat3(), false);
});

describe("TextBlock drawing", () => {
    it("draws each run on its baseline, a colored run in its color, from the top-left by default", () => {
        const block = textBlock("ab [color=#ff0000]cd[/color]", { size: 10 });
        expect(draws(() => g.text(block, 5, 6))).toEqual([
            ["save"],
            ["translate", 5, 6],
            ["fillText", "ab ", 0, 9],
            ["save"],
            ["fillStyle=", "#ff0000"],
            ["fillText", "cd", 15, 9],
            ["restore"],
            ["restore"],
        ]);
    });

    it("turns the block over once around its anchor in a Y-up space, lines going down the screen", () => {
        g.setBaseTransform(new Mat3(), true);
        const block = textBlock("a\nb", { size: 10 });
        expect(draws(() => g.text(block, 5, 6))).toEqual([
            ["save"],
            ["translate", 5, 6],
            ["scale", 1, -1],
            ["fillText", "a", 0, 9],
            ["fillText", "b", 0, 21],
            ["restore"],
        ]);
    });

    it("puts its anchor where the alignments say, or where `anchor` says", () => {
        const centered = textBlock("abcd", { size: 10, align: "center", verticalAlign: "middle" });
        expect(draws(() => g.text(centered, 0, 0))).toContainEqual(["fillText", "abcd", -10, 3]);
        const baseline = textBlock("abcd", { size: 10, verticalAlign: "baseline" });
        expect(draws(() => g.text(baseline, 0, 0))).toContainEqual(["fillText", "abcd", 0, 0]);
        const anchored = textBlock("abcd", { size: 10, anchor: [1, 1] });
        expect(draws(() => g.text(anchored, 0, 0))).toContainEqual(["fillText", "abcd", -20, -3]);
    });

    it("paints its background under the text, padding included", () => {
        const block = textBlock("ab", { size: 10, padding: [2, 4], background: "#000", radius: 3 });
        expect(draws(() => g.text(block, 0, 0))).toEqual([
            ["save"],
            ["translate", 0, 0],
            ["save"],
            ["fillStyle=", "#000000"],
            ["roundRect", 0, 0, 18, 16, 3],
            ["restore"],
            ["fillText", "ab", 4, 11],
            ["restore"],
        ]);
    });

    it("draws the outline of every run before filling any", () => {
        const block = textBlock("a [b]b[/b]", { size: 10, outline: { color: "#000", width: 2 } });
        const kinds = record(() => g.text(block, 0, 0))
            .filter(
                (entry: CtxEntry): boolean =>
                    entry[0] === "strokeText" || entry[0] === "fillText" || entry[0] === "lineWidth=",
            )
            .map((entry: CtxEntry): unknown[] => entry.slice(0, 2));
        expect(kinds).toEqual([
            ["lineWidth=", 4],
            ["strokeText", "a "],
            ["strokeText", "b"],
            ["fillText", "a "],
            ["fillText", "b"],
        ]);
    });

    it("underlines with the color of the run, under the baseline rounded to a whole pixel", () => {
        const block = textBlock("[u]ab[/u]", { size: 14 });
        expect(draws(() => g.text(block, 0, 0))).toContainEqual(["rect", 0, expect.closeTo(14.4, 5), 14, 1]);
    });

    it("sets the font of a run only when it changes", () => {
        const block = textBlock("a [b]b[/b] [size=20]c[/size]", { size: 10, font: "serif" });
        // the measures are made once, before
        block.measure();
        const fonts = record(() => g.text(block, 0, 0)).filter((entry: CtxEntry): boolean => entry[0] === "font=");
        expect(fonts.map((entry: CtxEntry): unknown => entry[1])).toEqual([
            "normal 14px sans-serif",
            "normal 14px serif",
            "normal 10px serif",
            "bold 10px serif",
            "normal 10px serif",
            "normal 20px serif",
        ]);
    });
});

describe("TextBlock layout", () => {
    it("measures its box, padding included", () => {
        const block = textBlock("abcd efgh", { size: 10, padding: [2, 4], width: 30 });
        expect(block.measure()).toEqual({ width: 38, height: 28, lines: 2, truncated: false });
    });

    it("gives its rectangle at a point, in a Y-up or a Y-down space", () => {
        const block = textBlock("abcd", { size: 10, align: "center", verticalAlign: "bottom" });
        const down = block.boundsAt(100, 50, false);
        expect([down.x, down.y, down.width, down.height]).toEqual([90, 38, 20, 12]);
        const up = block.boundsAt(100, 50);
        expect([up.x, up.y, up.width, up.height]).toEqual([90, 50, 20, 12]);
    });

    it("breaks its lines again when its width changes", () => {
        const block = textBlock("aa bb cc", { size: 10 });
        expect(block.measure().lines).toBe(1);
        block.width = 20;
        expect(block.measure().lines).toBe(3);
        block.set({ width: null, size: 20 });
        expect(block.measure()).toEqual({ width: 80, height: 24, lines: 1, truncated: false });
    });

    it("ends with an ellipsis past maxLines", () => {
        const block = textBlock("aaa bbb ccc", { size: 10, width: 40, maxLines: 1 });
        expect(block.measure().truncated).toBe(true);
        expect(draws(() => g.text(block, 0, 0))).toContainEqual(["fillText", "aaa bbb…", 0, 9]);
    });

    it("reads its content again when the text, the segments or the markup change", () => {
        const block = new TextBlock("[b]x[/b]", { size: 10 });
        expect(block.segments).toEqual([{ text: "x", bold: true }]);
        block.set({ markup: false });
        expect(block.segments).toEqual([{ text: "[b]x[/b]" }]);
        block.text = "y";
        expect(block.text).toBe("y");
        block.segments = [{ text: "z", italic: true }];
        expect(block.text).toBe("z");
        expect(block.measure().width).toBe(5);
    });

    it("sizes a run from a share of the block's size", () => {
        const block = textBlock([{ text: "ab", size: "200%" }], { size: 10 });
        expect(block.measure().width).toBe(20);
    });
});

describe("TextBlock letter spacing", () => {
    it("draws a CSS font character by character, as far apart as the layout measured them", () => {
        const block = textBlock("ab c", { size: 10, letterSpacing: 2 });
        const texts = draws(() => g.text(block, 0, 0)).filter((entry: CtxEntry): boolean => entry[0] === "fillText");
        expect(texts).toEqual([
            ["fillText", "a", 0, 9],
            ["fillText", "b", 7, 9],
            ["fillText", " ", 14, 9],
            ["fillText", "c", 21, 9],
        ]);
        expect(block.measure().width).toBe(28);
    });
});
