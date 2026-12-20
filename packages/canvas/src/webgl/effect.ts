/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Canvas2dFilter, FilterContext, FilterMargin, FilterPass } from "../render/filter";
import { refuseIncludes, type Uniforms, type UniformsOf, type UniformValue } from "../render/shader";

/** One drawing of the screen by a fragment shader, whose result goes to the next pass. @internal */
export type EffectPass = FilterPass;

/** What an effect says about itself, besides its passes and uniforms: see `FilterSource` of the core. */
export interface EffectSettings<U extends Uniforms<U> = Record<string, UniformValue>> {
    /** A stable name for warnings, galleries and saving. The effects of `@noxfly/canvas/shaders` are `"shaders/<entry>"`. Default `"effect"`. */
    name?: string;
    /**
     * Where it can be used: `"any"` (default) on the whole screen and on an object, `"screen"` on the whole screen
     * only (it means something at the scale of the screen: a vignette), `"object"` on an object only.
     */
    scope?: "any" | "screen" | "object";
    /** How far it reaches out of an object it filters, in CSS pixels on the screen: a blur does. Default 0. */
    margin?(uniforms: Readonly<U>, context: FilterContext): number | FilterMargin;
    /** What it is with Canvas2D, for an object it filters. Absent: it is skipped with Canvas2D. */
    canvas2d?: Canvas2dFilter;
    /**
     * For an effect that only reads its own pixel: writes its color matrix of the moment into `out` (4 × 5, row by
     * row, colors not multiplied by their alpha) and returns `true`; an object filtered by it then needs no layer.
     */
    color?(uniforms: Readonly<U>, out: Float32Array): boolean;
}

export interface EffectOptions<U extends Uniforms<U> = Record<string, UniformValue>> extends EffectSettings<U> {
    /**
     * GLSL ES 3.00 code that defines `vec4 effect(vec2 uv)`: the color of the pixel at `uv` (0 to 1 across the
     * filtered image, `(0, 0)` at its lower-left corner) in the result. It can read the image so far with
     * `texture(uScene, uv)` (colors are multiplied by their alpha), `uTexel` (the size of a pixel of it, in uv),
     * `uTime` (seconds), `uResolution` (the filtered image in device pixels: the canvas on the whole screen),
     * `uOrigin` (its lower-left corner in the canvas, in device pixels: `(0, 0)` on the whole screen),
     * `uPixelRatio` and its own `uniforms`. A pattern aligned on the screen is computed on `uOrigin + uv * uResolution`.
     */
    fragment: string;
    /** The uniforms of the effect, with their first value: see {@link shader}. */
    uniforms?: Readonly<U>;
}

type UniformMap = Record<string, UniformValue>;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^(uScene|uSource|uNormals|uHasNormals|uTexel|uTime|uResolution|uOrigin|uPixelRatio|gl_)/;

/**
 * A change made to the image of the world before it reaches the screen: blur, bloom, a color grade, a CRT
 * look. The WebGL renderer runs the effects it was given (`webgl({ effects: [bloom(), vignette()] })`), one
 * after the other; the other renderers ignore them. It has the shape of a `FilterSource`, so that it can also
 * filter one object. Make a custom one with {@link effect}.
 */
export class Effect<U extends Uniforms<U> = Record<string, UniformValue>> {
    /** Whether the effect is applied: turn it on and off between frames. */
    public enabled = true;
    /** The values of the uniforms; assign to change them: `bloom.uniforms.uIntensity = 1.5`. */
    public readonly uniforms: UniformsOf<U>;
    /** @internal */
    public readonly passes: readonly EffectPass[];
    /** @internal Arrays of `vec4` the effect reads (`uniform vec4 name[n]`), sent as they are: the provided lighting uses them. */
    public readonly arrays: Readonly<Record<string, Float32Array>>;
    /** A stable name: `"bloom"`, `"shaders/sobel"`, `"effect"` by default. */
    public readonly name: string;
    /** Where it can be used: `"any"`, `"screen"` (the whole screen only) or `"object"`. */
    public readonly scope: "any" | "screen" | "object";
    /** How far it reaches out of an object it filters, in CSS pixels on the screen. */
    declare public readonly margin?: (uniforms: Readonly<UniformMap>, context: FilterContext) => number | FilterMargin;
    /** What it is with Canvas2D, for an object it filters. */
    declare public readonly canvas2d?: Canvas2dFilter;
    /** Its color matrix, for an effect that only reads its own pixel. */
    declare public readonly color?: (uniforms: Readonly<UniformMap>, out: Float32Array) => boolean;
    /**
     * @internal Whether it reads the normals of the scene (`uniform sampler2D uNormals`, with `uHasNormals` 1 when
     * they are there): asked at the start of each frame. The renderer then draws the world with its G-buffer.
     */
    public normals: boolean | (() => boolean) = false;

    /** @internal Use {@link effect} or one of the provided effects: this one takes several passes. */
    public constructor(
        passes: readonly EffectPass[],
        uniforms: Readonly<U> = {} as U,
        arrays: Readonly<Record<string, Float32Array>> = {},
        settings: EffectSettings<U> = {},
    ) {
        const copy = { ...uniforms } as UniformsOf<U>;

        for (const [name, value] of Object.entries<UniformValue>(copy)) {
            if (!NAME.test(name) || RESERVED.test(name)) {
                throw new Error(`effect: "${name}" cannot be the name of a uniform`);
            }

            if (Array.isArray(value) && (value.length < 2 || value.length > 4)) {
                throw new Error(`effect: uniform "${name}" must have 2, 3 or 4 numbers`);
            }
        }

        this.uniforms = copy;
        this.passes = passes;
        this.arrays = arrays;
        this.name = settings.name ?? "effect";
        this.scope = settings.scope ?? "any";

        // they are given the uniforms of this effect: typed by U where they are written, untyped here
        if (settings.margin) {
            this.margin = settings.margin as NonNullable<Effect["margin"]>;
        }

        if (settings.canvas2d) {
            this.canvas2d = settings.canvas2d;
        }

        if (settings.color) {
            this.color = settings.color as NonNullable<Effect["color"]>;
        }
    }
}

/**
 * Makes an effect of your own (see {@link Effect}):
 * ```
 * const sepia = effect({
 *     fragment: `vec4 effect(vec2 uv) {
 *         vec4 c = texture(uScene, uv);
 *         float grey = dot(c.rgb, vec3(0.299, 0.587, 0.114));
 *         return vec4(mix(vec3(grey), vec3(grey * 1.1, grey, grey * 0.8), uAmount) * c.a / max(c.a, 1e-4), c.a);
 *     }`,
 *     uniforms: { uAmount: 1 },
 * });
 * ```
 */
export function effect<U extends Uniforms<U> = Record<string, UniformValue>>(options: EffectOptions<U>): Effect<U> {
    if (!/vec4\s+effect\s*\(\s*vec2\s+\w+\s*\)/.test(options.fragment)) {
        throw new Error("effect: the fragment must define vec4 effect(vec2 uv)");
    }

    refuseIncludes(options.fragment, "effect");
    const { fragment, uniforms, ...settings } = options;

    return new Effect([{ fragment, scale: 1 }], uniforms, {}, settings);
}

// ── what the provided effects share ──────────────────────────────────────

/**
 * The color of `uScene` with its alpha taken out, and its luma. The `COLOR` chunk of `@noxfly/canvas/shaders` has
 * them under the same guard: an effect can use both. @internal
 */
export const COLOR_HELPERS = `
#ifndef NOX_STRAIGHT
#define NOX_STRAIGHT
vec3 straight(vec4 c) {
    return c.a > 1e-4 ? c.rgb / c.a : vec3(0.0);
}

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
#endif
`;

/** A gaussian blur along one axis: 5 taps placed between pixels, the reach being `step` pixels of the image it reads. */
function blurPass(direction: string, step: number, scale: number): EffectPass {
    return {
        scale,
        fragment: `
vec4 effect(vec2 uv) {
    vec2 step = ${direction} * uTexel * ${step.toFixed(4)};
    vec4 sum = texture(uScene, uv) * 0.2270270270;
    sum += texture(uScene, uv + step * 1.3846153846) * 0.3162162162;
    sum += texture(uScene, uv - step * 1.3846153846) * 0.3162162162;
    sum += texture(uScene, uv + step * 3.2307692308) * 0.0702702703;
    sum += texture(uScene, uv - step * 3.2307692308) * 0.0702702703;
    return sum;
}`,
    };
}

/** A pass that only passes the image on, at `scale`: made smaller or larger, it is a bilinear resampling. @internal */
export function copyPass(scale: number): EffectPass {
    return { scale, fragment: "vec4 effect(vec2 uv) { return texture(uScene, uv); }" };
}

/**
 * The passes of a gaussian blur of about `radius` pixels of the canvas, for an image that is `from` times its size.
 * One pair of passes spreads the image by 1.64 of its own pixels at most without holes: a larger blur is made on a
 * smaller image (halved as many times as it takes), which is also cheaper. The result stays at that size. @internal
 */
export function blurChain(radius: number, from: number): EffectPass[] {
    const passes: EffectPass[] = [];
    let scale = from;

    while (radius * scale > 1.64 && scale > 1 / 32) {
        scale /= 2;
        passes.push(copyPass(scale));
    }

    const step = (radius * scale) / 1.64;
    passes.push(blurPass("vec2(1.0, 0.0)", step, scale), blurPass("vec2(0.0, 1.0)", step, scale));
    return passes;
}
