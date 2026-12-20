/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The glyphs of a distance field drawn by a renderer without `glyphs()` (Canvas2D): each one decoded on the CPU, in
 * its color, at the scale of the screen rounded to a quarter of an octave, and kept. @internal
 */

import type { Color } from "../core/color/color";
import { type AnyCanvas, create2d } from "../render/canvas-factory";
import { versionOf } from "../render/image-source";
import type { GlyphField, GlyphRun, Renderer } from "../render/renderer";
import { sourceSize } from "../render/source-size";

/** Pixels as an `ImageData` holds them: red, green, blue, alpha, a row after the other. */
export interface PixelGrid {
    readonly data: ArrayLike<number>;
    readonly width: number;
    readonly height: number;
}

/** Pixels of decoded glyphs kept at most, all fonts together (16 MB): the oldest ones are let go beyond. */
const DECODED_PIXELS = 1 << 22;
/** Largest side of a decoded glyph: past it, the decoding is scaled up by the renderer (a big zoom in 2D). */
const LARGEST = 512;

const kept = new WeakMap<object, PixelGrid>();
const read = new WeakMap<object, { version: number | undefined; grid: PixelGrid }>();
const ids = new WeakMap<object, number>();
const decoded = new Map<string, AnyCanvas>();
let nextId = 1;
let decodedPixels = 0;

/** A number for `page` (an image, a canvas), the same each time it is asked for: a part of the keys of the caches. */
export function pageId(page: object): number {
    let id = ids.get(page);

    if (id === undefined) {
        id = nextId++;
        ids.set(page, id);
    }

    return id;
}

/** The pixels of a page made at run time, which it keeps: they are not read back from its canvas. */
export function keepPagePixels(page: object, grid: PixelGrid): void {
    kept.set(page, grid);
}

/** The pixels of a page: kept by its maker, or read once (again when a render texture changes). */
function pixelsOf(page: CanvasImageSource): PixelGrid | null {
    const own = kept.get(page);

    if (own) {
        return own;
    }

    const version = versionOf(page);
    const known = read.get(page);

    if (known && known.version === version) {
        return known.grid;
    }

    const [width, height] = sourceSize(page);

    if (width <= 0 || height <= 0) {
        return null;
    }

    const { context } = create2d(width, height, { willReadFrequently: true });
    context.drawImage(page, 0, 0);
    const grid = context.getImageData(0, 0, width, height);
    read.set(page, { version, grid });
    return grid;
}

/**
 * The coverage (0 to 255) of a glyph cut out of the field of `grid`: the part `crop` (x, y, width, height, in texels
 * from the top-left) decoded over `width × height` pixels, read smoothly between the texels and held inside the
 * part, as the WebGL renderer does. One channel (red) or the median of three; the edge moved out by `dilate`
 * texels, smooth over one pixel (the range at least one pixel wide). @internal
 */
export function decodeField(
    grid: PixelGrid,
    crop: readonly [number, number, number, number],
    width: number,
    height: number,
    field: GlyphField,
): Uint8ClampedArray {
    const [cropX, cropY, cropWidth, cropHeight] = crop;
    const { data, width: stride, height: rows } = grid;
    const out = new Uint8ClampedArray(width * height);
    const scale = width / cropWidth;
    const screenRange = Math.max(field.range * scale, 1);
    const shift = field.dilate / field.range - 0.5;
    const sx = cropWidth / width;
    const sy = cropHeight / height;
    // texel centers are at half texels: the part is held between its first and its last centers
    const minX = cropX;
    const maxX = Math.max(cropX, cropX + cropWidth - 1);
    const minY = cropY;
    const maxY = Math.max(cropY, cropY + cropHeight - 1);
    const channels = field.channels;

    const texel = (x: number, y: number, channel: number): number => {
        const cx = Math.min(Math.max(x, 0), stride - 1);
        const cy = Math.min(Math.max(y, 0), rows - 1);
        return data[(cy * stride + cx) * 4 + channel] as number;
    };

    const sample = (x0: number, y0: number, fx: number, fy: number, channel: number): number => {
        const top = texel(x0, y0, channel) * (1 - fx) + texel(x0 + 1, y0, channel) * fx;
        const bottom = texel(x0, y0 + 1, channel) * (1 - fx) + texel(x0 + 1, y0 + 1, channel) * fx;
        return (top * (1 - fy) + bottom * fy) / 255;
    };

    for (let j = 0; j < height; j++) {
        const ty = Math.min(Math.max(cropY + (j + 0.5) * sy - 0.5, minY), maxY);
        const y0 = Math.floor(ty);
        const fy = ty - y0;

        for (let i = 0; i < width; i++) {
            const tx = Math.min(Math.max(cropX + (i + 0.5) * sx - 0.5, minX), maxX);
            const x0 = Math.floor(tx);
            const fx = tx - x0;
            let value = sample(x0, y0, fx, fy, 0);

            if (channels === 3) {
                const g = sample(x0, y0, fx, fy, 1);
                const b = sample(x0, y0, fx, fy, 2);
                value = Math.max(Math.min(value, g), Math.min(Math.max(value, g), b));
            }

            const d = (value + shift) * screenRange;
            out[j * width + i] = Math.round(Math.min(Math.max(d + 0.5, 0), 1) * 255);
        }
    }

    return out;
}

/** A glyph decoded in a color, kept: the most recently used ones within {@link DECODED_PIXELS}. */
function decodedGlyph(
    page: CanvasImageSource,
    crop: readonly [number, number, number, number],
    step: number,
    field: GlyphField,
    color: Color,
): AnyCanvas | null {
    const r = Math.round(color.r * 255);
    const g = Math.round(color.g * 255);
    const b = Math.round(color.b * 255);
    const largest = Math.max(crop[2], crop[3]) * step;
    const scale = largest > LARGEST ? (step * LARGEST) / largest : step;
    const width = Math.max(1, Math.ceil(crop[2] * scale));
    const height = Math.max(1, Math.ceil(crop[3] * scale));
    const version = versionOf(page) ?? 0;
    const key = `${pageId(page)}.${version}|${crop.join(",")}|${scale}|${field.channels},${field.range},${field.dilate}|${r},${g},${b}`;
    const known = decoded.get(key);

    if (known) {
        decoded.delete(key);
        decoded.set(key, known);
        return known;
    }

    const grid = pixelsOf(page);

    if (!grid) {
        return null;
    }

    const coverage = decodeField(grid, crop, width, height, field);
    const { canvas, context } = create2d(width, height);
    const image = context.createImageData(width, height);

    for (let i = 0; i < coverage.length; i++) {
        image.data[i * 4] = r;
        image.data[i * 4 + 1] = g;
        image.data[i * 4 + 2] = b;
        image.data[i * 4 + 3] = coverage[i] as number;
    }

    context.putImageData(image, 0, 0);
    decoded.set(key, canvas);
    decodedPixels += width * height;

    while (decodedPixels > DECODED_PIXELS && decoded.size > 1) {
        const oldest = decoded.keys().next().value as string;
        const dropped = decoded.get(oldest) as AnyCanvas;
        decodedPixels -= dropped.width * dropped.height;
        decoded.delete(oldest);
    }

    return canvas;
}

/**
 * Draws the glyphs of `run` with `image()`, each one decoded from its field in `color`, at the scale it has on the
 * screen rounded to a quarter of an octave (a zoom decodes again only when it crosses a step).
 */
export function drawFields(renderer: Renderer, run: GlyphRun, field: GlyphField, color: Color): void {
    const [a, b, c, d] = renderer.getTransform();
    const scale = Math.sqrt(Math.abs(a * d - b * c));
    const alpha = renderer.alpha;
    const crop: [number, number, number, number] = [0, 0, 0, 0];

    if (color.a < 1) {
        renderer.setAlpha(alpha * color.a);
    }

    for (let i = 0; i < run.count; i++) {
        const o = i * 4;
        const width = run.boxes[o + 2] as number;
        const height = run.boxes[o + 3] as number;
        crop[0] = run.crops[o] as number;
        crop[1] = run.crops[o + 1] as number;
        crop[2] = run.crops[o + 2] as number;
        crop[3] = run.crops[o + 3] as number;

        if (crop[2] <= 0 || crop[3] <= 0 || scale === 0) {
            continue;
        }

        // pixels of the screen per texel of the field, by quarters of an octave
        const texel = (scale * Math.abs(width)) / crop[2];
        const step = 2 ** (Math.round(Math.log2(texel) * 4) / 4);
        const page = run.pages[run.pageOf[i] as number] as CanvasImageSource;
        const glyph = decodedGlyph(page, crop, step, field, color);

        if (glyph) {
            const x = run.boxes[o] as number;
            const y = run.boxes[o + 1] as number;
            renderer.image(glyph as CanvasImageSource, x, y, width, height, false);
        }
    }

    renderer.setAlpha(alpha);
}
