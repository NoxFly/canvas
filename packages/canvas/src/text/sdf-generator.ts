/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** The glyphs of a CSS font made at run time, as a distance field or as they are, in an atlas of their own. @internal */

import { type AnyCanvas, type Context2D, create2d } from "../render/canvas-factory";
import { VERSION } from "../render/image-source";
import type { BitmapFontData, BitmapFontOptions, BitmapGlyph, GlyphSource } from "./bitmap-font";
import { keepPagePixels, type PixelGrid } from "./field";
import { fontGeneration, isFontReady } from "./measure";

/** Settings of `BitmapFont.from`. */
export interface FieldFontOptions extends BitmapFontOptions {
    /** Pixels of the glyphs in the atlas: a text of this size draws them one texel per pixel. Default 48. */
    size?: number;
    /** `"sdf"` (default): a distance field, sharp when it is scaled; `"none"`: the glyphs as they are. */
    field?: "sdf" | "none";
    /** Made at once, rather than the first time they are drawn: `BitmapFont.ASCII`, `BitmapFont.LATIN1`. */
    chars?: string;
    /** Texels of distance on each side of the edge of a glyph: room for an outline. Default `size / 6`. */
    radius?: number;
}

/** What `BitmapFont.from` builds its font with. @internal */
export interface MadeFont {
    readonly data: BitmapFontData;
    readonly pages: readonly CanvasImageSource[];
    readonly source: GlyphSource;
    /** Makes the glyphs of `chars`. */
    warm(): void;
}

const FAR = 1e20;
const SQRT2: number = Math.SQRT2;
const FIRST_SIDE = 512;
const LAST_SIDE = 4096;
/** Drawn with the CSS font rather than made: an emoji keeps its colors. */
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/**
 * The nearest site of each sample of `grid` (`width × height`, a row after the other; a site holds 0, the others a
 * large number), as its index, or -1 without any; `grid` gets the squared distances to them. The lower envelope of
 * the parabolas rooted at each sample (Felzenszwalb and Huttenlocher), by columns then by rows: exact and linear.
 * @internal
 */
export function nearestSites(grid: Float64Array, width: number, height: number): Int32Array {
    const longest = Math.max(width, height);
    const line = new Float64Array(longest);
    const out = new Float64Array(longest);
    const from = new Int32Array(longest);
    const roots = new Int32Array(longest);
    const bounds = new Float64Array(longest + 1);
    // the row of the nearest site of the column, then the index of the nearest site
    const rows = new Int32Array(width * height);
    const nearest = new Int32Array(width * height);

    const envelope = (n: number): void => {
        let k = 0;
        roots[0] = 0;
        bounds[0] = -Infinity;
        bounds[1] = Infinity;

        for (let q = 1; q < n; q++) {
            const fq = (line[q] as number) + q * q;
            let root = roots[k] as number;
            let s = (fq - (line[root] as number) - root * root) / (2 * q - 2 * root);

            while (s <= (bounds[k] as number)) {
                k--;
                root = roots[k] as number;
                s = (fq - (line[root] as number) - root * root) / (2 * q - 2 * root);
            }

            k++;
            roots[k] = q;
            bounds[k] = s;
            bounds[k + 1] = Infinity;
        }

        k = 0;

        for (let q = 0; q < n; q++) {
            while ((bounds[k + 1] as number) < q) {
                k++;
            }

            const root = roots[k] as number;
            const dq = q - root;
            out[q] = dq * dq + (line[root] as number);
            from[q] = root;
        }
    };

    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
            line[y] = grid[y * width + x] as number;
        }

        envelope(height);

        for (let y = 0; y < height; y++) {
            grid[y * width + x] = out[y] as number;
            rows[y * width + x] = from[y] as number;
        }
    }

    for (let y = 0; y < height; y++) {
        const row = y * width;

        for (let x = 0; x < width; x++) {
            line[x] = grid[row + x] as number;
        }

        envelope(width);

        for (let x = 0; x < width; x++) {
            const column = from[x] as number;
            const squared = out[x] as number;
            const site = (rows[row + column] as number) * width + column;
            grid[row + x] = squared;
            nearest[row + x] = squared < FAR ? site : -1;
        }
    }

    return nearest;
}

/**
 * How far the edge is from the center of a pixel covered at `a` (0 to 1) by a straight edge whose normal (toward
 * the inside, unit) is (nx, ny): positive when the center is outside. Gustavson and Strand (2011), the area of a
 * pixel cut by a line at that angle.
 */
function edgeDistance(nx: number, ny: number, a: number): number {
    let gx = Math.abs(nx);
    let gy = Math.abs(ny);

    if (gx === 0 || gy === 0) {
        return 0.5 - a;
    }

    if (gx < gy) {
        const swap = gx;
        gx = gy;
        gy = swap;
    }

    const corner = (0.5 * gy) / gx;

    if (a < corner) {
        return 0.5 * (gx + gy) - Math.sqrt(2 * gx * gy * a);
    }

    if (a < 1 - corner) {
        return (0.5 - a) * gx;
    }

    return -0.5 * (gx + gy) + Math.sqrt(2 * gx * gy * (1 - a));
}

/**
 * The distance field of a glyph drawn antialiased: `alpha` (0 to 255, a pixel every 4 values from `offset`, as in an
 * `ImageData`) of `width × height` pixels. Each pixel the edge crosses (partly covered, or covered beside an empty
 * one) holds a point of the edge, found from its coverage and the direction of the gradient of the coverage; each
 * pixel takes the distance to the point of its nearest such pixel (exact transform), negative outside. Each value is
 * 0.5 on the edge, 1 at `radius` pixels inside, 0 as far outside, as a byte. @internal
 */
export function fieldOfCoverage(
    alpha: ArrayLike<number>,
    width: number,
    height: number,
    radius: number,
    offset = 3,
): Uint8ClampedArray {
    const count = width * height;
    const coverage = new Float32Array(count);
    const sites = new Float64Array(count).fill(FAR);
    const pointX = new Float32Array(count);
    const pointY = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        coverage[i] = (alpha[i * 4 + offset] as number) / 255;
    }

    const at = (x: number, y: number): number => {
        if (x < 0 || y < 0 || x >= width || y >= height) {
            return 0;
        }

        return coverage[y * width + x] as number;
    };

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            const a = coverage[i] as number;
            const beside = at(x - 1, y) === 0 || at(x + 1, y) === 0 || at(x, y - 1) === 0 || at(x, y + 1) === 0;

            if (a === 0 || (a === 1 && !beside)) {
                continue;
            }

            // the gradient of the coverage (Sobel, √2 in the middle): toward the inside
            const gx =
                at(x + 1, y - 1)
                + SQRT2 * at(x + 1, y)
                + at(x + 1, y + 1)
                - at(x - 1, y - 1)
                - SQRT2 * at(x - 1, y)
                - at(x - 1, y + 1);
            const gy =
                at(x - 1, y + 1)
                + SQRT2 * at(x, y + 1)
                + at(x + 1, y + 1)
                - at(x - 1, y - 1)
                - SQRT2 * at(x, y - 1)
                - at(x + 1, y - 1);
            const length = Math.sqrt(gx * gx + gy * gy);
            const nx = length > 0 ? gx / length : 0;
            const ny = length > 0 ? gy / length : 0;
            const d = edgeDistance(nx, ny, a);
            sites[i] = 0;
            pointX[i] = x + nx * d;
            pointY[i] = y + ny * d;
        }
    }

    const nearest = nearestSites(sites, width, height);
    const field = new Uint8ClampedArray(count);

    for (let i = 0; i < count; i++) {
        const site = nearest[i] as number;
        const x = i % width;
        const y = (i - x) / width;
        const dx = site < 0 ? 0 : x - (pointX[site] as number);
        const dy = site < 0 ? 0 : y - (pointY[site] as number);
        const distance = site < 0 ? radius : Math.sqrt(dx * dx + dy * dy);
        const inside = (coverage[i] as number) >= 0.5;
        const signed = inside ? distance : -distance;
        field[i] = Math.round((0.5 + signed / (2 * radius)) * 255);
    }

    return field;
}

/** The glyphs of a CSS font, made the first time they are asked for and packed in rows (shelves) of one page. */
class GlyphMaker implements GlyphSource {
    readonly #font: string;
    readonly #field: boolean;
    readonly #pad: number;
    readonly #radius: number;
    readonly #base: number;
    readonly #fallbackHeights: { ascent: number; descent: number };
    readonly #page: { canvas: AnyCanvas; context: Context2D };
    #image: ImageData;
    #scratch: { canvas: AnyCanvas; context: Context2D } | null = null;
    readonly #glyphs = new Map<number, BitmapGlyph | null>();
    readonly #kernings = new Map<number, number>();
    #shelfX = 0;
    #shelfY = 0;
    #shelfHeight = 0;
    #version = 0;
    #generation: number;
    /** Made before the CSS font was loaded: with a fallback font, made again when it comes. */
    #provisional: boolean;

    public constructor(font: string, field: boolean, radius: number, base: number, size: number) {
        this.#font = font;
        this.#field = field;
        this.#radius = radius;
        this.#pad = field ? Math.ceil(radius) : 1;
        this.#base = base;
        this.#fallbackHeights = { ascent: size * 0.8, descent: size * 0.2 };
        this.#page = create2d(FIRST_SIDE, FIRST_SIDE);
        this.#image = this.#page.context.createImageData(FIRST_SIDE, FIRST_SIDE);
        this.#generation = fontGeneration();
        this.#provisional = !isFontReady(font);
        keepPagePixels(this.#page.canvas, this.#image);
        this.#touch();
    }

    public get page(): AnyCanvas {
        return this.#page.canvas;
    }

    public glyph(code: number): BitmapGlyph | undefined {
        this.#check();
        let glyph = this.#glyphs.get(code);

        if (glyph === undefined) {
            glyph = this.#make(code);
            this.#glyphs.set(code, glyph);
        }

        return glyph ?? undefined;
    }

    public kerning(first: number, second: number): number {
        const key = first * 0x200000 + second;
        let amount = this.#kernings.get(key);

        if (amount === undefined) {
            const context = this.#scratchContext(1, 1);
            const a = String.fromCodePoint(first);
            const b = String.fromCodePoint(second);
            const pair = context.measureText(a + b).width;
            amount = pair - context.measureText(a).width - context.measureText(b).width;
            this.#kernings.set(key, amount);
        }

        return amount;
    }

    /** A glyph made with a fallback font is made again once the CSS font is loaded. */
    #check(): void {
        if (!this.#provisional) {
            return;
        }

        const generation = fontGeneration();

        if (generation === this.#generation) {
            return;
        }

        this.#generation = generation;
        this.#provisional = !isFontReady(this.#font);

        if (!this.#provisional) {
            this.#glyphs.clear();
            this.#kernings.clear();
            this.#image.data.fill(0);
            this.#shelfX = 0;
            this.#shelfY = 0;
            this.#shelfHeight = 0;
            this.#page.context.putImageData(this.#image, 0, 0);
            this.#touch();
        }
    }

    #make(code: number): BitmapGlyph | null {
        const char = String.fromCodePoint(code);

        if (code < 32 || PICTOGRAPHIC.test(char)) {
            return null;
        }

        const context = this.#scratchContext(1, 1);
        const metrics = context.measureText(char);
        const left = Math.ceil(metrics.actualBoundingBoxLeft ?? 0);
        const right = Math.ceil(metrics.actualBoundingBoxRight ?? metrics.width);
        const ascent = Math.ceil(metrics.actualBoundingBoxAscent ?? this.#fallbackHeights.ascent);
        const descent = Math.ceil(metrics.actualBoundingBoxDescent ?? this.#fallbackHeights.descent);
        const inkWidth = left + right;
        const inkHeight = ascent + descent;
        const pad = this.#pad;
        const blank = { id: code, x: 0, y: 0, width: 0, height: 0, xoffset: 0, yoffset: 0, page: 0 };

        if (inkWidth <= 0 || inkHeight <= 0 || char.trim() === "") {
            return { ...blank, xadvance: metrics.width };
        }

        const width = inkWidth + 2 * pad;
        const height = inkHeight + 2 * pad;
        const at = this.#place(width, height);

        if (!at) {
            return { ...blank, xadvance: metrics.width };
        }

        const scratch = this.#scratchContext(width, height);
        scratch.clearRect(0, 0, width, height);
        scratch.fillText(char, pad + left, pad + ascent);
        const pixels = scratch.getImageData(0, 0, width, height).data;
        this.#write(pixels, at.x, at.y, width, height);
        return {
            id: code,
            x: at.x,
            y: at.y,
            width,
            height,
            xoffset: -left - pad,
            yoffset: this.#base - ascent - pad,
            xadvance: metrics.width,
            page: 0,
        };
    }

    /** The glyph's pixels into the page: its field (grey, opaque), or white at its coverage. */
    #write(pixels: ArrayLike<number>, x: number, y: number, width: number, height: number): void {
        const target = this.#image.data;
        const stride = this.#image.width;
        const field = this.#field ? fieldOfCoverage(pixels, width, height, this.#radius) : null;

        for (let row = 0; row < height; row++) {
            for (let column = 0; column < width; column++) {
                const i = row * width + column;
                const o = ((y + row) * stride + x + column) * 4;
                const value = field ? (field[i] as number) : 255;
                target[o] = value;
                target[o + 1] = value;
                target[o + 2] = value;
                target[o + 3] = field ? 255 : (pixels[i * 4 + 3] as number);
            }
        }

        this.#page.context.putImageData(this.#image, 0, 0, x, y, width, height);
        this.#touch();
    }

    /** Where a cell of `width × height` goes, a texel apart from the others; the page grows when it is full. */
    #place(width: number, height: number): { x: number; y: number } | null {
        for (;;) {
            const side = this.#image.width;

            if (this.#shelfX + width > side) {
                this.#shelfX = 0;
                this.#shelfY += this.#shelfHeight + 1;
                this.#shelfHeight = 0;
            }

            if (this.#shelfY + height <= this.#image.height && width <= side) {
                const at = { x: this.#shelfX, y: this.#shelfY };
                this.#shelfX += width + 1;
                this.#shelfHeight = Math.max(this.#shelfHeight, height);
                return at;
            }

            if (!this.#grow()) {
                return null;
            }
        }
    }

    /** Doubles the page (its height first), keeping its glyphs where they are; false past 4096 texels. */
    #grow(): boolean {
        const old = this.#image;
        const wider = old.height > old.width;
        const width = wider ? old.width * 2 : old.width;
        const height = wider ? old.height : old.height * 2;

        if (width > LAST_SIDE || height > LAST_SIDE) {
            return false;
        }

        const { canvas, context } = this.#page;
        const image = context.createImageData(width, height);

        for (let row = 0; row < old.height; row++) {
            const start = row * old.width * 4;
            image.data.set(old.data.subarray(start, start + old.width * 4), row * width * 4);
        }

        canvas.width = width;
        canvas.height = height;
        context.putImageData(image, 0, 0);
        this.#image = image;
        keepPagePixels(canvas, image as PixelGrid);
        this.#touch();
        return true;
    }

    /** The page changed: the WebGL texture and the 2D decodings are made again. */
    #touch(): void {
        this.#version++;
        (this.#page.canvas as unknown as Record<symbol, number>)[VERSION] = this.#version;
    }

    /** The canvas glyphs are drawn in, at least `width × height`, with the font set. */
    #scratchContext(width: number, height: number): Context2D {
        let scratch = this.#scratch;

        if (!scratch || scratch.canvas.width < width || scratch.canvas.height < height) {
            const side = Math.max(64, width, height, scratch?.canvas.width ?? 0);
            scratch = create2d(side, side, { willReadFrequently: true });
            this.#scratch = scratch;
        }

        const context = scratch.context;
        context.font = this.#font;
        context.textAlign = "left";
        context.textBaseline = "alphabetic";
        context.fillStyle = "#fff";
        return context;
    }
}

/** The data, the page and the source of glyphs of `BitmapFont.from(css, options)`. @internal */
export function makeGlyphSource(css: string, options: FieldFontOptions): MadeFont {
    const size = options.size ?? 48;

    if (!(size > 0)) {
        throw new RangeError("BitmapFont.from: the size must be positive");
    }

    const field = (options.field ?? "sdf") === "sdf";
    const radius = options.radius ?? size / 6;
    const font = `${size}px ${css}`;
    const measure = create2d(1, 1).context;
    measure.font = font;
    const metrics = measure.measureText("M");
    const ascent = metrics.fontBoundingBoxAscent ?? size * 0.8;
    const descent = metrics.fontBoundingBoxDescent ?? size * 0.2;
    const lineHeight = size * 1.2;
    // the line is centered on the ascent and the descent of the font, as a CSS line box
    const base = ascent + (lineHeight - ascent - descent) / 2;
    const maker = new GlyphMaker(font, field, radius, base, size);
    const data: BitmapFontData = {
        face: css,
        size,
        lineHeight,
        base,
        smooth: options.smoothing ?? true,
        pages: [],
        chars: [],
        kernings: [],
        field: field ? { type: "sdf", range: 2 * radius } : null,
    };

    return {
        data,
        pages: [maker.page as CanvasImageSource],
        source: maker,
        warm: (): void => {
            for (const char of options.chars ?? "") {
                maker.glyph(char.codePointAt(0) as number);
            }
        },
    };
}
