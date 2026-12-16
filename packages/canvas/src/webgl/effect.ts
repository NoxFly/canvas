/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { UniformValue } from "../render/shader";

/** One drawing of the screen by a fragment shader, whose result goes to the next pass. @internal */
export interface EffectPass {
    /** GLSL defining `vec4 effect(vec2 uv)`. */
    readonly fragment: string;
    /** Size of its result, as a share of the canvas (1: same size). The last pass of an effect is always at 1. */
    readonly scale: number;
}

export interface EffectOptions {
    /**
     * GLSL ES 3.00 code that defines `vec4 effect(vec2 uv)`: the color of the pixel at `uv` (0 to 1 across the
     * screen, `(0, 0)` at its lower-left corner) in the final image. It can read the image so far with
     * `texture(uScene, uv)` (colors are multiplied by their alpha), `uTexel` (the size of a pixel of it, in uv),
     * `uTime` (seconds), `uResolution` (the canvas in device pixels) and its own `uniforms`.
     */
    fragment: string;
    /** The uniforms of the effect, with their first value: see {@link shader}. */
    uniforms?: Readonly<Record<string, UniformValue>>;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^(uScene|uSource|uTexel|uTime|uResolution|gl_)/;

/**
 * A change made to the image of the world before it reaches the screen: blur, bloom, a color grade, a CRT
 * look. The WebGL renderer runs the effects it was given (`webgl({ effects: [bloom(), vignette()] })`), one
 * after the other; the other renderers ignore them. Make a custom one with {@link effect}.
 */
export class Effect {
    /** Whether the effect is applied: turn it on and off between frames. */
    public enabled = true;
    /** The values of the uniforms; assign to change them: `bloom.uniforms.uIntensity = 1.5`. */
    public readonly uniforms: Record<string, UniformValue>;
    /** @internal */
    public readonly passes: readonly EffectPass[];
    /** @internal Arrays of `vec4` the effect reads (`uniform vec4 name[n]`), sent as they are: the provided lighting uses them. */
    public readonly arrays: Readonly<Record<string, Float32Array>>;

    /** @internal Use {@link effect} or one of the provided effects. */
    public constructor(
        passes: readonly EffectPass[],
        uniforms: Readonly<Record<string, UniformValue>> = {},
        arrays: Readonly<Record<string, Float32Array>> = {},
    ) {
        const copy = { ...uniforms };

        for (const name of Object.keys(copy)) {
            if (!NAME.test(name) || RESERVED.test(name)) {
                throw new Error(`effect: "${name}" cannot be the name of a uniform`);
            }

            const value = copy[name];

            if (Array.isArray(value) && (value.length < 2 || value.length > 4)) {
                throw new Error(`effect: uniform "${name}" must have 2, 3 or 4 numbers`);
            }
        }

        this.uniforms = copy;
        this.passes = passes;
        this.arrays = arrays;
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
export function effect(options: EffectOptions): Effect {
    if (!/vec4\s+effect\s*\(\s*vec2\s+\w+\s*\)/.test(options.fragment)) {
        throw new Error("effect: the fragment must define vec4 effect(vec2 uv)");
    }

    return new Effect([{ fragment: options.fragment, scale: 1 }], options.uniforms);
}

// ── provided effects ─────────────────────────────────────────────────────

/** The color of `uScene` with its alpha taken out, and the way back. */
const COLOR_HELPERS = `
vec3 straight(vec4 c) {
    return c.a > 1e-4 ? c.rgb / c.a : vec3(0.0);
}

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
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

/** A pass that only passes the image on, at `scale`: made smaller or larger, it is a bilinear resampling. */
function copyPass(scale: number): EffectPass {
    return { scale, fragment: "vec4 effect(vec2 uv) { return texture(uScene, uv); }" };
}

/**
 * The passes of a gaussian blur of about `radius` pixels of the canvas, for an image that is `from` times its size.
 * One pair of passes spreads the image by 1.64 of its own pixels at most without holes: a larger blur is made on a
 * smaller image (halved as many times as it takes), which is also cheaper. The result stays at that size.
 */
function blurChain(radius: number, from: number): EffectPass[] {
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

export interface BlurOptions {
    /** Size of the blur, in pixels of the canvas: the standard deviation of the gaussian. Fixed when created. Default 4. */
    radius?: number;
}

/** A gaussian blur of the whole image. */
export function blur(options: BlurOptions = {}): Effect {
    const passes = blurChain(Math.max(0, options.radius ?? 4), 1);
    const last = passes.at(-1) as EffectPass;

    // back to the size of the canvas
    return new Effect(last.scale === 1 ? passes : [...passes, copyPass(1)]);
}

export interface BloomOptions {
    /** Brightness above which a pixel glows, from 0 to 1. Default 0.7. */
    threshold?: number;
    /** Strength of the glow. Default 0.8. */
    intensity?: number;
    /** Reach of the glow, in pixels of the canvas. Fixed when created. Default 8. */
    radius?: number;
}

/**
 * What is bright glows: it is kept, blurred, and added to the image. Uniforms: `uThreshold`, `uIntensity`.
 *
 * @example
 * const glow = bloom({ threshold: 0.6, intensity: 1.2 });
 * createSketch({ renderer: webgl({ effects: [glow] }), draw });
 * glow.uniforms.uIntensity = 2; // change it while it runs
 */
export function bloom(options: BloomOptions = {}): Effect {
    const bright: EffectPass = {
        scale: 0.5,
        fragment: `${COLOR_HELPERS}
vec4 effect(vec2 uv) {
    vec4 c = texture(uScene, uv);
    float over = max(luma(straight(c)) - uThreshold, 0.0) / max(1.0 - uThreshold, 1e-3);
    return c * clamp(over, 0.0, 1.0);
}`,
    };
    const combine: EffectPass = {
        scale: 1,
        fragment: `
vec4 effect(vec2 uv) {
    vec4 base = texture(uSource, uv);
    vec4 glow = texture(uScene, uv) * uIntensity;
    // added to the colors; where the image is empty the glow makes it a little opaque
    return vec4(base.rgb + glow.rgb, clamp(max(base.a, glow.a), 0.0, 1.0));
}`,
    };

    return new Effect([bright, ...blurChain(Math.max(0, options.radius ?? 8), 0.5), combine], {
        uThreshold: options.threshold ?? 0.7,
        uIntensity: options.intensity ?? 0.8,
    });
}

export interface VignetteOptions {
    /** How dark the corners get, from 0 to 1. Default 0.5. */
    intensity?: number;
    /** How far from the center it starts: 0 at the center, 1 at the corners. Default 0.45. */
    start?: number;
}

/** Darkens the corners. Uniforms: `uIntensity`, `uStart`. */
export function vignette(options: VignetteOptions = {}): Effect {
    return new Effect(
        [
            {
                scale: 1,
                fragment: `
vec4 effect(vec2 uv) {
    vec4 c = texture(uScene, uv);
    float d = length((uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0)) / length(vec2(uResolution.x / uResolution.y, 1.0) * 0.5);
    float dark = smoothstep(uStart, 1.0, d) * uIntensity;
    return vec4(c.rgb * (1.0 - dark), c.a);
}`,
            },
        ],
        { uIntensity: options.intensity ?? 0.5, uStart: options.start ?? 0.45 },
    );
}

export interface ColorGradingOptions {
    /** Brightness, as a multiplier. Default 1. */
    exposure?: number;
    /** Distance of the colors from the middle grey, as a multiplier. Default 1. */
    contrast?: number;
    /** Strength of the colors: 0 is grey, 1 unchanged. Default 1. */
    saturation?: number;
    /** A color that multiplies the image, `[r, g, b]` from 0 to 1. Default white. */
    tint?: readonly number[];
}

/** Exposure, contrast, saturation and a tint. Uniforms: `uExposure`, `uContrast`, `uSaturation`, `uTint`. */
export function colorGrading(options: ColorGradingOptions = {}): Effect {
    return new Effect(
        [
            {
                scale: 1,
                fragment: `${COLOR_HELPERS}
vec4 effect(vec2 uv) {
    vec4 c = texture(uScene, uv);
    vec3 rgb = straight(c) * uExposure;
    rgb = (rgb - 0.5) * uContrast + 0.5;
    rgb = mix(vec3(luma(rgb)), rgb, uSaturation) * uTint;
    return vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`,
            },
        ],
        {
            uExposure: options.exposure ?? 1,
            uContrast: options.contrast ?? 1,
            uSaturation: options.saturation ?? 1,
            uTint: [...(options.tint ?? [1, 1, 1])],
        },
    );
}

export interface ChromaticAberrationOptions {
    /** Shift of the red and blue channels at the edge of the screen, in pixels. Default 3. */
    amount?: number;
}

/** Splits the colors toward the edges, like a cheap lens. Uniform: `uAmount`. */
export function chromaticAberration(options: ChromaticAberrationOptions = {}): Effect {
    return new Effect(
        [
            {
                scale: 1,
                fragment: `
vec4 effect(vec2 uv) {
    vec2 away = (uv - 0.5) * 2.0;
    vec2 shift = away * length(away) * uAmount * uTexel;
    vec4 r = texture(uScene, uv + shift);
    vec4 g = texture(uScene, uv);
    vec4 b = texture(uScene, uv - shift);
    return vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
}`,
            },
        ],
        { uAmount: options.amount ?? 3 },
    );
}

export interface PixelateOptions {
    /** Side of a block, in pixels of the canvas. Default 4. */
    size?: number;
}

/** Shows the image as big square pixels. Uniform: `uSize`. */
export function pixelate(options: PixelateOptions = {}): Effect {
    return new Effect(
        [
            {
                scale: 1,
                fragment: `
vec4 effect(vec2 uv) {
    vec2 pixel = uv * uResolution;
    vec2 block = (floor(pixel / uSize) + 0.5) * uSize;
    return texelFetch(uScene, ivec2(clamp(block, vec2(0.0), uResolution - 1.0)), 0);
}`,
            },
        ],
        { uSize: Math.max(1, options.size ?? 4) },
    );
}

export interface CrtOptions {
    /** Darkness of the lines, from 0 to 1. Default 0.3. */
    scanlines?: number;
    /** Bulge of the screen, from 0 (flat) to about 0.3. Default 0.12. */
    curvature?: number;
    /** Height of a scanline, in pixels of the canvas. Default 3. */
    lineHeight?: number;
}

/** An old screen: curved glass, scanlines, a mask of red, green and blue dots and a vignette. Uniforms: `uScanlines`, `uCurvature`, `uLineHeight`. */
export function crt(options: CrtOptions = {}): Effect {
    return new Effect(
        [
            {
                scale: 1,
                fragment: `
vec4 effect(vec2 uv) {
    vec2 centered = uv * 2.0 - 1.0;
    vec2 bent = centered * (1.0 + dot(centered, centered) * uCurvature);
    vec2 at = bent * 0.5 + 0.5;

    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) {
        return vec4(0.0, 0.0, 0.0, 1.0);
    }

    vec4 c = texture(uScene, at);
    float line = 0.5 + 0.5 * sin(at.y * uResolution.y / uLineHeight * 6.2831853);
    float scan = 1.0 - uScanlines * line;
    float column = mod(floor(at.x * uResolution.x), 3.0);
    vec3 mask = vec3(column < 1.0 ? 1.0 : 0.75, column >= 1.0 && column < 2.0 ? 1.0 : 0.75, column >= 2.0 ? 1.0 : 0.75);
    float edge = 1.0 - smoothstep(0.6, 1.4, length(centered));
    return vec4(c.rgb * scan * mask * (0.55 + 0.45 * edge), c.a);
}`,
            },
        ],
        {
            uScanlines: options.scanlines ?? 0.3,
            uCurvature: options.curvature ?? 0.12,
            uLineHeight: options.lineHeight ?? 3,
        },
    );
}
