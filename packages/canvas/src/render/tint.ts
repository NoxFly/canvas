/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Color } from "../core/color/color";
import { versionOf } from "./image-source";
import type { ImageCrop } from "./renderer";
import { sourceSize } from "./source-size";

/** Tinted copies kept at most: the oldest one is let go beyond it. */
export const TINT_CACHE_SIZE = 64;

type Surface = HTMLCanvasElement | OffscreenCanvas;

function surface(width: number, height: number): Surface {
    if (typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }

    return new OffscreenCanvas(width, height);
}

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
 * A tint that changes at each frame makes a copy at each frame. Only pictures that cannot change (an `<img>`,
 * an `ImageBitmap`) or whose changes are counted (a `RenderTexture`: its version is part of the key) are
 * remembered: any other canvas could be drawn on again, its copy is made again every time.
 */
export class TintCache {
    readonly #entries = new Map<string, Surface>();
    readonly #ids = new WeakMap<object, number>();
    #nextId = 1;
    #scratch: Surface | null = null;

    /** How many copies are kept. */
    public get size(): number {
        return this.#entries.size;
    }

    public clear(): void {
        this.#entries.clear();
        this.#scratch = null;
    }

    /** The picture (or its `crop`) multiplied by the red, green and blue of `tint`: draw it whole. */
    public tinted(source: CanvasImageSource, crop: ImageCrop | undefined, tint: Color): Surface {
        const [sourceWidth, sourceHeight] = sourceSize(source);
        const part = crop ?? { x: 0, y: 0, width: sourceWidth, height: sourceHeight };
        const still = isStill(source);
        const key = still ? this.#keyOf(source, part, tint) : "";
        const kept = key ? this.#entries.get(key) : undefined;

        if (kept) {
            // most recently used goes last
            this.#entries.delete(key);
            this.#entries.set(key, kept);
            return kept;
        }

        const made = this.#make(source, part, tint, still);

        if (still) {
            this.#entries.set(key, made);

            if (this.#entries.size > TINT_CACHE_SIZE) {
                this.#entries.delete(this.#entries.keys().next().value as string);
            }
        }

        return made;
    }

    #keyOf(source: CanvasImageSource, part: ImageCrop, tint: Color): string {
        let id = this.#ids.get(source);

        if (id === undefined) {
            id = this.#nextId++;
            this.#ids.set(source, id);
        }

        const rgb = [tint.r, tint.g, tint.b].map(channel => Math.round(channel * 255));
        return `${id}@${versionOf(source) ?? 0}|${part.x},${part.y},${part.width},${part.height}|${rgb.join(",")}`;
    }

    #make(source: CanvasImageSource, part: ImageCrop, tint: Color, still: boolean): Surface {
        const width = Math.max(1, Math.round(part.width));
        const height = Math.max(1, Math.round(part.height));
        let canvas = still ? surface(width, height) : this.#scratch;

        if (!canvas || canvas.width !== width || canvas.height !== height) {
            canvas = surface(width, height);
        }

        if (!still) {
            this.#scratch = canvas;
        }

        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(source, part.x, part.y, part.width, part.height, 0, 0, width, height);
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = `rgb(${Math.round(tint.r * 255)} ${Math.round(tint.g * 255)} ${Math.round(tint.b * 255)})`;
        ctx.fillRect(0, 0, width, height);
        // multiply paints the transparent pixels too: only the ones the picture had are kept
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(source, part.x, part.y, part.width, part.height, 0, 0, width, height);
        ctx.globalCompositeOperation = "source-over";
        return canvas;
    }
}
