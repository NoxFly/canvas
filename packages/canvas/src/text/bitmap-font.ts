/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { measureWidth } from "./measure";
import { type FieldFontOptions, makeGlyphSource } from "./sdf-generator";

/** A glyph of a bitmap font, in the pixels of its page, as a BMFont file describes it. */
export interface BitmapGlyph {
    /** Its code point. */
    readonly id: number;
    /** Its rectangle on its page, from the top-left. */
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Where it is drawn from the pen: `yoffset` from the top of the line. */
    readonly xoffset: number;
    readonly yoffset: number;
    /** How far the pen moves after it. */
    readonly xadvance: number;
    readonly page: number;
}

/** `amount` pixels added between `first` and `second` (code points): usually negative, `AV` closer. */
export interface BitmapKerning {
    readonly first: number;
    readonly second: number;
    readonly amount: number;
}

/**
 * The distance field the pages of a font hold, instead of pictures: `sdf` and `psdf` in one channel (red), `msdf`
 * and `mtsdf` in three (their median). A value of 0.5 is on the edge of a glyph; `range` texels hold the distances,
 * half inside, half outside.
 */
export interface FontField {
    readonly type: "sdf" | "psdf" | "msdf" | "mtsdf";
    /** `distanceRange` of msdf-atlas-gen and msdf-bmfont, in texels of the pages. */
    readonly range: number;
}

/** What a BMFont file says (text, XML or JSON), as {@link parseBmfont} reads it. */
export interface BitmapFontData {
    /** The name of the font it was made from. */
    readonly face: string;
    /** Its size in the pixels of the pages: a text of that size draws the glyphs one texel per pixel. */
    readonly size: number;
    /** From the top of a line to the top of the next. */
    readonly lineHeight: number;
    /** From the top of a line to its baseline. */
    readonly base: number;
    /** The glyphs were smoothed (antialiased) by the exporter: they are drawn with smoothing. */
    readonly smooth: boolean;
    /** The pictures of the pages, by number, relative to the font file. */
    readonly pages: readonly string[];
    readonly chars: readonly BitmapGlyph[];
    readonly kernings: readonly BitmapKerning[];
    /** The pages are distance fields: `distanceField` of a BMFont JSON file, `atlas` of msdf-atlas-gen. */
    readonly field?: FontField | null;
}

/** Settings of a {@link BitmapFont}. */
export interface BitmapFontOptions {
    /** Default: the face of the file. */
    name?: string;
    /** Smoothing of the pages when a glyph is scaled; default: whether the exporter smoothed them (`false`: pixel art). */
    smoothing?: boolean;
    /** CSS family that draws the characters the font has no glyph for. Default `"sans-serif"`. */
    fallback?: string;
}

/**
 * Where the glyphs of a font made at run time come from: made the first time they are asked for, with their
 * kerning. @internal
 */
export interface GlyphSource {
    glyph(code: number): BitmapGlyph | undefined;
    kerning(first: number, second: number): number;
}

/** Calls of {@link BitmapFont.walk}: a glyph at the pen, or text without glyphs to draw with the fallback font. */
export interface GlyphVisitor {
    glyph(glyph: BitmapGlyph, x: number): void;
    missing(text: string, x: number): void;
}

/** One key per pair of code points (up to U+10FFFF: 21 bits each, within the safe integers). */
function pairKey(first: number, second: number): number {
    return first * 0x200000 + second;
}

/** The printable characters of ASCII, from the space to `~`. */
const ASCII: string = String.fromCharCode(...Array.from({ length: 95 }, (_: unknown, i: number): number => 32 + i));

/**
 * A font drawn from pictures: each glyph is a rectangle of a page, exported by a tool such as AngelCode BMFont,
 * Hiero or msdf-bmfont (`loadFont()` reads the file and its pages). Sharp at a whole multiple of its `size`, which
 * a pixel font wants. A character it has no glyph for (an emoji, an accent left out) is drawn with the CSS
 * `fallback` font, at the same size. Use it as the `font` of a text block.
 *
 * Its pages can be distance fields (`field`): an MSDF font of msdf-atlas-gen, or an SDF one made at run time from a
 * CSS font by {@link BitmapFont.from}. Its glyphs are then sharp at any size, with an outline and a shadow.
 */
export class BitmapFont {
    /** The printable characters of ASCII: `chars` of {@link BitmapFont.from}, or the charset of msdf-atlas-gen. */
    public static readonly ASCII: string = ASCII;
    /** ASCII and the printable characters of Latin-1 (U+00A0 to U+00FF): the accents of Western Europe. */
    public static readonly LATIN1: string =
        ASCII + String.fromCharCode(...Array.from({ length: 96 }, (_: unknown, i: number): number => 160 + i));

    public readonly name: string;
    public readonly size: number;
    public readonly lineHeight: number;
    public readonly base: number;
    public readonly pages: readonly CanvasImageSource[];
    public readonly smoothing: boolean;
    public readonly fallback: string;
    /** The distance field of its pages, or null for pictures. */
    public readonly field: FontField | null;
    readonly #glyphs = new Map<number, BitmapGlyph>();
    readonly #kernings = new Map<number, number>();
    readonly #source: GlyphSource | null;

    /**
     * A font whose glyphs are made from the CSS font `css` the first time they are drawn (`fillText` in a small
     * canvas), kept in an atlas of its own: an SDF (`field: "sdf"`, default) sharp from about a quarter to four
     * times its `size` in WebGL and in Canvas2D, with an outline and a shadow, or the glyphs as they are
     * (`field: "none"`). `chars` are made at once (`BitmapFont.ASCII`, `BitmapFont.LATIN1`): about 50 ms for
     * ASCII at 48 pixels. Call it once the CSS font is loaded: its glyphs are made again when it comes.
     *
     * ```js
     * const serif = BitmapFont.from("Georgia, serif", { size: 48, chars: BitmapFont.ASCII });
     * const title = textBlock("Level 1", { font: serif, size: 96, outline: { color: "#000", width: 3 } });
     * ```
     */
    public static from(css: string, options: FieldFontOptions = {}): BitmapFont {
        const made = makeGlyphSource(css, options);
        const font = new BitmapFont(made.data, made.pages, { fallback: css, ...options }, made.source);
        made.warm();
        return font;
    }

    /** `pages`: the pictures of `data.pages`, in the same order, loaded. */
    public constructor(
        data: BitmapFontData,
        pages: readonly CanvasImageSource[],
        options: BitmapFontOptions = {},
        source: GlyphSource | null = null,
    ) {
        if (!(data.size > 0) || !(data.lineHeight > 0)) {
            throw new RangeError("BitmapFont: the size and the line height must be positive");
        }

        this.name = options.name ?? data.face;
        this.size = data.size;
        this.lineHeight = data.lineHeight;
        this.base = data.base;
        this.pages = [...pages];
        this.smoothing = options.smoothing ?? data.smooth;
        this.fallback = options.fallback ?? "sans-serif";
        this.field = data.field ?? null;
        this.#source = source;

        for (const glyph of data.chars) {
            this.#glyphs.set(glyph.id, glyph);
        }

        for (const { first, second, amount } of data.kernings) {
            this.#kernings.set(pairKey(first, second), amount);
        }
    }

    /** The glyph of a code point, if the font has one. */
    public glyph(code: number): BitmapGlyph | undefined {
        return this.#source ? this.#source.glyph(code) : this.#glyphs.get(code);
    }

    /** Pixels of the pages added between two code points. */
    public kerning(first: number, second: number): number {
        if (this.#source) {
            return this.#source.kerning(first, second);
        }

        return this.#kernings.get(pairKey(first, second)) ?? 0;
    }

    /** The width of `text` at `size` pixels: advances, kerning, and the fallback font for what has no glyph. */
    public measure(text: string, size: number = this.size): number {
        return this.walk(text, size, 0, 0, `${size}px ${this.fallback}`, null);
    }

    /**
     * Goes through `text` at `size` pixels and returns its width: each glyph at the pen, kerning included, and each
     * piece without glyphs measured in the CSS `fallbackFont`. `extra` pixels of the pages are added to each advance
     * (a bold made by drawing twice), `spacing` pixels of the size after each character (then without kerning).
     */
    public walk(
        text: string,
        size: number,
        extra: number,
        spacing: number,
        fallbackFont: string,
        visitor: GlyphVisitor | null,
    ): number {
        const scale = size / this.size;
        let x = 0;
        let previous = -1;
        let missing = "";

        for (const char of text) {
            const code = char.codePointAt(0) as number;
            const glyph = this.glyph(code);

            if (!glyph) {
                missing += char;
                previous = -1;
                continue;
            }

            if (missing !== "") {
                visitor?.missing(missing, x);
                x += measureWidth(missing, fallbackFont) + spacing * [...missing].length;
                missing = "";
            }

            if (previous >= 0 && spacing === 0) {
                x += this.kerning(previous, code) * scale;
            }

            visitor?.glyph(glyph, x);
            x += (glyph.xadvance + extra) * scale + spacing;
            previous = code;
        }

        if (missing !== "") {
            visitor?.missing(missing, x);
            x += measureWidth(missing, fallbackFont) + spacing * [...missing].length;
        }

        return x;
    }
}
