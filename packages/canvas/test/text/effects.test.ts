/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Color, Mat3 } from "../../src/index";
import type { Graphics } from "../../src/render/graphics";
import { effectNamed } from "../../src/text/effects";
import {
    parseMarkup,
    type TextBlockData,
    type TextEffect,
    TextGlyph,
    type TextSegment,
    textBlock,
    textEffect,
    textTemplate,
} from "../../src/text/index";
import { type CtxEntry, createGraphics, fakeCtx, record } from "../helpers/env";

let g: Graphics;

/** The texts filled, with where. */
function fills(fn: () => unknown): CtxEntry[] {
    return record(fn).filter((entry: CtxEntry): boolean => entry[0] === "fillText");
}

/** A glyph at its place, as an effect gets it. */
function glyphOf(index: number, size = 10, age = 0): TextGlyph {
    const glyph = new TextGlyph();
    glyph.index = index;
    glyph.size = size;
    glyph.age = age;
    return glyph;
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

describe("markup of effects", () => {
    it("reads the effects of the library, their settings and [fx=name], nested in order", () => {
        expect(parseMarkup("a[wave]b[/wave]")).toEqual([{ text: "a" }, { text: "b", effects: [{ name: "wave" }] }]);
        expect(parseMarkup("[shake a=2 f=1.5]x[/shake]")).toEqual([
            { text: "x", effects: [{ name: "shake", params: { a: 2, f: 1.5 } }] },
        ]);
        expect(parseMarkup("[wave][fx=pulse a=0.3 mode=in]x[/fx][/wave]")).toEqual([
            { text: "x", effects: [{ name: "wave" }, { name: "pulse", params: { a: 0.3, mode: "in" } }] },
        ]);
        expect(parseMarkup("[b][rainbow]x[/rainbow][/b]")).toEqual([
            { text: "x", bold: true, effects: [{ name: "rainbow" }] },
        ]);
    });

    it("leaves as text a tag with wrong settings, settings on a tag that takes none, or an effect not closed", () => {
        expect(parseMarkup("[wave a]x[/wave]")).toEqual([{ text: "[wave a]x[/wave]" }]);
        expect(parseMarkup("[b x=1]y[/b]")).toEqual([{ text: "[b x=1]y[/b]" }]);
        expect(parseMarkup("[fade]z")).toEqual([{ text: "[fade]z" }]);
        expect(parseMarkup("[fx=]z[/fx]")).toEqual([{ text: "[fx=]z[/fx]" }]);
    });
});

describe("effects", () => {
    it("are the same for the same time and character", () => {
        for (const name of ["wave", "shake", "rainbow", "fade"]) {
            const effect = effectNamed(name);
            const a = glyphOf(3, 10, 0.1);
            const b = glyphOf(3, 10, 0.1);
            effect?.(a, 1.25, {});
            effect?.(b, 1.25, {});
            expect(a).toEqual(b);
        }
    });

    it("wave moves the characters up and down by `a` pixels, one after the other", () => {
        const wave = effectNamed("wave");
        const glyph = glyphOf(0);
        // a quarter of a period at f = 1: the top of the wave
        wave?.(glyph, 0.25, { a: 4, f: 1 });
        expect(glyph.y).toBeCloseTo(-4);
        const next = glyphOf(1);
        wave?.(next, 0.25, { a: 4, f: 1, p: Math.PI / 2 });
        expect(next.y).toBeCloseTo(0);
    });

    it("shake stays within `a` pixels and changes `r` times per second", () => {
        const shake = effectNamed("shake");
        const first = glyphOf(2);
        const same = glyphOf(2);
        const later = glyphOf(2);
        shake?.(first, 0.01, { a: 3, r: 10 });
        shake?.(same, 0.09, { a: 3, r: 10 });
        shake?.(later, 0.11, { a: 3, r: 10 });
        expect([same.x, same.y]).toEqual([first.x, first.y]);
        expect([later.x, later.y]).not.toEqual([first.x, first.y]);
        expect(Math.max(Math.abs(first.x), Math.abs(first.y))).toBeLessThanOrEqual(3);
    });

    it("rainbow gives each character a hue of the wheel, fade shows it over `d` seconds", () => {
        const glyph = glyphOf(0);
        effectNamed("rainbow")?.(glyph, 0, {});
        expect(glyph.color).toBeInstanceOf(Color);
        expect((glyph.color as Color).toHsl().h).toBeCloseTo(0);
        const fading = glyphOf(0, 10, 0.1);
        effectNamed("fade")?.(fading, 5, { d: 0.4 });
        expect(fading.alpha).toBeCloseTo(0.25);
    });

    it("textEffect() names an effect of its own; an unknown name is left out", () => {
        const pulse = vi.fn<TextEffect>((glyph: TextGlyph): void => {
            glyph.scale = 2;
        });
        textEffect("pulse-test", pulse);
        const block = textBlock("[fx=pulse-test a=1]ab[/fx]", { size: 10 });
        const drawn = record(() => g.text(block, 0, 0));
        expect(pulse).toHaveBeenCalledTimes(2);
        expect(pulse.mock.calls[0]?.[2]).toEqual({ a: 1 });
        expect(drawn).toContainEqual(["scale", 2, 2]);
        const warn = vi.spyOn(console, "warn").mockImplementation((): void => undefined);
        const unknown = textBlock("[fx=nothing-here]ab[/fx]", { size: 10 });
        expect(fills(() => g.text(unknown, 0, 0))).toHaveLength(2);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });
});

describe("drawing with effects", () => {
    it("draws the runs with effects character by character, the others in one piece", () => {
        const block = textBlock("ab [wave a=0]cd[/wave]", { size: 10 });
        const drawn = fills(() => g.text(block, 0, 0));
        // each character turns around its middle: its left half a width before, on a whole pixel
        expect(drawn).toEqual([
            ["fillText", "ab ", 0, 9],
            ["fillText", "c", -2, 4],
            ["fillText", "d", -2, 4],
        ]);
        const moves = record(() => g.text(block, 0, 0)).filter((entry: CtxEntry): boolean => entry[0] === "translate");
        // the middles of c and d: 15 + 2.5 and 20 + 2.5, half the ascent (8 × 0.5 here) above the baseline
        expect(moves.slice(1)).toEqual([
            ["translate", 17.5, 5],
            ["translate", 22.5, 5],
        ]);
    });

    it("styles the value of a template with the effects around its slot", () => {
        const tpl = textTemplate("Hi [wave a=0]{{name}}[/wave]!");
        const block = textBlock(tpl, { size: 10, values: { name: "Al" } });
        expect(fills(() => g.text(block, 0, 0)).map((entry: CtxEntry): unknown => entry[1])).toEqual([
            "Hi ",
            "A",
            "l",
            "!",
        ]);
    });
});

describe("reveal", () => {
    it("shows the characters one by one with update(dt), an emoji as one", () => {
        const block = textBlock("ab😀c", { size: 10, reveal: 10 });
        expect(block.glyphCount).toBe(4);
        expect(block.visibleCount).toBe(0);
        expect(block.revealing).toBe(true);
        expect(fills(() => g.text(block, 0, 0))).toEqual([]);
        block.update(0.25);
        expect(block.visibleCount).toBe(2);
        expect(fills(() => g.text(block, 0, 0))).toEqual([["fillText", "ab", 0, 9]]);
        block.update(0.1);
        expect(fills(() => g.text(block, 0, 0))).toEqual([["fillText", "ab😀", 0, 9]]);
        block.update(1);
        expect(block.visibleCount).toBe(4);
        expect(block.revealing).toBe(false);
    });

    it("calls onReveal for each character shown, not for skip(); restart() starts again", () => {
        const onReveal = vi.fn();
        const block = textBlock("abcd", { size: 10, reveal: 20, onReveal });
        block.update(0.1);
        expect(onReveal.mock.calls).toEqual([
            ["a", 0],
            ["b", 1],
        ]);
        block.skip();
        expect(block.visibleCount).toBe(4);
        expect(block.revealing).toBe(false);
        expect(onReveal).toHaveBeenCalledTimes(2);
        block.restart();
        expect(block.visibleCount).toBe(0);
        expect(block.time).toBe(0);
        expect(block.revealing).toBe(true);
    });

    it("reveals in reading order across lines and runs, and again from the start for a new text", () => {
        const block = textBlock("ab\n[color=#f00]cd[/color]", { size: 10, reveal: 1 });
        block.visibleCount = 3;
        expect(fills(() => g.text(block, 0, 0)).map((entry: CtxEntry): unknown => entry[1])).toEqual(["ab", "c"]);
        block.text = "xyz";
        expect(block.visibleCount).toBe(0);
    });

    it("gives the age of each character to its effects: [fade] shows them as the reveal reaches them", () => {
        (fakeCtx as unknown as { globalAlpha: number }).globalAlpha = 1;
        const block = textBlock("[fade d=1]abc[/fade]", { size: 10, reveal: 10 });
        block.update(0.2);
        block.update(0.2);
        const drawn = record(() => g.text(block, 0, 0));
        const alphas = drawn.filter((entry: CtxEntry): boolean => entry[0] === "globalAlpha=");
        // a and b shown at 0.2 s are 0.2 s old: a fifth of their fade; c, shown at 0.4 s, is not drawn yet
        expect(alphas[0]?.[1]).toBeCloseTo(0.2);
        expect(
            drawn
                .filter((entry: CtxEntry): boolean => entry[0] === "fillText")
                .map((entry: CtxEntry): unknown => entry[1]),
        ).toEqual(["a", "b"]);
    });

    it("works without a reveal speed: visibleCount alone (a tween)", () => {
        const block = textBlock("abcd", { size: 10 });
        expect(block.visibleCount).toBe(4);
        block.visibleCount = 1;
        expect(fills(() => g.text(block, 0, 0))).toEqual([["fillText", "a", 0, 9]]);
        expect(block.revealing).toBe(false);
    });
});

describe("toJSON", () => {
    it("writes the segments and the options, and textBlock(data) reads them back", () => {
        const block = textBlock("a [wave]b[/wave]", { size: 12, color: Color.hex("#ff0000"), width: 100 });
        const data = JSON.parse(JSON.stringify(block)) as TextBlockData;
        expect(data.segments).toEqual([{ text: "a " }, { text: "b", effects: [{ name: "wave" }] }] as TextSegment[]);
        expect(data.options).toEqual({ size: 12, color: "#ff0000", width: 100 });
        const copy = textBlock(data);
        expect(copy.measure()).toEqual(block.measure());
        expect(copy.segments).toEqual(block.segments);
    });

    it("writes a template by its source and its values, a font of `fonts` by its key", () => {
        const tpl = textTemplate("{{n:int}} gold");
        const block = textBlock(tpl, { values: { n: 3 }, font: "title", fonts: { title: "Georgia" } });
        const data = block.toJSON();
        expect(data).toEqual({
            template: "{{n:int}} gold",
            options: { values: { n: 3 }, font: "title", fonts: { title: "Georgia" } },
        });
        const copy = textBlock(data, { fonts: { title: "serif" } });
        expect(copy.segments).toEqual([{ text: "3" }, { text: " gold" }]);
        expect(copy.options.fonts).toEqual({ title: "serif" });
    });
});
