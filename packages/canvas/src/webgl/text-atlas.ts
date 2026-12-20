/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type AnyCanvas, type Context2D, create2d } from "../render/canvas-factory";
import { warnOnce } from "../render/paint";
import type { TextureEntry } from "./textures";

/** Side of the atlas, in texels. */
export const ATLAS_SIZE = 2048;
/** Blank texels kept around each text, so that a linear filter does not read the neighbour. */
const PADDING = 2;

/** What makes a text look like what it is: the font, and where the point it is drawn at sits in it. */
export interface TextStyle {
    fontStyle: string;
    fontSize: number;
    fontFamily: string;
    align: CanvasTextAlign;
    baseline: CanvasTextBaseline;
    /** Distance between two lines; `null`: 1.2 × the font size. */
    leading: number | null;
}

/** Where a text is in the atlas, and where its bitmap sits compared to the point it is drawn at. */
export interface TextEntry {
    /** The texture rectangle, in [0, 1]. */
    u0: number;
    v0: number;
    u1: number;
    v1: number;
    /** Size of the bitmap, in texels. */
    width: number;
    height: number;
    /** Where the top-left corner of the bitmap is, from the point the text is drawn at, in texels. */
    offsetX: number;
    offsetY: number;
}

interface Shelf {
    y: number;
    height: number;
    x: number;
}

/**
 * The texts the sketch draws, drawn once each by Canvas2D (with the font, the antialiasing and the
 * shadows of the browser) into one texture. A text is cut out of it by an instance. When the atlas
 * is full it is emptied, once the batch that reads it has been sent. @internal
 */
export class TextAtlas {
    readonly #gl: WebGL2RenderingContext;
    readonly #scratchUnit: number;
    readonly #entries = new Map<string, TextEntry>();
    #shelves: Shelf[] = [];
    #nextY = 0;
    #generation = 0;
    #canvas: AnyCanvas | null = null;
    #context: Context2D | null = null;
    #texture: TextureEntry | null = null;

    public constructor(gl: WebGL2RenderingContext, scratchUnit: number) {
        this.#gl = gl;
        this.#scratchUnit = scratchUnit;
    }

    /** Counts the times the atlas was emptied: an entry from before is not valid any more. */
    public get generation(): number {
        return this.#generation;
    }

    /** The texture, made on the first text. */
    public get texture(): TextureEntry {
        this.#texture ??= this.#create();
        return this.#texture;
    }

    /**
     * The bitmap of `value` in this style, drawn at `scale` times its size, with the shadow only (blurred by
     * `blur` texels) when `blur` is positive. `null` when there is nothing to draw. `beforeReset` sends what was
     * drawn from the atlas, which is about to be emptied. `stroke`: the outline of the glyphs, that wide (in units of
     * the text), instead of their inside. `color`: drawn in that CSS color (emoji keep their own colors), instead of
     * white for a mask.
     */
    public get(
        value: string,
        style: TextStyle,
        scale: number,
        blur: number,
        beforeReset: () => void,
        stroke = 0,
        color = "",
    ): TextEntry | null {
        const key = `${value}\u0000${style.fontStyle}|${style.fontSize}|${style.fontFamily}|${style.align}|${style.baseline}|${style.leading}|${scale}|${blur}|${stroke}|${color}`;
        const known = this.#entries.get(key);

        if (known) {
            return known;
        }

        const context = this.#scratch();
        const lines = value.split("\n");
        const leading = (style.leading ?? style.fontSize * 1.2) * scale;
        this.#configure(context, style, scale);
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i] as string;

            if (line === "") {
                continue;
            }

            const metrics = context.measureText(line);
            const size = style.fontSize * scale;
            left = Math.min(left, -(metrics.actualBoundingBoxLeft ?? 0));
            right = Math.max(right, metrics.actualBoundingBoxRight ?? metrics.width);
            top = Math.min(top, -(metrics.actualBoundingBoxAscent ?? size * 0.8) + i * leading);
            bottom = Math.max(bottom, (metrics.actualBoundingBoxDescent ?? size * 0.2) + i * leading);
        }

        if (!(right > left) || !(bottom > top)) {
            return null;
        }

        // the outline goes half its width out of the glyphs
        const grow = (stroke * scale) / 2;
        left -= grow;
        right += grow;
        top -= grow;
        bottom += grow;

        // the bitmap starts on a whole texel from the anchor, so that the text can be put on whole pixels
        left = Math.floor(left);
        top = Math.floor(top);

        const padding = PADDING + (blur > 0 ? Math.ceil(blur * 2) : 0);
        const width = Math.ceil(right - left) + padding * 2;
        const height = Math.ceil(bottom - top) + padding * 2;

        if (width > ATLAS_SIZE || height > ATLAS_SIZE) {
            warnOnce("webgl-text-size", "WebGL: a text is too large for the atlas (2048 texels): it is skipped.");
            return null;
        }

        const canvas = this.#canvas as AnyCanvas;

        if (canvas.width < width || canvas.height < height) {
            canvas.width = Math.max(canvas.width, width);
            canvas.height = Math.max(canvas.height, height);
            // resizing the canvas resets the context
            this.#configure(context, style, scale);
        }

        context.clearRect(0, 0, width, height);
        context.fillStyle = color || "#fff";
        context.strokeStyle = "#fff";
        context.lineWidth = stroke * scale;
        context.lineJoin = "round";
        // only the shadow is wanted: the text is drawn far outside, and its shadow is moved back
        const away = ATLAS_SIZE * 4;

        if (blur > 0) {
            context.shadowColor = "#fff";
            context.shadowBlur = blur;
            context.shadowOffsetX = away;
        }

        const x = padding - left - (blur > 0 ? away : 0);

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i] as string;
            const lineY = padding - top + i * leading;

            if (stroke > 0) {
                context.strokeText(line, x, lineY);
            } else {
                context.fillText(line, x, lineY);
            }
        }

        context.shadowColor = "rgba(0, 0, 0, 0)";
        context.shadowBlur = 0;
        context.shadowOffsetX = 0;
        const spot = this.#allocate(width, height, beforeReset);
        this.#upload(spot.x, spot.y, width, height);
        const entry: TextEntry = {
            u0: spot.x / ATLAS_SIZE,
            v0: spot.y / ATLAS_SIZE,
            u1: (spot.x + width) / ATLAS_SIZE,
            v1: (spot.y + height) / ATLAS_SIZE,
            width,
            height,
            offsetX: left - padding,
            offsetY: top - padding,
        };
        this.#entries.set(key, entry);
        return entry;
    }

    /** Forgets everything and makes the texture again: after a lost context. */
    public reset(): void {
        this.#entries.clear();
        this.#shelves = [];
        this.#nextY = 0;
        this.#generation++;
        this.#texture = null;
    }

    #create(): TextureEntry {
        const gl = this.#gl;
        const texture = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + this.#scratchUnit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS_SIZE, ATLAS_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return {
            texture: texture as WebGLTexture,
            linear: true,
            frame: 0,
            dynamic: false,
            version: undefined,
            width: ATLAS_SIZE,
            height: ATLAS_SIZE,
        };
    }

    #scratch(): Context2D {
        if (!this.#context) {
            const { canvas, context } = create2d(256, 64, { willReadFrequently: false });
            this.#canvas = canvas;
            this.#context = context;
        }

        return this.#context;
    }

    #configure(context: Context2D, style: TextStyle, scale: number): void {
        context.font = `${style.fontStyle} ${style.fontSize * scale}px ${style.fontFamily}`;
        context.textAlign = style.align;
        context.textBaseline = style.baseline;
    }

    /** A place for a bitmap, on a shelf of its height; empties the atlas when there is none. */
    #allocate(width: number, height: number, beforeReset: () => void): { x: number; y: number } {
        const place = this.#place(width, height);

        if (place) {
            return place;
        }

        // what is drawn from the atlas must be sent before its content is replaced
        beforeReset();
        this.#entries.clear();
        this.#shelves = [];
        this.#nextY = 0;
        this.#generation++;
        return this.#place(width, height) as { x: number; y: number };
    }

    #place(width: number, height: number): { x: number; y: number } | null {
        for (const shelf of this.#shelves) {
            if (shelf.height >= height && shelf.height <= height * 1.5 + 2 && shelf.x + width <= ATLAS_SIZE) {
                const x = shelf.x;
                shelf.x += width;
                return { x, y: shelf.y };
            }
        }

        if (this.#nextY + height > ATLAS_SIZE) {
            return null;
        }

        this.#shelves.push({ y: this.#nextY, height, x: width });
        const y = this.#nextY;
        this.#nextY += height;
        return { x: 0, y };
    }

    #upload(x: number, y: number, width: number, height: number): void {
        const gl = this.#gl;
        const texture = this.texture.texture;
        gl.activeTexture(gl.TEXTURE0 + this.#scratchUnit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, this.#canvas as AnyCanvas);
    }
}
