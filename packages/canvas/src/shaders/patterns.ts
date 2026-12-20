/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Patterns and noises of `@noxfly/canvas/shaders`: paints with few operations, laid in world space by default (the
 * pattern goes on from a shape to the next) or over each shape (`space: "uv"`).
 */
import type { Color } from "../core/color/color";
import { Shader } from "../render/shader";
import { FBM, glsl, PALETTE, VALUE_NOISE } from "./glsl";
import { type ColorInput, colorOf, colorUniform, enroll, mixOf, type PatternSpace, pointOf } from "./options";

/** What every pattern takes. */
export interface PatternOptions {
    /** `"world"` (default): the pattern goes on from a shape to the next. `"uv"`: it is stretched over each shape. */
    space?: PatternSpace;
    /** The color painted with Canvas2D, or when the shader cannot run. Default: given by each entry. */
    fallback?: Color | string;
}

/** The color of `index` of a list, or `fallback`, as a `vec3` uniform. */
function colorAt(colors: readonly ColorInput[] | undefined, index: number, fallback: ColorInput): number[] {
    return colorUniform(colors?.[index] ?? fallback);
}

// ── noiseField ───────────────────────────────────────────────────────────

export interface NoiseFieldOptions extends PatternOptions {
    /**
     * The noise: `"value"` (smooth blobs), `"fbm"` (clouds, default), `"ridged"` (sharp crests), `"warp"` (marble:
     * fbm of a point moved by fbm, the heaviest). Fixed when created.
     */
    kind?: "value" | "fbm" | "ridged" | "warp";
    /** The two colors the noise goes between. Default deep blue and sky blue. */
    colors?: readonly [ColorInput, ColorInput];
    /** Size of a cell of the noise: world units, or a share of the shape with `space: "uv"`. Default 120 (0.25). */
    scale?: number;
    /** Speed of the drift: 0 freezes it. Default 1. */
    speed?: number;
    /** Another seed, another noise: two instances do not look the same. Default 0. */
    seed?: number;
}

/** The uniforms of {@link noiseField}. */
export interface NoiseFieldUniforms {
    /** The color where the noise is 0, `[r, g, b]` from 0 to 1. */
    uColorA: number[];
    /** The color where the noise is 1. */
    uColorB: number[];
    uScale: number;
    uSpeed: number;
    uSeed: number;
}

const NOISES: Readonly<Record<string, string>> = {
    value: "valueNoise(vec3(p, t * 0.4))",
    fbm: "smoothstep(0.2, 0.8, fbm(p + vec2(t * 0.12, -t * 0.08)))",
    ridged: "ridged(p + vec2(t * 0.1, 0.0))",
    warp: "smoothstep(0.2, 0.8, warp(p * 0.6 + vec2(t * 0.04, 0.0)))",
};

/**
 * An animated noise between two colors: `g.fill(noiseField({ kind: "warp" }))`. Uniforms: `uColorA`, `uColorB`,
 * `uScale`, `uSpeed`, `uSeed`. Fallback: the first color. Cost: light (`value`) to medium (`warp`).
 */
export function noiseField(options: NoiseFieldOptions = {}): Shader<NoiseFieldUniforms> {
    enroll("shaders/noiseField", noiseField);
    const kind = options.kind ?? "fbm";
    const space = options.space ?? "world";
    const chunk = kind === "value" ? VALUE_NOISE : FBM;
    const uniforms: NoiseFieldUniforms = {
        uColorA: colorAt(options.colors, 0, "#10162f"),
        uColorB: colorAt(options.colors, 1, "#5ec8ff"),
        uScale: options.scale ?? (space === "uv" ? 0.25 : 120),
        uSpeed: options.speed ?? 1,
        uSeed: options.seed ?? 0,
    };
    const fragment = glsl(
        chunk,
        `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = ${pointOf(space)} / uScale + uSeed * vec2(31.7, 17.3);
    float t = uTime * uSpeed;
    float v = ${NOISES[kind] ?? NOISES.fbm};
    return vec4(mix(uColorA, uColorB, v), 1.0);
}`,
    );
    const fallback = options.fallback ?? colorOf(uniforms.uColorA);

    return new Shader<NoiseFieldUniforms>({ name: "shaders/noiseField", fragment, uniforms, fallback });
}

// ── flowGradient ─────────────────────────────────────────────────────────

export interface FlowGradientOptions extends PatternOptions {
    /** From 2 to 4 colors the gradient goes through, then back to the first. Default coral, gold, sky blue. */
    colors?: readonly ColorInput[];
    /**
     * Instead of `colors`: a cosine palette `a + b · cos(2π (c · t + d))`, each an `[r, g, b]`. Its four vectors
     * are then `uColorA` to `uColorD`. Fixed when created.
     */
    palette?: {
        readonly a: readonly number[];
        readonly b: readonly number[];
        readonly c: readonly number[];
        readonly d: readonly number[];
    };
    /** Direction the colors flow along, in radians. Default 0 (along X). */
    angle?: number;
    /** Length of a whole cycle of the colors: world units, or a share of the shape with `space: "uv"`. Default 600 (1). */
    scale?: number;
    /** Speed of the flow: 1 makes a cycle every 10 seconds, 0 freezes it. Default 1. */
    speed?: number;
}

/** The uniforms of {@link flowGradient}. */
export interface FlowGradientUniforms {
    /** The colors, `[r, g, b]` from 0 to 1, or the vectors `a` to `d` of the palette. */
    uColorA: number[];
    uColorB: number[];
    uColorC: number[];
    uColorD: number[];
    uAngle: number;
    uScale: number;
    uSpeed: number;
}

/**
 * A gradient that flows: `g.fill(flowGradient({ colors: ["#ff5e7e", "#5ec8ff"] }))`. Uniforms: `uColorA` to
 * `uColorD`, `uAngle`, `uScale`, `uSpeed`. Fallback: the first color. Cost: light.
 */
export function flowGradient(options: FlowGradientOptions = {}): Shader<FlowGradientUniforms> {
    enroll("shaders/flowGradient", flowGradient);
    const space = options.space ?? "world";
    const palette = options.palette;
    const colors = options.colors ?? ["#ff5e7e", "#ffb86b", "#5ec8ff"];
    const count = Math.min(4, Math.max(2, colors.length));
    const vectors = palette ? [palette.a, palette.b, palette.c, palette.d].map(colorUniform) : [];
    const [a, b, c, d] = palette
        ? vectors
        : [0, 1, 2, 3].map((index: number): number[] => colorAt(colors, index, "#fff"));
    const uniforms: FlowGradientUniforms = {
        uColorA: a ?? [1, 1, 1],
        uColorB: b ?? [1, 1, 1],
        uColorC: c ?? [1, 1, 1],
        uColorD: d ?? [1, 1, 1],
        uAngle: options.angle ?? 0,
        uScale: options.scale ?? (space === "uv" ? 1 : 600),
        uSpeed: options.speed ?? 1,
    };
    // the colors one after the other, smoothly, back to the first
    const cycle = `vec3 flowColor(int i) {
    int k = i % ${count};
    return k == 0 ? uColorA : (k == 1 ? uColorB : (k == 2 ? uColorC : uColorD));
}

vec3 flow(float t) {
    float x = fract(t) * ${count}.0;
    int i = int(x);
    return mix(flowColor(i), flowColor(i + 1), smoothstep(0.0, 1.0, fract(x)));
}`;
    const flow = palette
        ? `${PALETTE}\nvec3 flow(float t) {\n    return palette(t, uColorA, uColorB, uColorC, uColorD);\n}`
        : cycle;
    const fragment = glsl(
        flow,
        `vec4 paint(vec2 uv, vec2 world) {
    vec2 direction = vec2(cos(uAngle), sin(uAngle));
    float t = dot(${pointOf(space)}, direction) / uScale - uTime * uSpeed * 0.1;
    return vec4(clamp(flow(t), 0.0, 1.0), 1.0);
}`,
    );
    const first = palette
        ? uniforms.uColorA.map((base: number, i: number): number => {
              const amplitude = uniforms.uColorB[i] ?? 0;
              const phase = uniforms.uColorD[i] ?? 0;
              return base + amplitude * Math.cos(2 * Math.PI * phase);
          })
        : uniforms.uColorA;
    const fallback = options.fallback ?? colorOf(first);

    return new Shader<FlowGradientUniforms>({ name: "shaders/flowGradient", fragment, uniforms, fallback });
}

// ── stripes ──────────────────────────────────────────────────────────────

export interface StripesOptions extends PatternOptions {
    /** The two colors of the stripes. Default gold and pink. */
    colors?: readonly [ColorInput, ColorInput];
    /** Width of a stripe: world units, or a share of the shape with `space: "uv"`. Default 12 (0.1). */
    width?: number;
    /** Direction across the stripes, in radians. Default π / 4. */
    angle?: number;
    /** Speed the stripes slide at, in the units of `width` per second. Default 0 (still). */
    speed?: number;
}

/** The uniforms of {@link stripes}. */
export interface StripesUniforms {
    uColorA: number[];
    uColorB: number[];
    uWidth: number;
    uAngle: number;
    uSpeed: number;
}

/**
 * Stripes with smooth edges at any zoom: `g.fill(stripes({ width: 8 }))`. Uniforms: `uColorA`, `uColorB`, `uWidth`,
 * `uAngle`, `uSpeed`. Fallback: the two colors mixed. Cost: light.
 */
export function stripes(options: StripesOptions = {}): Shader<StripesUniforms> {
    enroll("shaders/stripes", stripes);
    const space = options.space ?? "world";
    const uniforms: StripesUniforms = {
        uColorA: colorAt(options.colors, 0, "#f0c05a"),
        uColorB: colorAt(options.colors, 1, "#e63a73"),
        uWidth: options.width ?? (space === "uv" ? 0.1 : 12),
        uAngle: options.angle ?? Math.PI / 4,
        uSpeed: options.speed ?? 0,
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    vec2 direction = vec2(cos(uAngle), sin(uAngle));
    float x = (dot(${pointOf(space)}, direction) - uTime * uSpeed) / (2.0 * uWidth);
    // a triangle wave: its edges are smoothed over one pixel, whatever the zoom
    float wave = abs(fract(x) - 0.5) * 2.0;
    float band = clamp((wave - 0.5) / max(fwidth(wave), 1e-6) + 0.5, 0.0, 1.0);
    return vec4(mix(uColorA, uColorB, band), 1.0);
}`;
    const fallback = options.fallback ?? mixOf(uniforms.uColorA, uniforms.uColorB);

    return new Shader<StripesUniforms>({ name: "shaders/stripes", fragment, uniforms, fallback });
}

// ── checker ──────────────────────────────────────────────────────────────

export interface CheckerOptions extends PatternOptions {
    /** The two colors of the squares. Default slate and pale grey. */
    colors?: readonly [ColorInput, ColorInput];
    /** Side of a square: world units, or a share of the shape with `space: "uv"`. Default 20 (0.125). */
    size?: number;
}

/** The uniforms of {@link checker}. */
export interface CheckerUniforms {
    uColorA: number[];
    uColorB: number[];
    uSize: number;
}

/**
 * A checkerboard, filtered so that it does not shimmer when it gets small: `g.fill(checker({ size: 16 }))`.
 * Uniforms: `uColorA`, `uColorB`, `uSize`. Fallback: the two colors mixed. Cost: light.
 */
export function checker(options: CheckerOptions = {}): Shader<CheckerUniforms> {
    enroll("shaders/checker", checker);
    const space = options.space ?? "world";
    const uniforms: CheckerUniforms = {
        uColorA: colorAt(options.colors, 0, "#2a2f3a"),
        uColorB: colorAt(options.colors, 1, "#d8dee9"),
        uSize: options.size ?? (space === "uv" ? 0.125 : 20),
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = ${pointOf(space)} / uSize;
    // the checker averaged over the pixel (box filter): no moire
    vec2 w = fwidth(p) + 1e-4;
    vec2 i = 2.0 * (abs(fract((p - 0.5 * w) * 0.5) - 0.5) - abs(fract((p + 0.5 * w) * 0.5) - 0.5)) / w;
    return vec4(mix(uColorA, uColorB, 0.5 - 0.5 * i.x * i.y), 1.0);
}`;
    const fallback = options.fallback ?? mixOf(uniforms.uColorA, uniforms.uColorB);

    return new Shader<CheckerUniforms>({ name: "shaders/checker", fragment, uniforms, fallback });
}

// ── dots ─────────────────────────────────────────────────────────────────

export interface DotsOptions extends PatternOptions {
    /** The color of the dots, then of the background. Default gold on night blue. */
    colors?: readonly [ColorInput, ColorInput];
    /** Distance between two dots: world units, or a share of the shape with `space: "uv"`. Default 24 (0.1). */
    spacing?: number;
    /** Radius of a dot, in the same units. Default 6 (0.03). */
    radius?: number;
}

/** The uniforms of {@link dots}. */
export interface DotsUniforms {
    /** The color of the dots. */
    uColorA: number[];
    /** The color of the background. */
    uColorB: number[];
    uSpacing: number;
    uRadius: number;
}

/**
 * Polka dots with smooth edges: `g.fill(dots({ spacing: 20, radius: 4 }))`. Uniforms: `uColorA` (dots), `uColorB`
 * (background), `uSpacing`, `uRadius`. Fallback: the background. Cost: light.
 */
export function dots(options: DotsOptions = {}): Shader<DotsUniforms> {
    enroll("shaders/dots", dots);
    const space = options.space ?? "world";
    const uniforms: DotsUniforms = {
        uColorA: colorAt(options.colors, 0, "#ffd166"),
        uColorB: colorAt(options.colors, 1, "#1d2333"),
        uSpacing: options.spacing ?? (space === "uv" ? 0.1 : 24),
        uRadius: options.radius ?? (space === "uv" ? 0.03 : 6),
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    vec2 cell = (fract(${pointOf(space)} / uSpacing) - 0.5) * uSpacing;
    float d = length(cell) - uRadius;
    float inside = clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0);
    return vec4(mix(uColorB, uColorA, inside), 1.0);
}`;
    const fallback = options.fallback ?? colorOf(uniforms.uColorB);

    return new Shader<DotsUniforms>({ name: "shaders/dots", fragment, uniforms, fallback });
}

// ── grid ─────────────────────────────────────────────────────────────────

export interface GridOptions extends PatternOptions {
    /** The color of the lines. Default steel blue. */
    color?: ColorInput;
    /** The color between the lines. Default night blue. */
    background?: ColorInput;
    /** Distance between two lines: world units, or a share of the shape with `space: "uv"`. Default 40 (0.1). */
    spacing?: number;
    /** Width of a line, in the same units; thinner than a pixel, it fades instead. Default 1 (0.005). */
    width?: number;
}

/** The uniforms of {@link grid}. */
export interface GridUniforms {
    uColor: number[];
    uBackground: number[];
    uSpacing: number;
    uWidth: number;
}

/**
 * A grid of lines, smooth at any zoom (a floor, a sheet of graph paper): `g.fill(grid({ spacing: 32 }))`. Uniforms:
 * `uColor`, `uBackground`, `uSpacing`, `uWidth`. Fallback: the background. Cost: light.
 */
export function grid(options: GridOptions = {}): Shader<GridUniforms> {
    enroll("shaders/grid", grid);
    const space = options.space ?? "world";
    const uniforms: GridUniforms = {
        uColor: colorUniform(options.color ?? "#3a4a66"),
        uBackground: colorUniform(options.background ?? "#0f1420"),
        uSpacing: options.spacing ?? (space === "uv" ? 0.1 : 40),
        uWidth: options.width ?? (space === "uv" ? 0.005 : 1),
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    vec2 p = ${pointOf(space)};
    // distance to the nearest line on each axis, and the size of a pixel there
    vec2 away = abs(fract(p / uSpacing + 0.5) - 0.5) * uSpacing;
    vec2 pixel = max(fwidth(p), vec2(1e-6));
    vec2 width = max(vec2(uWidth), pixel);
    vec2 on = clamp((0.5 * width - away) / pixel + 0.5, 0.0, 1.0) * min(vec2(uWidth) / pixel, vec2(1.0));
    return vec4(mix(uBackground, uColor, max(on.x, on.y)), 1.0);
}`;
    const fallback = options.fallback ?? colorOf(uniforms.uBackground);

    return new Shader<GridUniforms>({ name: "shaders/grid", fragment, uniforms, fallback });
}

// ── radialGlow ───────────────────────────────────────────────────────────

export interface RadialGlowOptions {
    /** The color of the glow. Default warm white. */
    color?: ColorInput;
    /** How fast it fades from the center to the edge: 1 is linear, more is a smaller core. Default 2. */
    falloff?: number;
    /** The color painted with Canvas2D. Default the color at 50 %. */
    fallback?: Color | string;
}

/** The uniforms of {@link radialGlow}. */
export interface RadialGlowUniforms {
    uColor: number[];
    uFalloff: number;
}

/**
 * A soft disc of light over the shape, transparent at its edge (a spark, a particle, a lamp): draw it on a circle or
 * a square, `g.fill(radialGlow()).circle(x, y, 30)`, with an additive blend mode for light. Uniforms: `uColor`,
 * `uFalloff`. Fallback: the color at 50 %. Cost: light.
 */
export function radialGlow(options: RadialGlowOptions = {}): Shader<RadialGlowUniforms> {
    enroll("shaders/radialGlow", radialGlow);
    const uniforms: RadialGlowUniforms = {
        uColor: colorUniform(options.color ?? "#ffd27a"),
        uFalloff: options.falloff ?? 2,
    };
    const fragment = `vec4 paint(vec2 uv, vec2 world) {
    float d = length(uv - 0.5) * 2.0;
    float light = pow(clamp(1.0 - d, 0.0, 1.0), uFalloff);
    // the core goes white
    return vec4(mix(uColor, vec3(1.0), light * light * 0.6), light);
}`;
    const fallback = options.fallback ?? colorOf(uniforms.uColor, 0.5);

    return new Shader<RadialGlowUniforms>({ name: "shaders/radialGlow", fragment, uniforms, fallback });
}
