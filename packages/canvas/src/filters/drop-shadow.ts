/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Color } from "../core/color/color";
import type { Context2D } from "../render/canvas-factory";
import type { FilterContext, FilterMargin, FilterPass, FilterSource } from "../render/filter";
import type { UniformValue } from "../render/shader";
import { blurChain } from "../webgl/blur-passes";
import { catalogued } from "./catalogue";
import type { Filter } from "./color";
import { cssColor } from "./scratch";

/** The uniforms of {@link dropShadow}. */
export interface DropShadowUniforms {
    [name: string]: UniformValue;
    /** Offset of the shadow, in CSS pixels; its `y` follows the Y axis of the space the filter is put in. */
    uOffset: readonly number[];
    /** Blur of its edge, in CSS pixels, as `g.shadow()` takes it (twice the standard deviation). */
    uBlur: number;
    /** `[r, g, b, a]`, from 0 to 1. */
    uColor: readonly number[];
}

/** The uniforms of {@link glow}. */
export interface GlowUniforms {
    [name: string]: UniformValue;
    /** `[r, g, b, a]`, from 0 to 1. */
    uColor: readonly number[];
    /** Standard deviation of the halo, in CSS pixels. */
    uRadius: number;
    /** Opacity of the halo, times its color's: past 1, it is more solid. */
    uStrength: number;
}

export interface DropShadowOptions {
    /** CSS pixels. Default 4. */
    x?: number;
    /** CSS pixels, along the Y axis of the space: down in a Y-up world. Default -4. */
    y?: number;
    /** CSS pixels, as `g.shadow()`. Default 4. */
    blur?: number;
    /** Default `"#0008"`. */
    color?: Color | string;
}

export interface GlowOptions {
    /** Default white. */
    color?: Color | string;
    /** CSS pixels. Default 8. */
    radius?: number;
    /** Default 1. */
    strength?: number;
}

/** `[r, g, b, a]` of a color, as a uniform. */
function rgba(color: Color | string): number[] {
    const parsed = typeof color === "string" ? Color.parse(color) : color;
    return [parsed.r, parsed.g, parsed.b, parsed.a];
}

/**
 * The last pass: the blurred silhouette (\`uScene\`) moved by \`SHIFT\`, in the color of the filter, under the object
 * (\`uSource\`). \`HALO\` is how opaque the shadow is at \`uv\`.
 */
function underPass(shift: string, halo: string): FilterPass {
    return {
        scale: 1,
        fragment: `
vec4 effect(vec2 uv) {
    vec2 shift = ${shift};
    float halo = ${halo};
    vec4 shadow = vec4(uColor.rgb * uColor.a, uColor.a) * halo;
    vec4 object = texture(uSource, uv);
    return object + shadow * (1.0 - object.a);
}`,
    };
}

/** The last pass of a drop shadow, for a space whose Y axis goes up or down: the offset is turned into uv. */
const SHADOW_UP = underPass("uOffset * uPixelRatio / uResolution", "texture(uScene, uv - shift).a");
const SHADOW_DOWN = underPass("uOffset * vec2(1.0, -1.0) * uPixelRatio / uResolution", "texture(uScene, uv - shift).a");
const GLOW = underPass("vec2(0.0)", "min(texture(uScene, uv).a * uStrength, 1.0)");

/** The passes of a shadow: its silhouette blurred (by halves as it grows), then under the object. */
function shadowPasses(sigma: number, expression: string, last: FilterPass): FilterPass[] {
    if (sigma <= 0) {
        return [last];
    }

    return [...blurChain(sigma, 1, expression), last];
}

/** How far a shadow of standard deviation `sigma` moved by `x`, `y` (CSS pixels, Y down) reaches out of the object. */
function shadowMargin(x: number, y: number, sigma: number): FilterMargin {
    const reach = 3 * sigma;
    return {
        left: Math.max(0, reach - x),
        right: Math.max(0, reach + x),
        top: Math.max(0, reach - y),
        bottom: Math.max(0, reach + y),
    };
}

/** Draws the layer with the shadow of a 2D context: its own blur, exact everywhere. */
function drawShadowed(
    target: Context2D,
    layer: CanvasImageSource,
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    blur: number,
    offsetX: number,
    offsetY: number,
): void {
    target.shadowColor = color;
    target.shadowBlur = blur;
    target.shadowOffsetX = offsetX;
    target.shadowOffsetY = offsetY;
    target.drawImage(layer, 0, 0, width, height, x, y, width, height);
    target.shadowColor = "rgba(0, 0, 0, 0)";
}

/**
 * A shadow of the whole object, under it: its silhouette blurred, moved, in `color`. Unlike `g.shadow()`, a group
 * casts one shadow (the parts that overlap do not darken it twice). Uniforms: `uOffset`, `uBlur`, `uColor`. On an
 * object only. Canvas2D: the shadow of the context, exact.
 */
export function dropShadow(options: DropShadowOptions = {}): Filter<DropShadowUniforms> {
    const uniforms: DropShadowUniforms = {
        uOffset: [options.x ?? 4, options.y ?? -4],
        uBlur: Math.max(0, options.blur ?? 4),
        uColor: rgba(options.color ?? "#0008"),
    };

    return catalogued<Filter<DropShadowUniforms>>(
        {
            name: "dropShadow",
            enabled: true,
            scope: "object",
            uniforms,
            passes: (context: FilterContext): readonly FilterPass[] => {
                const sigma = (uniforms.uBlur / 2) * context.pixelRatio;
                const last = context.yUp ? SHADOW_UP : SHADOW_DOWN;
                return shadowPasses(sigma, "uBlur * 0.5 * uPixelRatio", last);
            },
            margin: (values: Readonly<Record<string, UniformValue>>, context: FilterContext): FilterMargin => {
                const [x = 0, y = 0] = values.uOffset as readonly number[];
                const down = context.yUp ? -y : y;
                return shadowMargin(x, down, (values.uBlur as number) / 2);
            },
            canvas2d: {
                draw(
                    target: Context2D,
                    layer: CanvasImageSource,
                    x: number,
                    y: number,
                    width: number,
                    height: number,
                    values: Readonly<Record<string, UniformValue>>,
                    context: FilterContext,
                ): void {
                    const [offsetX = 0, offsetY = 0] = values.uOffset as readonly number[];
                    const ratio = context.pixelRatio;
                    const down = context.yUp ? -offsetY : offsetY;
                    const blur = (values.uBlur as number) * ratio;
                    const color = cssColor(values.uColor as readonly number[]);
                    drawShadowed(target, layer, x, y, width, height, color, blur, offsetX * ratio, down * ratio);
                },
            },
        },
        (): FilterSource => dropShadow(),
    );
}

/**
 * A halo of `color` around the object, under it: its silhouette blurred by `radius` CSS pixels, `strength` times as
 * opaque (at most solid). For a halo that lights what is under it, blend the layer with `"add"`. Uniforms: `uColor`,
 * `uRadius`, `uStrength`. On an object only. Canvas2D: the shadow of the context (past a strength of 1, the halo is
 * drawn again: close, not equal).
 */
export function glow(options: GlowOptions = {}): Filter<GlowUniforms> {
    const uniforms: GlowUniforms = {
        uColor: rgba(options.color ?? "#fff"),
        uRadius: Math.max(0, options.radius ?? 8),
        uStrength: Math.max(0, options.strength ?? 1),
    };

    return catalogued<Filter<GlowUniforms>>(
        {
            name: "glow",
            enabled: true,
            scope: "object",
            uniforms,
            passes: (context: FilterContext): readonly FilterPass[] => {
                const sigma = uniforms.uRadius * context.pixelRatio;
                return shadowPasses(sigma, "uRadius * uPixelRatio", GLOW);
            },
            margin: (values: Readonly<Record<string, UniformValue>>): number => 3 * (values.uRadius as number),
            canvas2d: {
                draw(
                    target: Context2D,
                    layer: CanvasImageSource,
                    x: number,
                    y: number,
                    width: number,
                    height: number,
                    values: Readonly<Record<string, UniformValue>>,
                    context: FilterContext,
                ): void {
                    const strength = values.uStrength as number;
                    const times = Math.max(1, Math.ceil(strength));
                    const [r = 1, g = 1, b = 1, a = 1] = values.uColor as readonly number[];
                    const color = cssColor([r, g, b, a * Math.min(strength / times, 1)]);
                    const blur = 2 * (values.uRadius as number) * context.pixelRatio;
                    // past a strength of 1, the halo alone (the image far away, its shadow back in place) drawn again
                    const away = 4 * (width + height) + 1000;

                    for (let i = 1; i < times; i++) {
                        drawShadowed(target, layer, x - away, y, width, height, color, blur, away, 0);
                    }

                    drawShadowed(target, layer, x, y, width, height, color, blur, 0, 0);
                },
            },
        },
        (): FilterSource => glow(),
    );
}
