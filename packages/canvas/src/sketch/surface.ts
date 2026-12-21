/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defaultRenderer } from "../render/default-renderer";
import type { Renderer, RendererFactory } from "../render/renderer";

/** `'fill'`: the canvas follows its container (the window for `document.body`); or a fixed size in CSS pixels. */
export type SurfaceSize = "fill" | { width: number; height: number };

/** Settings of a {@link Surface}. */
export interface SurfaceOptions {
    /** Element the canvas is appended to. Default `document.body`. */
    container?: HTMLElement;
    /** Existing canvas to draw on, instead of creating one. */
    canvas?: HTMLCanvasElement;
    /** Default `'fill'`. */
    size?: SurfaceSize;
    /** Device pixels per CSS pixel: `'auto'` follows `devicePixelRatio`, 1 is cheaper on mobile. Default `'auto'`. */
    pixelRatio?: number | "auto";
    /** What draws on the canvas. Default: the one of `setDefaultRenderer()`, else `canvas2d()`. */
    renderer?: RendererFactory;
}

/** Called after the size or the pixel ratio changed (CSS pixels). */
export type SurfaceResizeListener = (width: number, height: number, pixelRatio: number) => void;

function devicePixelRatio(): number {
    const ratio = typeof window !== "undefined" && window.devicePixelRatio;
    return ratio || 1;
}

/**
 * A canvas, its renderer and its size: CSS size, device pixel ratio, backing store.
 * - `'fill'` observes the canvas (or the window for `document.body`) and resizes the backing store;
 * - `pixelRatio: 'auto'` also follows DPR changes (zoom, window moved to another screen);
 * - the renderer keeps its state (styles, font…) through a resize.
 */
export class Surface {
    public readonly canvas: HTMLCanvasElement;
    public readonly renderer: Renderer;
    #container: HTMLElement;
    readonly #ownsCanvas: boolean;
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

    public constructor({ container, canvas, size = "fill", pixelRatio = "auto", renderer }: SurfaceOptions = {}) {
        this.#ownsCanvas = !canvas;
        this.canvas = canvas ?? document.createElement("canvas");
        this.#container = container ?? this.canvas.parentElement ?? document.body;

        this.renderer = (renderer ?? defaultRenderer())(this.canvas);

        this.canvas.style.display = "block";

        if (this.#ownsCanvas) {
            this.#container.append(this.canvas);
        }

        this.#pixelRatioOption = pixelRatio;
        this.#pixelRatio = pixelRatio === "auto" ? devicePixelRatio() : pixelRatio;
        this.#trackRatio();
        this.setSize(size);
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
        return this.#container;
    }

    /**
     * Moves the canvas into `container`; with the `'fill'` size, it then follows the size of its new
     * container (the window for `document.body`).
     */
    public setContainer(container: HTMLElement): this {
        if (this.#destroyed || container === this.#container) {
            return this;
        }

        this.#container = container;
        container.append(this.canvas);
        // the way 'fill' is tracked depends on the container
        this.setSize(this.#size);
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

        const style = this.canvas.style;

        if (size !== "fill") {
            style.width = `${size.width}px`;
            style.height = `${size.height}px`;
            this.#apply(size.width, size.height, this.#pixelRatio);
        } else if (this.#container === document.body && this.#ownsCanvas) {
            const onResize = (): void => {
                style.width = `${window.innerWidth}px`;
                style.height = `${window.innerHeight}px`;
                this.#apply(window.innerWidth, window.innerHeight, this.#pixelRatio);
            };

            window.addEventListener("resize", onResize);
            this.#untrackSize = (): void => window.removeEventListener("resize", onResize);
            onResize();
        } else {
            if (this.#ownsCanvas) {
                style.width = "100%";
                style.height = "100%";
            }

            const measure = (): void =>
                this.#apply(this.canvas.clientWidth, this.canvas.clientHeight, this.#pixelRatio);

            if (typeof ResizeObserver !== "undefined") {
                const observer = new ResizeObserver(measure);
                observer.observe(this.canvas);
                this.#untrackSize = (): void => observer.disconnect();
            }

            measure();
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
        const ratio = pixelRatio === "auto" ? devicePixelRatio() : pixelRatio;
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

        if (this.#ownsCanvas) {
            this.canvas.remove();
        }
    }

    /** Listens to the media query of the current DPR: it fires once when the ratio changes. */
    #trackRatio(): void {
        this.#untrackRatio?.();
        this.#untrackRatio = null;

        if (this.#pixelRatioOption !== "auto" || typeof matchMedia === "undefined") {
            return;
        }

        const query = matchMedia(`(resolution: ${devicePixelRatio()}dppx)`);

        const onChange = (): void => {
            this.#trackRatio();
            this.#apply(this.#width, this.#height, devicePixelRatio());
        };

        query.addEventListener("change", onChange, { once: true });
        this.#untrackRatio = (): void => query.removeEventListener("change", onChange);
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
        this.renderer.resize(pixelWidth, pixelHeight);

        for (const listener of this.#listeners) {
            listener(width, height, pixelRatio);
        }
    }
}
