/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defaultRenderer } from "../render/default-renderer";
import type { Renderer, RendererFactory } from "../render/renderer";
import { domPlatform, type Platform } from "./platform";

/** `'fill'`: the canvas follows its container (the window for `document.body`); or a fixed size in CSS pixels. */
export type SurfaceSize = "fill" | { width: number; height: number };

/** Settings of a {@link Surface}. */
export interface SurfaceOptions {
    /** Element the canvas is appended to. Default `document.body`. */
    container?: HTMLElement;
    /** Existing canvas to draw on, instead of creating one. */
    canvas?: HTMLCanvasElement;
    /** Where the canvas lives. Default `domPlatform({ container, canvas })`; `container` and `canvas` are then unused. */
    platform?: Platform;
    /** Default `'fill'`. */
    size?: SurfaceSize;
    /** Device pixels per CSS pixel: `'auto'` follows `devicePixelRatio`, 1 is cheaper on mobile. Default `'auto'`. */
    pixelRatio?: number | "auto";
    /** What draws on the canvas. Default: the one of `setDefaultRenderer()`, else `canvas2d()`. */
    renderer?: RendererFactory;
}

/** Called after the size or the pixel ratio changed (CSS pixels). */
export type SurfaceResizeListener = (width: number, height: number, pixelRatio: number) => void;

/**
 * A canvas, its renderer and its size: CSS size, device pixel ratio, backing store.
 * - `'fill'` follows the canvas (or the window for `document.body`) and resizes the backing store;
 * - `pixelRatio: 'auto'` also follows DPR changes (zoom, window moved to another screen);
 * - the renderer keeps its state (styles, font…) through a resize.
 *
 * The page is reached through its {@link Platform} only.
 */
export class Surface {
    public readonly canvas: HTMLCanvasElement;
    public readonly renderer: Renderer;
    /** Where the canvas lives: it gives the sizes, the events and the cursor. */
    public readonly platform: Platform;
    #size: SurfaceSize = "fill";
    #pixelRatioOption: number | "auto" = "auto";
    #width = 0;
    #height = 0;
    #pixelRatio = 1;
    #listeners = new Set<SurfaceResizeListener>();
    /** Undoes the size tracking of the current `size` mode. */
    #untrackSize: (() => void) | null = null;
    /** Undoes the DPR tracking. */
    #untrackRatio: (() => void) | null = null;
    #destroyed = false;
    /** The renderer is made: until then a size goes to the canvas itself. */
    #rendering = false;

    public constructor({
        container,
        canvas,
        platform,
        size = "fill",
        pixelRatio = "auto",
        renderer,
    }: SurfaceOptions = {}) {
        this.platform = platform ?? domPlatform({ ...(container ? { container } : {}), ...(canvas ? { canvas } : {}) });
        this.canvas = this.platform.canvas;
        this.#pixelRatioOption = pixelRatio;
        this.#pixelRatio = pixelRatio === "auto" ? this.platform.pixelRatio() : pixelRatio;
        // sized before its context: a WebGL2 drawing buffer is made once, at its size, not made then made again
        this.setSize(size);

        try {
            this.renderer = (renderer ?? defaultRenderer())(this.canvas);
        } catch (error) {
            // no renderer, no surface: the canvas created for it does not stay in the page
            this.#untrackSize?.();
            this.platform.destroy();
            throw error;
        }

        this.#rendering = true;
        this.renderer.resize(this.canvas.width, this.canvas.height);
        this.#trackRatio();
    }

    /** Width in CSS pixels. */
    public get width(): number {
        return this.#width;
    }

    /** Height in CSS pixels. */
    public get height(): number {
        return this.#height;
    }

    /** Device pixels per CSS pixel currently applied. */
    public get pixelRatio(): number {
        return this.#pixelRatio;
    }

    /** What the pixel ratio was set to: a number, or `'auto'` (follows `devicePixelRatio`). */
    public get pixelRatioSetting(): number | "auto" {
        return this.#pixelRatioOption;
    }

    public get size(): SurfaceSize {
        return this.#size;
    }

    /** Element the canvas is in. */
    public get container(): HTMLElement {
        return this.platform.container;
    }

    /**
     * Moves the canvas into `container` (or the element a CSS selector matches); with the `'fill'` size, it then
     * follows the size of its new container (the window for `document.body`).
     */
    public setContainer(container: HTMLElement | string): this {
        // the way 'fill' is tracked depends on the container
        if (!this.#destroyed && this.platform.setContainer(container)) {
            this.setSize(this.#size);
        }

        return this;
    }

    /** Switches between `'fill'` and a fixed size. */
    public setSize(size: SurfaceSize): this {
        if (this.#destroyed) {
            return this;
        }

        if (size !== "fill" && !(size.width > 0 && size.height > 0)) {
            throw new RangeError(`Surface: the size must be positive, got ${size.width}×${size.height}`);
        }

        this.#untrackSize?.();
        this.#untrackSize = null;
        this.#size = size;

        const stop = this.platform.trackSize(size, (width: number, height: number): void => {
            this.#apply(width, height, this.#pixelRatio);
        });

        // a resize listener may have changed the size again (or destroyed the surface) meanwhile: its tracking wins
        if (this.#untrackSize === null && !this.#destroyed) {
            this.#untrackSize = stop;
        } else {
            stop();
        }

        return this;
    }

    /** Fixes the pixel ratio, or follows the device with `'auto'`. */
    public setPixelRatio(pixelRatio: number | "auto"): this {
        if (this.#destroyed) {
            return this;
        }

        if (pixelRatio !== "auto" && !(pixelRatio > 0)) {
            throw new RangeError(`Surface: the pixel ratio must be positive or 'auto', got ${pixelRatio}`);
        }

        this.#pixelRatioOption = pixelRatio;
        this.#trackRatio();
        const ratio = pixelRatio === "auto" ? this.platform.pixelRatio() : pixelRatio;
        this.#apply(this.#width, this.#height, ratio);
        return this;
    }

    /** Calls `listener` after each resize; returns the function that unsubscribes it. */
    public onResize(listener: SurfaceResizeListener): () => void {
        this.#listeners.add(listener);
        return (): boolean => this.#listeners.delete(listener);
    }

    /** Stops tracking sizes and removes the canvas if the surface created it. */
    public destroy(): void {
        if (this.#destroyed) {
            return;
        }

        this.#destroyed = true;
        this.#untrackSize?.();
        this.#untrackRatio?.();
        this.#listeners.clear();
        this.renderer.destroy();
        this.platform.destroy();
    }

    /** Follows the device pixel ratio while the setting is `'auto'`. */
    #trackRatio(): void {
        this.#untrackRatio?.();
        this.#untrackRatio = null;

        if (this.#pixelRatioOption === "auto") {
            this.#untrackRatio = this.platform.trackPixelRatio((ratio: number): void => {
                this.#apply(this.#width, this.#height, ratio);
            });
        }
    }

    #apply(width: number, height: number, pixelRatio: number): void {
        if (width === this.#width && height === this.#height && pixelRatio === this.#pixelRatio) {
            return;
        }

        this.#width = width;
        this.#height = height;
        this.#pixelRatio = pixelRatio;

        const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
        const pixelHeight = Math.max(1, Math.round(height * pixelRatio));

        if (!this.#rendering) {
            this.canvas.width = pixelWidth;
            this.canvas.height = pixelHeight;
            return;
        }

        this.renderer.resize(pixelWidth, pixelHeight);

        for (const listener of this.#listeners) {
            listener(width, height, pixelRatio);
        }
    }
}
