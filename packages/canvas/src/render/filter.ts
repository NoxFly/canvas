/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { UniformValue } from "./shader";

/**
 * A filter of an object or an effect of the whole screen: both have this shape (types only). The `Effect` of
 * `@noxfly/canvas/webgl` and the effects of `@noxfly/canvas/shaders` satisfy it.
 */
export interface FilterSource {
    /** Stable name: warnings, galleries, saving. `"blur"`, `"shaders/sobel"`. Default: `"effect"`. */
    readonly name?: string;
    /** Turns the filter off without removing it, between two frames. */
    enabled: boolean;
    /**
     * Where it can be used. `"any"` (default): on the whole screen and on an object. `"screen"`: on the whole
     * screen only (vignette, CRT, chromatic aberration: they mean something at the scale of the screen); put on
     * an object, it is skipped with a single warning. `"object"`: on an object only (outline, drop shadow); in
     * `webgl({ effects })`, it is skipped with a warning.
     */
    readonly scope?: "any" | "screen" | "object";
    /** Values of the uniforms, which can change while it runs; the type of each is the one of its first value. */
    readonly uniforms: Record<string, UniformValue>;
    /** Arrays of `vec4` (`uniform vec4 name[n]`). */
    readonly arrays?: Readonly<Record<string, Float32Array>>;

    /**
     * A pure color filter (it only reads its own pixel): writes the matrix of the moment into `out` (4 × 5, row by
     * row, colors not multiplied by their alpha, from 0 to 1, as `feColorMatrix`) and returns `true`. `passes` is
     * then only a fallback, and the filter needs no layer. The alpha row must be `[0, 0, 0, s, 0]` and the color rows
     * must not read the alpha; otherwise return `false` (the filter goes through a layer).
     */
    color?(uniforms: Readonly<Record<string, UniformValue>>, out: Float32Array): boolean;

    /**
     * GLSL ES 3.00 passes, or a function of the context (a blur picks its number of reductions from its radius of
     * the moment; the fragments must stay the same strings, so that the compiled programs are reused).
     */
    readonly passes?: readonly FilterPass[] | ((context: FilterContext) => readonly FilterPass[]);

    /** How far it reaches out of the object, in CSS pixels on the screen (Y down). Absent: 0, it stays inside. */
    margin?(uniforms: Readonly<Record<string, UniformValue>>, context: FilterContext): number | FilterMargin;

    /** What it is with Canvas2D. Absent: the filter is skipped with Canvas2D, with a single warning. */
    readonly canvas2d?: Canvas2dFilter;
}

/** One drawing of the filtered image by a fragment shader. */
export interface FilterPass {
    /**
     * Defines `vec4 effect(vec2 uv)`: the color (multiplied by its alpha) of the pixel at `uv`, from 0 to 1 across
     * the filtered image, `(0, 0)` at its lower-left corner. It reads `uScene` (the result of the previous pass),
     * `uSource` (the image the filter was given), `uTexel` (the size of a pixel of `uScene`, in uv), `uResolution`
     * (the size of the filtered image in device pixels: the layer, or the canvas on the whole screen), `uOrigin`
     * (the lower-left corner of that image in the canvas, in device pixels: `(0, 0)` on the whole screen),
     * `uPixelRatio`, `uTime` and its uniforms.
     */
    readonly fragment: string;
    /** Size of its result, as a share of the filtered image (1: same size, 0.5: half). The last pass is at 1. */
    readonly scale: number;
}

/** Where a filter is applied. */
export interface FilterContext {
    /** Device pixels per CSS pixel. */
    readonly pixelRatio: number;
    /** Whether the Y axis of the space the filter is put in goes up (the direction of the `y` of a shadow). */
    readonly yUp: boolean;
    /** Size of the filtered image, in device pixels. */
    readonly width: number;
    readonly height: number;
}

/** How far a filter reaches out of the object on each side, in CSS pixels on the screen. */
export interface FilterMargin {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/** What a filter is with Canvas2D. */
export interface Canvas2dFilter {
    /** A `ctx.filter` string (`"blur(4px)"`), used when the browser knows it. */
    css?(uniforms: Readonly<Record<string, UniformValue>>, context: FilterContext): string;
    /**
     * Draws the layer `layer` on `target` in the rectangle `x, y, width, height` (device pixels, identity transform,
     * alpha and blend mode of the composition already set). Used without `css`, or when `ctx.filter` is missing.
     */
    draw?(
        target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
        layer: HTMLCanvasElement | OffscreenCanvas,
        x: number,
        y: number,
        width: number,
        height: number,
        uniforms: Readonly<Record<string, UniformValue>>,
        context: FilterContext,
    ): void;
}
