/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { AnyCanvas } from "../render/canvas-factory";
import { Canvas2dRenderer } from "../render/canvas2d-renderer";
import type { FilterSource } from "../render/filter";
import type { Renderer, RendererFactory } from "../render/renderer";
import { WebglRenderer } from "./webgl-renderer";

export type { NormalMapEntry, NormalMapFormat, NormalMapOptions, NormalMapTarget } from "../render/normal-map";
export { normalMap, normalMapOf } from "../render/normal-map";
export type { EffectOptions, EffectSettings } from "./effect";
export { Effect, effect } from "./effect";
export type {
    BloomOptions,
    BloomUniforms,
    BlurOptions,
    ChromaticAberrationOptions,
    ChromaticAberrationUniforms,
    ColorGradingOptions,
    ColorGradingUniforms,
    CrtOptions,
    CrtUniforms,
    PixelateOptions,
    PixelateUniforms,
    VignetteOptions,
    VignetteUniforms,
} from "./effects";
export { bloom, blur, chromaticAberration, colorGrading, crt, pixelate, vignette } from "./effects";
export type { LightingOptions, LightOptions, OccludeWorldOptions } from "./lighting";
export { Light, Lighting, lighting } from "./lighting";
export type {
    BevelProfile,
    HeightChannel,
    NormalBakeOptions,
    NormalCells,
    NormalFromAlphaOptions,
    NormalFromHeightOptions,
    NormalPixels,
    NormalPixelsFromAlpha,
    NormalPixelsFromHeight,
    NormalPixelsOptions,
} from "./normal-bake";
export {
    normalFromAlpha,
    normalFromAlphaAsync,
    normalFromHeight,
    normalFromHeightAsync,
    normalPixels,
} from "./normal-bake";
export { WebglRenderer } from "./webgl-renderer";

/** Settings of {@link webgl}. */
export interface WebglOptions {
    /**
     * Smooths the edges of the meshes with multisampling. The edges of the shapes and of the images are smooth
     * anyway: leave it off unless meshes are drawn. Default `false`.
     */
    antialias?: boolean;
    /** What to do without WebGL2: `'2d'` draws with Canvas2D and warns (default), `'throw'` throws. */
    fallback?: "2d" | "throw";
    /**
     * Keeps the image between frames. Slower. Default `false`. Not needed to capture the canvas: `capture()` of
     * `@noxfly/canvas/capture`, or a plugin's `afterFrame` hook, reads it right after the frame, in the same task.
     */
    preserveDrawingBuffer?: boolean;
    powerPreference?: WebGLPowerPreference;
    /**
     * Effects applied to the image of the world before it reaches the canvas, in order: `[bloom(), vignette()]`.
     * The HUD (`drawHud`) is drawn over the result, sharp. Without WebGL2 they are ignored. The filters of
     * `@noxfly/canvas/filters` and the effects of `@noxfly/canvas/shaders` are effects too (except those of an
     * object only: `dropShadow`, `outline`, `glow`).
     */
    effects?: readonly FilterSource[];
    /** Applies the effects to what the HUD draws too. Default `false`. */
    effectsOnHud?: boolean;
}

/**
 * The WebGL2 renderer: `createSketch({ renderer: webgl() })`, or `setDefaultRenderer(webgl())` for
 * every sketch of the page. The same drawing code runs on it as on Canvas2D.
 *
 * @example
 * import { createSketch } from "@noxfly/canvas";
 * import { bloom, webgl } from "@noxfly/canvas/webgl";
 *
 * createSketch({
 *     renderer: webgl({ effects: [bloom()] }),
 *     draw(g) { g.fill("tomato").circle(0, 0, 40); },
 * });
 */
export function webgl(options: WebglOptions = {}): RendererFactory {
    const {
        antialias = false,
        fallback = "2d",
        preserveDrawingBuffer = false,
        powerPreference,
        effects = [],
        effectsOnHud = false,
    } = options;

    return (canvas: AnyCanvas): Renderer => {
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
            return new WebglRenderer(canvas, gl, { effects, effectsOnHud });
        }

        if (fallback === "throw") {
            throw new Error("webgl(): WebGL2 is not available");
        }

        console.warn("[canvas] WebGL2 is not available: drawing with Canvas2D instead.");
        return new Canvas2dRenderer(canvas);
    };
}
