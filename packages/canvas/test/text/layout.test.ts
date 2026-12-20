/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    graphemes,
    type LaidLine,
    type LaidRun,
    type Layout,
    type LayoutOptions,
    type LayoutStyle,
    layoutText,
    type StyledText,
    tokenize,
} from "../../src/text/layout";

/** A fixed-width font: each character is half the size wide. */
function measure(text: string, font: string): number {
    const size = Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? "10");
    return graphemes(text).length * size * 0.5;
}

function style(size: number): LayoutStyle {
    return { font: `normal ${size}px mono`, size, ascent: size * 0.8, descent: size * 0.2 };
}

const STYLES: LayoutStyle[] = [style(10), style(20)];

const DEFAULTS: LayoutOptions = {
    width: Infinity,
    height: Infinity,
    maxLines: Infinity,
    lineHeight: 1.2,
    align: "left",
    overflow: "ellipsis",
    ellipsis: "…",
    breakWords: true,
};

function lay(runs: string | StyledText[], options: Partial<LayoutOptions> = {}, letterSpacing = 0): Layout {
    const styled = typeof runs === "string" ? [{ text: runs, style: 0 }] : runs;
    const tokens = tokenize(styled, STYLES, measure, letterSpacing);
    return layoutText(tokens, STYLES, measure, { ...DEFAULTS, ...options });
}

/** The text of each line. */
function lines(layout: Layout): string[] {
    return layout.lines.map((line: LaidLine): string => line.runs.map((run: LaidRun): string => run.text).join(""));
}

describe("layoutText: breaking", () => {
    it("keeps one line per \\n without a width", () => {
        const layout = lay("hello world\nsecond");
        expect(lines(layout)).toEqual(["hello world", "second"]);
        expect(layout.width).toBe(55);
        expect(layout.height).toBe(24);
    });

    it("wraps at the spaces, the spaces at the end of a line dropped", () => {
        const layout = lay("aaa bbb ccc ddd", { width: 40 });
        expect(lines(layout)).toEqual(["aaa bbb", "ccc ddd"]);
        expect(layout.lines.map((line: LaidLine): number => line.width)).toEqual([35, 35]);
        expect(layout.width).toBe(40);
    });

    it("keeps the spaces that start a paragraph", () => {
        expect(lines(lay("  ab\n cd"))).toEqual(["  ab", " cd"]);
    });

    it("breaks after a hyphen, not after a lone minus sign", () => {
        expect(lines(lay("well-known", { width: 30 }))).toEqual(["well-", "known"]);
        expect(lines(lay("-5 -5", { width: 10 }))).toEqual(["-5", "-5"]);
    });

    it("shows a soft hyphen only where it breaks the line", () => {
        expect(lines(lay("extra\u00adordinary", { width: 40 }))).toEqual(["extra-", "ordinary"]);
        expect(lines(lay("extra\u00adordinary"))).toEqual(["extraordinary"]);
        expect(lines(lay("a\u200bbc", { width: 10 }))).toEqual(["a", "bc"]);
    });

    it("breaks between two ideographs", () => {
        expect(lines(lay("漢字漢字", { width: 10 }))).toEqual(["漢字", "漢字"]);
    });

    it("cuts a word wider than a line between characters, with a hyphen when asked", () => {
        expect(lines(lay("abcdefgh", { width: 20 }))).toEqual(["abcd", "efgh"]);
        expect(lines(lay("abcdefgh", { width: 20, breakWords: "hyphen" }))).toEqual(["abc-", "def-", "gh"]);
        expect(lines(lay("abcdefgh", { width: 20, breakWords: false }))).toEqual(["abcdefgh"]);
    });

    it("moves a long word to its own line before cutting it", () => {
        expect(lines(lay("ab abcdefgh", { width: 20 }))).toEqual(["ab", "abcd", "efgh"]);
    });

    it("keeps a word whole across a change of style", () => {
        const runs: StyledText[] = [
            { text: "ab ab", style: 0 },
            { text: "cd", style: 1 },
        ];
        // "abcd" is one word: it goes to the next line whole
        const layout = lay(runs, { width: 40 });
        expect(lines(layout)).toEqual(["ab", "abcd"]);
        expect(layout.lines[1]?.runs.map((run: LaidRun): unknown[] => [run.text, run.style])).toEqual([
            ["ab", 0],
            ["cd", 1],
        ]);
    });

    it("counts an emoji as one character", () => {
        expect(graphemes("a👍🏽b")).toEqual(["a", "👍🏽", "b"]);
        expect(lay("👍🏽👍🏽").width).toBe(10);
    });

    it("adds the letter spacing after each character", () => {
        expect(lay("abc", {}, 2).width).toBe(21);
    });
});

describe("layoutText: truncation", () => {
    it("keeps maxLines and ends the last one with an ellipsis that fits", () => {
        const layout = lay("aaa bbb ccc ddd", { width: 40, maxLines: 1 });
        expect(lines(layout)).toEqual(["aaa bbb…"]);
        expect(layout.truncated).toBe(true);

        const tight = lay("aaaaaaaa bbb", { width: 40, maxLines: 1 });
        expect(lines(tight)).toEqual(["aaaaaaa…"]);
    });

    it("clips without an ellipsis, or shows everything", () => {
        expect(lines(lay("aaa bbb ccc ddd", { width: 40, maxLines: 1, overflow: "clip" }))).toEqual(["aaa bbb"]);
        expect(lines(lay("aaa bbb ccc ddd", { width: 40, maxLines: 1, overflow: "visible" }))).toHaveLength(2);
    });

    it("keeps the lines that fit in the height, and at least one", () => {
        expect(lay("a\nb\nc", { height: 25 }).lines).toHaveLength(2);
        expect(lay("a\nb\nc", { height: 1 }).lines).toHaveLength(1);
    });

    it("takes the ellipsis' own text", () => {
        expect(lines(lay("a\nb", { maxLines: 1, ellipsis: "..." }))).toEqual(["a..."]);
    });
});

describe("layoutText: placing", () => {
    it("aligns the lines in the width", () => {
        const center = lay("ab\nabcd", { align: "center" });
        expect(center.lines.map((line: LaidLine): number | undefined => line.runs[0]?.x)).toEqual([5, 0]);
        const right = lay("ab", { align: "right", width: 40 });
        expect(right.lines[0]?.runs[0]?.x).toBe(30);
    });

    it("justifies the lines that wrap, not the last one of a paragraph", () => {
        const layout = lay("aa b cc ddddd", { width: 40, align: "justify" });
        const first = layout.lines[0];
        // the spaces are gaps between the runs, widened by 2.5 each
        expect(first?.runs.map((run: LaidRun): unknown[] => [run.text, run.x])).toEqual([
            ["aa", 0],
            ["b", 17.5],
            ["cc", 30],
        ]);
        expect(first?.width).toBe(40);
        expect(layout.lines[1]?.runs[0]?.x).toBe(0);
    });

    it("sets each line's height from its largest style, its baseline in the middle of the line", () => {
        const layout = lay([
            { text: "a", style: 0 },
            { text: "B\nc", style: 1 },
        ]);
        // style 1: 24 high, 20 of font centered (2 above), ascent 16
        expect(layout.lines.map((line: LaidLine): number[] => [line.top, line.height, line.baseline])).toEqual([
            [0, 24, 18],
            [24, 24, 42],
        ]);
    });

    it("merges the pieces of one style into one run", () => {
        expect(lay("one two three").lines[0]?.runs).toHaveLength(1);
    });
});

describe("layoutText: line height of each font", () => {
    it("takes the line height of each style when the layout gives none", () => {
        const tall: LayoutStyle = { ...style(10), lineHeight: 2 };
        const tokens = tokenize([{ text: "a\nb", style: 0 }], [tall], measure);
        const layout = layoutText(tokens, [tall], measure, { ...DEFAULTS, lineHeight: null });
        expect(layout.height).toBe(40);
        const plain = layoutText(tokenize([{ text: "a", style: 0 }], STYLES, measure), STYLES, measure, {
            ...DEFAULTS,
            lineHeight: null,
        });
        expect(plain.height).toBe(12);
    });
});
