/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Canvas2dRenderer } from "../render/canvas2d-renderer";
import type { Renderer, RendererFactory } from "../render/renderer";
import { WebglRenderer } from "./webgl-renderer";

export { WebglRenderer } from "./webgl-renderer";

/** Settings of {@link webgl}. */
export interface WebglOptions {
    /**
     * Smooths the edges of images with multisampling. The edges of the shapes are smooth anyway: leave
     * it off unless the images are drawn rotated. Default `false`.
     */
    antialias?: boolean;
    /** What to do without WebGL2: `'2d'` draws with Canvas2D and warns (default), `'throw'` throws. */
    fallback?: "2d" | "throw";
    /** Keeps the image between frames, to read it with `canvas.toDataURL()`. Slower. Default `false`. */
    preserveDrawingBuffer?: boolean;
    powerPreference?: WebGLPowerPreference;
}

/**
 * The WebGL2 renderer: `createSketch({ renderer: webgl() })`, or `setDefaultRenderer(webgl())` for
 * every sketch of the page. The same drawing code runs on it as on Canvas2D.
 */
export function webgl(options: WebglOptions = {}): RendererFactory {
    const { antialias = false, fallback = "2d", preserveDrawingBuffer = false, powerPreference } = options;

    return (canvas: HTMLCanvasElement): Renderer => {
        const attributes: WebGLContextAttributes = {
            alpha: true,
            premultipliedAlpha: true,
            antialias,
            depth: false,
            // fills the outlines that cross themselves or have holes
            stencil: true,
            preserveDrawingBuffer,
            ...(powerPreference ? { powerPreference } : {}),
        };
        const gl = canvas.getContext("webgl2", attributes);

        if (gl) {
            return new WebglRenderer(canvas, gl);
        }

        if (fallback === "throw") {
            throw new Error("webgl(): WebGL2 is not available");
        }

        console.warn("[canvas] WebGL2 is not available: drawing with Canvas2D instead.");
        return new Canvas2dRenderer(canvas);
    };
}
