/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** The drawing of the glyphs of bitmap fonts and of the icons of a text block. @internal */

import { Color } from "../core/color/color";
import { type AnyCanvas, type Context2D, createCanvas } from "../render/canvas-factory";
import type { GlyphRun, ImageCrop, Renderer } from "../render/renderer";
import { sourceSize } from "../render/source-size";
import type { SpriteFrame } from "../render/sprite";
import type { BitmapFont, BitmapGlyph, GlyphVisitor } from "./bitmap-font";

/** Rounds a position to whole device pixels, on each axis. */
export interface Snap {
    x(value: number): number;
    y(value: number): number;
}

/** No rounding: under a rotation or a skew, there are no whole pixels to land on. */
export const NO_SNAP: Snap = { x: (value: number): number => value, y: (value: number): number => value };

/**
 * Puts the runs on whole device pixels when the transform keeps the axes: the glyphs are sharp, and they land where
 * the WebGL atlas puts them (it rounds a text the same way).
 */
export function snapper(renderer: Renderer): Snap {
    const [a, b, c, d, e, f] = renderer.getTransform();

    if (b !== 0 || c !== 0 || a === 0 || d === 0) {
        return NO_SNAP;
    }

    return {
        x: (value: number): number => (Math.round(value * a + e) - e) / a,
        y: (value: number): number => (Math.round(value * d + f) - f) / d,
    };
}

/** How the glyphs of a bitmap font are drawn in a style. */
export interface BitmapLook {
    readonly font: BitmapFont;
    readonly size: number;
    /** CSS font of the characters without glyphs. */
    readonly fallback: string;
    /** A bold made by drawing each glyph again, one texel to the right. */
    readonly bold: boolean;
    /** An italic made by slanting the glyphs. */
    readonly italic: boolean;
}

/** A sprite drawn in a line of text: as high as the size of its style, on the baseline. */
export interface IconLook {
    readonly image: CanvasImageSource;
    readonly frame: SpriteFrame;
    readonly width: number;
    readonly height: number;
    readonly smoothing: boolean | null;
}

/** How far the slanted glyphs lean: x moves by this much for each unit above the baseline. */
export const SLANT = 0.2;
/** Pages tinted at most, all fonts together: the oldest one is let go beyond it. */
const TINTED_PAGES = 16;
const WHITE = new Color(1, 1, 1);

const tinted = new Map<string, AnyCanvas>();
const pageIds = new WeakMap<object, number>();
let nextPageId = 1;

/** A page of a font multiplied by a color, made once (fonts do not change their pages) and kept. */
function tintedPage(page: CanvasImageSource, color: Color): CanvasImageSource {
    const r = Math.round(color.r * 255);
    const g = Math.round(color.g * 255);
    const b = Math.round(color.b * 255);

    if (r === 255 && g === 255 && b === 255) {
        return page;
    }

    let id = pageIds.get(page);

    if (id === undefined) {
        id = nextPageId++;
        pageIds.set(page, id);
    }

    const key = `${id}|${r},${g},${b}`;
    const kept = tinted.get(key);

    if (kept) {
        tinted.delete(key);
        tinted.set(key, kept);
        return kept as CanvasImageSource;
    }

    const [width, height] = sourceSize(page);
    const canvas = createCanvas(Math.max(1, width), Math.max(1, height));
    const ctx = canvas.getContext("2d") as Context2D;
    ctx.drawImage(page, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = `rgb(${r} ${g} ${b})`;
    ctx.fillRect(0, 0, width, height);
    // multiply paints the transparent pixels too: only the ones of the page are kept
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(page, 0, 0);
    tinted.set(key, canvas);

    if (tinted.size > TINTED_PAGES) {
        tinted.delete(tinted.keys().next().value as string);
    }

    return canvas as CanvasImageSource;
}

/** The color a 2D context fills with, which colors the glyphs left to the fill: white for a gradient. */
function fillOf(renderer: Renderer): Color {
    const style = (renderer as { context?: { fillStyle?: unknown } }).context?.fillStyle;
    const color = typeof style === "string" ? Color.tryParse(style) : null;
    return color ?? WHITE;
}

/** Draws each glyph with `image()`, from its page tinted by the color of the run: for a renderer without `glyphs()`. */
function drawImages(renderer: Renderer, run: GlyphRun): void {
    const color = run.color ?? fillOf(renderer);
    const crop: { -readonly [K in keyof ImageCrop]: number } = { x: 0, y: 0, width: 0, height: 0 };
    const alpha = renderer.alpha;
    const pages = run.pages.map((page: CanvasImageSource): CanvasImageSource => tintedPage(page, color));

    if (color.a < 1) {
        renderer.setAlpha(alpha * color.a);
    }

    for (let i = 0; i < run.count; i++) {
        const o = i * 4;
        crop.x = run.crops[o] as number;
        crop.y = run.crops[o + 1] as number;
        crop.width = run.crops[o + 2] as number;
        crop.height = run.crops[o + 3] as number;
        const page = pages[run.pageOf[i] as number] as CanvasImageSource;
        const x = run.boxes[o] as number;
        const y = run.boxes[o + 1] as number;
        renderer.image(page, x, y, run.boxes[o + 2] as number, run.boxes[o + 3] as number, false, crop);
    }

    renderer.setAlpha(alpha);
}

/** The glyphs of the runs drawn, gathered: grown as needed, never shrunk. */
class GlyphBuffer implements GlyphRun, GlyphVisitor {
    public count = 0;
    public pages: readonly CanvasImageSource[] = [];
    public pageOf = new Uint8Array(64);
    public boxes = new Float64Array(256);
    public crops = new Float32Array(256);
    public color: Color | null = null;
    /** Where the glyphs go: pen origin, baseline, scale, offsets of the copies (bold, outline). */
    public originX = 0;
    public baseline = 0;
    public scale = 1;
    public base = 0;
    public copies: readonly number[] = [0, 0];
    public snap: Snap = NO_SNAP;
    /** The pieces without glyphs, with their pen x: drawn by the renderer's text. */
    public missingText: string[] = [];
    public missingX: number[] = [];

    public reset(look: BitmapLook, originX: number, baseline: number, copies: readonly number[], snap: Snap): void {
        this.count = 0;
        this.pages = look.font.pages;
        this.originX = originX;
        this.baseline = baseline;
        this.scale = look.size / look.font.size;
        this.base = look.font.base;
        this.copies = copies;
        this.snap = snap;
        this.missingText.length = 0;
        this.missingX.length = 0;
    }

    public glyph(glyph: BitmapGlyph, x: number): void {
        if (glyph.width <= 0 || glyph.height <= 0) {
            return;
        }

        const scale = this.scale;
        const snap = this.snap;
        const left = this.originX + x + glyph.xoffset * scale;
        const top = this.baseline + (glyph.yoffset - this.base) * scale;
        const right = left + glyph.width * scale;
        const bottom = top + glyph.height * scale;

        for (let k = 0; k < this.copies.length; k += 2) {
            const dx = this.copies[k] as number;
            const dy = this.copies[k + 1] as number;
            this.#reserve();
            const o = this.count * 4;
            const x0 = snap.x(left + dx);
            const y0 = snap.y(top + dy);
            this.pageOf[this.count] = glyph.page;
            this.boxes[o] = x0;
            this.boxes[o + 1] = y0;
            this.boxes[o + 2] = snap.x(right + dx) - x0;
            this.boxes[o + 3] = snap.y(bottom + dy) - y0;
            this.crops[o] = glyph.x;
            this.crops[o + 1] = glyph.y;
            this.crops[o + 2] = glyph.width;
            this.crops[o + 3] = glyph.height;
            this.count++;
        }
    }

    public missing(text: string, x: number): void {
        this.missingText.push(text);
        this.missingX.push(this.originX + x);
    }

    #reserve(): void {
        if (this.count < this.pageOf.length) {
            return;
        }

        const pageOf = new Uint8Array(this.pageOf.length * 2);
        const boxes = new Float64Array(this.boxes.length * 2);
        const crops = new Float32Array(this.crops.length * 2);
        pageOf.set(this.pageOf);
        boxes.set(this.boxes);
        crops.set(this.crops);
        this.pageOf = pageOf;
        this.boxes = boxes;
        this.crops = crops;
    }
}

const buffer = new GlyphBuffer();

/**
 * Draws `text` in a bitmap font from (x, baseline), in the fill of the renderer (or `color`), once for each offset
 * of `copies` (pairs of x, y: an outline is the glyphs drawn around in its color). The characters without glyphs
 * are drawn with the fallback font, by `text()` (or `strokeText()` for an `outline`). `spacing`: pixels after each
 * character.
 */
export function drawBitmapRun(
    renderer: Renderer,
    look: BitmapLook,
    text: string,
    x: number,
    baseline: number,
    spacing: number,
    copies: readonly number[],
    outline: boolean,
    snap: Snap,
): void {
    const font = look.font;
    const texel = look.size / font.size;
    const slanted = look.italic;
    let offsets = copies;

    if (look.bold) {
        const doubled: number[] = [];

        for (let k = 0; k < copies.length; k += 2) {
            const dx = copies[k] as number;
            const dy = copies[k + 1] as number;
            doubled.push(dx, dy, dx + texel, dy);
        }

        offsets = doubled;
    }

    buffer.reset(look, x, baseline, offsets, slanted ? NO_SNAP : snap);
    const extra = look.bold ? 1 : 0;
    font.walk(text, look.size, extra, spacing, look.fallback, buffer);
    buffer.color = null;
    renderer.save();
    renderer.setSmoothing(font.smoothing);

    if (slanted) {
        renderer.transform(1, 0, -SLANT, 1, SLANT * baseline, 0);
    }

    if (buffer.count > 0) {
        if (renderer.glyphs) {
            renderer.glyphs(buffer);
        } else {
            drawImages(renderer, buffer);
        }
    }

    renderer.restore();

    buffer.missingText.forEach((piece: string, index: number): void => {
        const at = buffer.missingX[index] as number;

        if (outline) {
            renderer.strokeText(piece, at, baseline, false);
        } else {
            renderer.text(piece, at, baseline, false);
        }
    });
}

/** Draws `count` icons from (x, baseline), `spacing` pixels apart. */
export function drawIcons(
    renderer: Renderer,
    icon: IconLook,
    count: number,
    x: number,
    baseline: number,
    spacing: number,
    snap: Snap,
): void {
    const frame = icon.frame;
    const sourceWidth = frame.sourceWidth ?? frame.width;
    const sourceHeight = frame.sourceHeight ?? frame.height;
    const stretchX = icon.width / sourceWidth;
    const stretchY = icon.height / sourceHeight;
    // a frame an atlas trimmed keeps its place in its whole picture
    const innerX = (frame.offsetX ?? 0) * stretchX;
    const innerY = (frame.offsetY ?? 0) * stretchY;
    const top = snap.y(baseline - icon.height + innerY);
    const bottom = snap.y(baseline - icon.height + innerY + frame.height * stretchY);
    renderer.save();

    if (icon.smoothing !== null) {
        renderer.setSmoothing(icon.smoothing);
    }

    for (let i = 0; i < count; i++) {
        const left = snap.x(x + i * (icon.width + spacing) + innerX);
        const right = snap.x(x + i * (icon.width + spacing) + innerX + frame.width * stretchX);
        renderer.image(icon.image, left, top, right - left, bottom - top, false, frame);
    }

    renderer.restore();
}
