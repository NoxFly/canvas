/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The effects of `@noxfly/canvas/webgl`, apart from the class `Effect` (in `effect.ts`, shared with the effects
 * of `@noxfly/canvas/shaders`). Each one gives what it is as a filter of an object: its margin, its scope, its
 * Canvas2D equivalent and its color matrix when it has them.
 */
import type { FilterContext } from "../render/filter";
import { blurChain, COLOR_HELPERS, copyPass, Effect, type EffectPass } from "./effect";

/** Margin of a blur of `radius` pixels of the canvas: three standard deviations, in CSS pixels. */
function blurMargin(radius: number): (uniforms: unknown, context: FilterContext) => number {
    return (_uniforms: unknown, context: FilterContext): number => (3 * radius) / context.pixelRatio;
}

export interface BlurOptions {
    /** Size of the blur, in pixels of the canvas: the standard deviation of the gaussian. Fixed when created. Default 4. */
    radius?: number;
}

/** A gaussian blur of the whole image. */
export function blur(options: BlurOptions = {}): Effect {
    const radius = Math.max(0, options.radius ?? 4);
    const passes = blurChain(radius, 1);
    const last = passes.at(-1) as EffectPass;
    // back to the size of the canvas
    const all = last.scale === 1 ? passes : [...passes, copyPass(1)];

    return new Effect(
        all,
        {},
        {},
        {
            name: "blur",
            margin: blurMargin(radius),
            // the layer is drawn with the identity transform: pixels of the canvas
            canvas2d: { css: (): string => `blur(${radius}px)` },
        },
    );
}

export interface BloomOptions {
    /** Brightness above which a pixel glows, from 0 to 1. Default 0.7. */
    threshold?: number;
    /** Strength of the glow. Default 0.8. */
    intensity?: number;
    /** Reach of the glow, in pixels of the canvas. Fixed when created. Default 8. */
    radius?: number;
}

/** The uniforms of {@link bloom}. */
export interface BloomUniforms {
    uThreshold: number;
    uIntensity: number;
}

/**
 * What is bright glows: it is kept, blurred, and added to the image. Uniforms: `uThreshold`, `uIntensity`.
 *
 * @example
 * const glow = bloom({ threshold: 0.6, intensity: 1.2 });
 * createSketch({ renderer: webgl({ effects: [glow] }), draw });
 * glow.uniforms.uIntensity = 2; // change it while it runs
 */
export function bloom(options: BloomOptions = {}): Effect<BloomUniforms> {
    const radius = Math.max(0, options.radius ?? 8);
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
    const uniforms: BloomUniforms = { uThreshold: options.threshold ?? 0.7, uIntensity: options.intensity ?? 0.8 };

    return new Effect(
        [bright, ...blurChain(radius, 0.5), combine],
        uniforms,
        {},
        {
            name: "bloom",
            margin: blurMargin(radius),
        },
    );
}

export interface VignetteOptions {
    /** How dark the corners get, from 0 to 1. Default 0.5. */
    intensity?: number;
    /** How far from the center it starts: 0 at the center, 1 at the corners. Default 0.45. */
    start?: number;
}

/** The uniforms of {@link vignette}. */
export interface VignetteUniforms {
    uIntensity: number;
    uStart: number;
}

/** Darkens the corners. Uniforms: `uIntensity`, `uStart`. Whole screen only. */
export function vignette(options: VignetteOptions = {}): Effect<VignetteUniforms> {
    const pass: EffectPass = {
        scale: 1,
        fragment: `
vec4 effect(vec2 uv) {
    vec4 c = texture(uScene, uv);
    float d = length((uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0)) / length(vec2(uResolution.x / uResolution.y, 1.0) * 0.5);
    float dark = smoothstep(uStart, 1.0, d) * uIntensity;
    return vec4(c.rgb * (1.0 - dark), c.a);
}`,
    };
    const uniforms: VignetteUniforms = { uIntensity: options.intensity ?? 0.5, uStart: options.start ?? 0.45 };

    return new Effect([pass], uniforms, {}, { name: "vignette", scope: "screen" });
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

/** The uniforms of {@link colorGrading}. */
export interface ColorGradingUniforms {
    uExposure: number;
    uContrast: number;
    uSaturation: number;
    uTint: number[];
}

/** Weights of the luma of `COLOR_HELPERS`. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * The color grade as a 4 × 5 matrix: exposure, contrast, saturation and tint are all linear in the color, so that
 * the whole grade is `out = M · (r, g, b, a, 1)` (clamped), the same as its GLSL.
 */
function gradingMatrix(uniforms: Readonly<ColorGradingUniforms>, out: Float32Array): boolean {
    const gain = uniforms.uContrast * uniforms.uExposure;
    const saturation = uniforms.uSaturation;
    // the contrast pivots around the middle grey: what it adds does not depend on the color
    const lift = 0.5 * (1 - uniforms.uContrast);
    out.fill(0);

    for (let row = 0; row < 3; row++) {
        const tint = uniforms.uTint[row] ?? 1;

        for (let column = 0; column < 3; column++) {
            const own = row === column ? saturation : 0;
            const grey = (1 - saturation) * (LUMA[column] as number);
            out[row * 5 + column] = tint * gain * (grey + own);
        }

        out[row * 5 + 4] = tint * lift;
    }

    out[18] = 1;
    return true;
}

/** Exposure, contrast, saturation and a tint. Uniforms: `uExposure`, `uContrast`, `uSaturation`, `uTint`. */
export function colorGrading(options: ColorGradingOptions = {}): Effect<ColorGradingUniforms> {
    const pass: EffectPass = {
        scale: 1,
        fragment: `${COLOR_HELPERS}
vec4 effect(vec2 uv) {
    vec4 c = texture(uScene, uv);
    vec3 rgb = straight(c) * uExposure;
    rgb = (rgb - 0.5) * uContrast + 0.5;
    rgb = mix(vec3(luma(rgb)), rgb, uSaturation) * uTint;
    return vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`,
    };
    const uniforms: ColorGradingUniforms = {
        uExposure: options.exposure ?? 1,
        uContrast: options.contrast ?? 1,
        uSaturation: options.saturation ?? 1,
        uTint: [...(options.tint ?? [1, 1, 1])],
    };

    return new Effect([pass], uniforms, {}, { name: "colorGrading", color: gradingMatrix });
}

export interface ChromaticAberrationOptions {
    /** Shift of the red and blue channels at the edge of the screen, in pixels. Default 3. */
    amount?: number;
}

/** The uniforms of {@link chromaticAberration}. */
export interface ChromaticAberrationUniforms {
    uAmount: number;
}

/** Splits the colors toward the edges, like a cheap lens. Uniform: `uAmount`. Whole screen only. */
export function chromaticAberration(options: ChromaticAberrationOptions = {}): Effect<ChromaticAberrationUniforms> {
    const pass: EffectPass = {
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
    };

    return new Effect([pass], { uAmount: options.amount ?? 3 }, {}, { name: "chromaticAberration", scope: "screen" });
}

export interface PixelateOptions {
    /** Side of a block, in pixels of the canvas. Default 4. */
    size?: number;
}

/** The uniforms of {@link pixelate}. */
export interface PixelateUniforms {
    uSize: number;
}

/**
 * Shows the image as big square pixels. Uniform: `uSize`. The blocks are aligned on the canvas: on an object, they
 * stay where they are when it moves, and match the ones of its neighbours.
 */
export function pixelate(options: PixelateOptions = {}): Effect<PixelateUniforms> {
    const pass: EffectPass = {
        scale: 1,
        fragment: `
vec4 effect(vec2 uv) {
    vec2 pixel = uOrigin + uv * uResolution;
    vec2 block = (floor(pixel / uSize) + 0.5) * uSize - uOrigin;
    return texelFetch(uScene, ivec2(clamp(block, vec2(0.0), uResolution - 1.0)), 0);
}`,
    };

    return new Effect([pass], { uSize: Math.max(1, options.size ?? 4) }, {}, { name: "pixelate" });
}

export interface CrtOptions {
    /** Darkness of the lines, from 0 to 1. Default 0.3. */
    scanlines?: number;
    /** Bulge of the screen, from 0 (flat) to about 0.3. Default 0.12. */
    curvature?: number;
    /** Height of a scanline, in pixels of the canvas. Default 3. */
    lineHeight?: number;
}

/** The uniforms of {@link crt}. */
export interface CrtUniforms {
    uScanlines: number;
    uCurvature: number;
    uLineHeight: number;
}

/**
 * An old screen: curved glass, scanlines, a mask of red, green and blue dots and a vignette. Uniforms: `uScanlines`,
 * `uCurvature`, `uLineHeight`. Whole screen only.
 */
export function crt(options: CrtOptions = {}): Effect<CrtUniforms> {
    const pass: EffectPass = {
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
    };
    const uniforms: CrtUniforms = {
        uScanlines: options.scanlines ?? 0.3,
        uCurvature: options.curvature ?? 0.12,
        uLineHeight: options.lineHeight ?? 3,
    };

    return new Effect([pass], uniforms, {}, { name: "crt", scope: "screen" });
}
