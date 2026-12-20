/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Mat3 } from "../core/geometry/mat3";
import { type AnyCanvas, createCanvas } from "./canvas-factory";
import { Canvas2dRenderer } from "./canvas2d-renderer";
import { Graphics } from "./graphics";
import { VERSION } from "./image-source";

export interface RenderTextureOptions {
    /** Device pixels per CSS pixel: the canvas is `width × pixelRatio` wide. Default 1. */
    pixelRatio?: number;
    /** Where (0, 0) is: the top-left corner (default) or the middle. */
    origin?: "top-left" | "center";
    /** The Y axis points up. Default `false`. */
    yUp?: boolean;
}

/**
 * An image you draw with {@link Graphics}, then use like any other: `g.image()`, `g.sprite()` through a
 * `SpriteSheet`, `g.pattern()`, a 9-slice. A background drawn once, a minimap, pictures made by code.
 * ```
 * const minimap = createRenderTexture(256, 256);
 * minimap.draw(g => g.background("#123").fill("white").circle(128, 128, 4));
 * g.image(minimap, 20, 20);
 * ```
 * It is a 2D canvas, so it works with both renderers. The WebGL renderer sends it to the GPU again only when it
 * is `invalidate()`d: `draw()` does it. Draw on `canvas` by hand, and call `invalidate()` after.
 */
export class RenderTexture {
    /** The pixels. */
    public readonly canvas: AnyCanvas;
    /** Size in CSS pixels. */
    public readonly width: number;
    public readonly height: number;
    public readonly pixelRatio: number;
    readonly #graphics: Graphics;
    readonly #base: Mat3;
    readonly #yUp: boolean;

    public constructor(width: number, height: number, options: RenderTextureOptions = {}) {
        if (!(width > 0) || !(height > 0)) {
            throw new RangeError("RenderTexture: the size must be positive");
        }

        const ratio = options.pixelRatio ?? 1;
        const pixelWidth = Math.max(1, Math.round(width * ratio));
        const pixelHeight = Math.max(1, Math.round(height * ratio));
        const canvas = createCanvas(pixelWidth, pixelHeight);
        this.canvas = canvas;
        this.width = width;
        this.height = height;
        this.pixelRatio = ratio;
        this.#yUp = options.yUp ?? false;
        this.#base = new Mat3().scale(ratio);

        if (options.origin === "center") {
            this.#base.translate(width / 2, height / 2);
        }

        if (this.#yUp) {
            this.#base.scale(1, -1);
        }

        this.#graphics = new Graphics(new Canvas2dRenderer(canvas), width, height).setViewport(width, height, ratio);
        (canvas as unknown as Record<symbol, number>)[VERSION] = 1;
    }

    /** How many times the content changed: the WebGL renderer compares it to what it sent. */
    public get version(): number {
        return (this.canvas as unknown as Record<symbol, number>)[VERSION] as number;
    }

    /**
     * Draws on the texture with the usual `Graphics` API, in its own space (see the `origin` and `yUp` options).
     * What is already there stays: `g.clear()` erases it, `g.background()` paints over it.
     */
    public draw(draw: (g: Graphics) => void): this {
        const g = this.#graphics;
        g.push().setBaseTransform(this.#base, this.#yUp);

        try {
            draw(g);
        } finally {
            g.popTo(0);
            this.invalidate();
        }

        return this;
    }

    /** Erases the texture. */
    public clear(): this {
        return this.draw(g => {
            g.clear();
        });
    }

    /** Tells the renderers the pixels changed, when they were drawn on without `draw()`. */
    public invalidate(): this {
        const canvas = this.canvas as unknown as Record<symbol, number>;
        canvas[VERSION] = (canvas[VERSION] as number) + 1;
        return this;
    }
}

/** A {@link RenderTexture} of `width` × `height` CSS pixels. */
export function createRenderTexture(width: number, height: number, options?: RenderTextureOptions): RenderTexture {
    return new RenderTexture(width, height, options);
}
