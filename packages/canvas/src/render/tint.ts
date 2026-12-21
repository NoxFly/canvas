/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import { type AnyCanvas, type Context2D, createCanvas } from "./canvas-factory";
import { type FilterChain, transformColor } from "./filter";
import { versionOf } from "./image-source";
import { warnOnce } from "./paint";
import type { ImageCrop } from "./renderer";
import { sourceSize } from "./source-size";

/** The colors of the pixels through the matrix of `chain`, in place. */
function applyMatrix(ctx: Context2D, width: number, height: number, chain: FilterChain): void {
    let pixels: ImageData;

    try {
        pixels = ctx.getImageData(0, 0, width, height);
    } catch {
        warnOnce(
            "filter-copy",
            "filters: a picture of another origin cannot be read, so Canvas2D without ctx.filter draws it unfiltered.",
        );
        return;
    }

    const data = pixels.data;
    const unit = [0, 0, 0, 0];

    for (let i = 0; i < data.length; i += 4) {
        const r = (data[i] as number) / 255;
        const g = (data[i + 1] as number) / 255;
        const b = (data[i + 2] as number) / 255;
        const a = (data[i + 3] as number) / 255;
        transformColor(chain.matrix, r, g, b, a, unit);

        // the bytes clamp what goes past 0 or 255
        for (let channel = 0; channel < 4; channel++) {
            data[i + channel] = (unit[channel] as number) * 255;
        }
    }

    ctx.putImageData(pixels, 0, 0);
}

/** Tinted copies kept at most: the oldest one is let go beyond it. */
export const TINT_CACHE_SIZE = 64;

/** A picture that does not change under us, or whose changes are counted: a tinted copy of it can be kept. */
function isStill(source: CanvasImageSource): boolean {
    return (
        (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement)
        || (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap)
        || versionOf(source) !== undefined
    );
}

/**
 * The 2D renderer cannot multiply an image by a color as it draws it: it draws a tinted copy (the picture
 * multiplied by the color, with its own transparency kept), made once and remembered by picture, part and color.
 * Without `ctx.filter`, it filters the colors of an image the same way: a copy through the color matrix.
 * A tint that changes at each frame makes a copy at each frame. Only pictures that cannot change (an `<img>`,
 * an `ImageBitmap`) or whose changes are counted (a `RenderTexture`: its version is part of the key) are
 * remembered: any other canvas could be drawn on again, its copy is made again every time.
 */
export class TintCache {
    readonly #entries = new Map<string, AnyCanvas>();
    readonly #ids = new WeakMap<object, number>();
    #nextId = 1;
    #scratch: AnyCanvas | null = null;

    /** How many copies are kept. */
    public get size(): number {
        return this.#entries.size;
    }

    public clear(): void {
        this.#entries.clear();
        this.#scratch = null;
    }

    /** The picture (or its `crop`) multiplied by the red, green and blue of `tint`: draw it whole. */
    public tinted(source: CanvasImageSource, crop: ImageCrop | undefined, tint: Color): AnyCanvas {
        return this.colored(source, crop, tint, null);
    }

    /** The picture (or its `crop`) multiplied by `tint`, then through the color matrix of `chain`: draw it whole. */
    public colored(
        source: CanvasImageSource,
        crop: ImageCrop | undefined,
        tint: Color | undefined,
        chain: FilterChain | null,
    ): AnyCanvas {
        const [sourceWidth, sourceHeight] = sourceSize(source);
        const part = crop ?? { x: 0, y: 0, width: sourceWidth, height: sourceHeight };
        const still = isStill(source);
        const key = still ? this.#keyOf(source, part, tint, chain) : "";
        const kept = key ? this.#entries.get(key) : undefined;

        if (kept) {
            // most recently used goes last
            this.#entries.delete(key);
            this.#entries.set(key, kept);
            return kept;
        }

        const made = this.#make(source, part, tint, chain, still);

        if (still) {
            this.#entries.set(key, made);

            if (this.#entries.size > TINT_CACHE_SIZE) {
                this.#entries.delete(this.#entries.keys().next().value as string);
            }
        }

        return made;
    }

    #idOf(thing: object): number {
        let id = this.#ids.get(thing);

        if (id === undefined) {
            id = this.#nextId++;
            this.#ids.set(thing, id);
        }

        return id;
    }

    #keyOf(source: CanvasImageSource, part: ImageCrop, tint: Color | undefined, chain: FilterChain | null): string {
        const id = this.#idOf(source);
        const rgb = tint ? [tint.r, tint.g, tint.b].map(channel => Math.round(channel * 255)).join(",") : "";
        const filter = chain ? `|${this.#idOf(chain)}:${chain.version}` : "";
        return `${id}@${versionOf(source) ?? 0}|${part.x},${part.y},${part.width},${part.height}|${rgb}${filter}`;
    }

    #make(
        source: CanvasImageSource,
        part: ImageCrop,
        tint: Color | undefined,
        chain: FilterChain | null,
        still: boolean,
    ): AnyCanvas {
        const width = Math.max(1, Math.round(part.width));
        const height = Math.max(1, Math.round(part.height));
        let canvas = still ? createCanvas(width, height) : this.#scratch;

        if (!canvas || canvas.width !== width || canvas.height !== height) {
            canvas = createCanvas(width, height);
        }

        if (!still) {
            this.#scratch = canvas;
        }

        // the copy of a picture that can change is made again at each frame: read back each time when filtered
        const ctx = canvas.getContext("2d", { willReadFrequently: !still }) as Context2D;
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(source, part.x, part.y, part.width, part.height, 0, 0, width, height);

        if (tint) {
            ctx.globalCompositeOperation = "multiply";
            ctx.fillStyle = `rgb(${Math.round(tint.r * 255)} ${Math.round(tint.g * 255)} ${Math.round(tint.b * 255)})`;
            ctx.fillRect(0, 0, width, height);
            // multiply paints the transparent pixels too: only the ones the picture had are kept
            ctx.globalCompositeOperation = "destination-in";
            ctx.drawImage(source, part.x, part.y, part.width, part.height, 0, 0, width, height);
            ctx.globalCompositeOperation = "source-over";
        }

        if (chain) {
            applyMatrix(ctx, width, height, chain);
        }

        return canvas;
    }
}
