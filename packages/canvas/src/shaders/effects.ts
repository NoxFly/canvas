/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Effects of `@noxfly/canvas/shaders`: looks for the whole screen (`webgl({ effects: [vhs()] })`) that are also
 * filters of one object (they have the shape of a `FilterSource`), except `fog` and `vhs`, which only make sense on
 * the whole screen. Their patterns (big pixels, dots, bands, grain) are computed on `uOrigin + uv * uResolution`,
 * the pixel of the canvas: they stay put when a filtered object moves, and match from an object to the next. Each
 * one keeps the alpha it reads. Sizes are in pixels of the canvas, as for the effects of `@noxfly/canvas/webgl`.
 */
import type { FilterContext, FilterMargin } from "../render/filter";
import { COLOR_HELPERS, Effect, type EffectPass } from "../webgl/effect";
import { FBM, glsl, HASH, VALUE_NOISE } from "./glsl";
import { type ColorInput, colorAt, colorUniform, enroll } from "./options";

/**
 * The thresholds of an ordered dithering (Bayer) of `size` × `size`, row by row, from -0.5 to 0.5, as a GLSL constant
 * `BAYER`. Each size is the one before it, four times, shifted.
 */
function bayerOf(size: 2 | 4 | 8): string {
    let matrix = [0];
    let side = 1;

    while (side < size) {
        const next = new Array<number>(side * side * 4);
        const wide = side * 2;

        for (let y = 0; y < side; y++) {
            for (let x = 0; x < side; x++) {
                const value = (matrix[y * side + x] ?? 0) * 4;
                next[y * wide + x] = value;
                next[y * wide + x + side] = value + 2;
                next[(y + side) * wide + x] = value + 3;
                next[(y + side) * wide + x + side] = value + 1;
            }
        }

        matrix = next;
        side = wide;
    }

    const count = size * size;
    const thresholds = matrix.map((value: number): string => ((value + 0.5) / count - 0.5).toFixed(6));
    return `const int BAYER_SIZE = ${size};
const float BAYER[${count}] = float[${count}](${thresholds.join(", ")});

// the threshold of a cell of the screen, from -0.5 to 0.5
float bayer(vec2 cell) {
    ivec2 at = ivec2(mod(cell, float(BAYER_SIZE)));
    return BAYER[at.x + at.y * BAYER_SIZE];
}`;
}

/**
 * Reads the block of `uSize` pixels of the canvas that holds `uv`, at its center: `cell` is its place on the screen.
 * The blocks are aligned on the canvas, not on the filtered image.
 */
const BLOCK = `vec4 blockAt(vec2 uv, out vec2 cell) {
    float size = max(uSize, 1.0);
    vec2 pixel = uOrigin + uv * uResolution;
    cell = floor(pixel / size);
    vec2 center = (cell + 0.5) * size - uOrigin;
    return texture(uScene, center / uResolution);
}`;

/** One pass at the size of the image. */
function passOf(fragment: string): EffectPass {
    return { fragment, scale: 1 };
}

// ── sobel ────────────────────────────────────────────────────────────────

export interface SobelOptions {
    /**
     * The color of the edges, or `"neon"`: a rainbow that drifts across the screen (`uColor` then tints it, white by
     * default). Fixed when created for `"neon"`. Default white.
     */
    color?: ColorInput | "neon";
    /** How much a change of brightness makes an edge. Default 2.4. */
    strength?: number;
    /** The share of the image kept under the edges: 0 is black, 1 the whole image. Default 0.15. */
    keep?: number;
}

/** The uniforms of {@link sobel}. */
export interface SobelUniforms {
    /** The color of the edges (the tint of the neon), `[r, g, b]` from 0 to 1. */
    uColor: number[];
    uStrength: number;
    uKeep: number;
}

/**
 * Draws the edges of what is on screen (a Sobel filter of the brightness), over a dimmed image:
 * `webgl({ effects: [sobel({ color: "neon" })] })`. Uniforms: `uColor`, `uStrength`, `uKeep`. On an object, the
 * edges reach one pixel out of it (its outline too). Cost: light (nine reads).
 */
export function sobel(options: SobelOptions = {}): Effect<SobelUniforms> {
    enroll("shaders/sobel", sobel);
    const neon = options.color === "neon";
    const color = options.color === undefined || neon ? "#ffffff" : options.color;
    const uniforms: SobelUniforms = {
        uColor: colorUniform(color),
        uStrength: options.strength ?? 2.4,
        uKeep: options.keep ?? 0.15,
    };
    // the hue follows the place on the screen, in CSS pixels: the same from an object to the next
    const line = neon
        ? `vec2 place = (uOrigin + uv * uResolution) / (900.0 * uPixelRatio);
    vec3 line = (0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + place.y * 0.7 + place.x * 0.3 + uTime * 0.08))) * uColor;`
        : "vec3 line = uColor;";
    const fragment = glsl(
        COLOR_HELPERS,
        `// the brightness of a pixel, raised to show the dark edges; an edge of the alpha is an edge too
float edgeLuma(vec2 at) {
    vec4 c = texture(uScene, at);
    return dot(pow(c.rgb, vec3(0.6)), vec3(0.3, 0.55, 0.15)) * 0.8 + c.a * 0.2;
}

vec4 effect(vec2 uv) {
    // one CSS pixel away: the edges have the same width on every screen
    vec2 d = uTexel * uPixelRatio;
    float tl = edgeLuma(uv + vec2(-d.x, d.y));
    float t = edgeLuma(uv + vec2(0.0, d.y));
    float tr = edgeLuma(uv + vec2(d.x, d.y));
    float l = edgeLuma(uv + vec2(-d.x, 0.0));
    float r = edgeLuma(uv + vec2(d.x, 0.0));
    float bl = edgeLuma(uv + vec2(-d.x, -d.y));
    float b = edgeLuma(uv + vec2(0.0, -d.y));
    float br = edgeLuma(uv + vec2(d.x, -d.y));
    float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
    float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
    float edge = clamp(length(vec2(gx, gy)) * uStrength, 0.0, 1.0);
    ${line}
    vec4 c = texture(uScene, uv);
    float alpha = max(c.a, edge);
    vec3 rgb = c.rgb * uKeep + line * edge;
    return vec4(clamp(rgb, 0.0, alpha), alpha);
}`,
    );

    return new Effect<SobelUniforms>(
        [passOf(fragment)],
        uniforms,
        {},
        { name: "shaders/sobel", margin: (): number => 1 },
    );
}

// ── fog ──────────────────────────────────────────────────────────────────

export interface FogOptions {
    /** The color of the mist; its banks go from a little darker to a little lighter. Default pale blue grey. */
    color?: ColorInput;
    /** How thick the fog is, from 0 (none) to 1. Default 0.7. */
    density?: number;
    /** How high it rises, as a share of the screen from its bottom: thick below, thin above. Default 1. */
    height?: number;
    /** Size of a bank, in pixels of the canvas. Default 260. */
    scale?: number;
    /** Speed of the drift: 0 freezes it. Default 1. */
    speed?: number;
}

/** The uniforms of {@link fog}. */
export interface FogUniforms {
    uColor: number[];
    uDensity: number;
    uHeight: number;
    uScale: number;
    uSpeed: number;
}

/**
 * Banks of fog that drift, thicker toward the bottom of the screen; what is in the fog loses its sharpness before
 * its color. Uniforms: `uColor`, `uDensity`, `uHeight`, `uScale`, `uSpeed`. Whole screen only. Cost: medium (two
 * fbm of five octaves).
 */
export function fog(options: FogOptions = {}): Effect<FogUniforms> {
    enroll("shaders/fog", fog);
    const uniforms: FogUniforms = {
        uColor: colorUniform(options.color ?? "#c8d9e6"),
        uDensity: options.density ?? 0.7,
        uHeight: options.height ?? 1,
        uScale: options.scale ?? 260,
        uSpeed: options.speed ?? 1,
    };
    const fragment = glsl(
        FBM,
        `vec4 effect(vec2 uv) {
    vec2 p = (uOrigin + uv * uResolution) / uScale;
    float t = uTime * uSpeed * 0.05;
    float cloud = fbm(p + vec2(t * 2.5, -t));
    cloud = fbm(p * 1.6 - vec2(t * 1.8, 0.0) + cloud * 1.8);
    float low = clamp(1.0 - uv.y / max(uHeight, 1e-3), 0.0, 1.0);
    float density = clamp(cloud * (0.6 + low * 1.3) * 1.5, 0.0, 1.0);
    density = smoothstep(0.12, 0.9, density) * uDensity;
    // what is in the fog loses its sharpness before it loses its color
    vec2 spread = uTexel * (4.0 + density * 22.0);
    vec4 soft = (texture(uScene, uv + vec2(spread.x, 0.0))
        + texture(uScene, uv - vec2(spread.x, 0.0))
        + texture(uScene, uv + vec2(0.0, spread.y))
        + texture(uScene, uv - vec2(0.0, spread.y))) * 0.25;
    vec4 c = mix(texture(uScene, uv), soft, density * 0.85);
    vec3 mist = clamp(uColor * mix(0.65, 1.1, smoothstep(0.1, 0.9, cloud)), 0.0, 1.0);
    return mix(c, vec4(mist, 1.0), density * 0.8);
}`,
    );

    return new Effect<FogUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/fog", scope: "screen" });
}

// ── vhs ──────────────────────────────────────────────────────────────────

export interface VhsOptions {
    /** How often bands of the picture jump aside, with their colors split, from 0 to 1. Default 0.35. */
    glitch?: number;
    /** Strength of the grain, from 0 to 1. Default 0.5. */
    noise?: number;
    /** Speed of the glitches and of the grain: 0 freezes them. Default 1. */
    speed?: number;
}

/** The uniforms of {@link vhs}. */
export interface VhsUniforms {
    uGlitch: number;
    uNoise: number;
    uSpeed: number;
}

/**
 * An old video tape: bands that jump aside, colors split, a wavy picture, grain, scanlines and a bright bar that
 * rolls down. Uniforms: `uGlitch`, `uNoise`, `uSpeed`. Whole screen only. Cost: light.
 */
export function vhs(options: VhsOptions = {}): Effect<VhsUniforms> {
    enroll("shaders/vhs", vhs);
    const uniforms: VhsUniforms = {
        uGlitch: options.glitch ?? 0.35,
        uNoise: options.noise ?? 0.5,
        uSpeed: options.speed ?? 1,
    };
    const fragment = glsl(
        HASH,
        `vec4 effect(vec2 uv) {
    vec2 pixel = uOrigin + uv * uResolution;
    float css = max(uPixelRatio, 1e-3);
    float t = uTime * uSpeed;
    // bands of 12 CSS pixels, some of which jump aside for a moment
    float band = floor(pixel.y / (12.0 * css));
    float burst = step(1.0 - 0.6 * uGlitch, hash12(vec2(floor(t * 5.0), band)));
    float slide = (hash12(vec2(band, floor(t * 14.0))) - 0.5) * 0.16 * burst;
    float sway = sin(uv.y * 3.0 + t * 2.0) * 0.004 + sin(pixel.y / css * 0.37 + t * 30.0) * 0.0012;
    vec2 at = vec2(uv.x + slide + sway, uv.y);
    float split = 0.007 + 0.03 * burst;
    vec4 r = texture(uScene, at + vec2(split, 0.0));
    vec4 g = texture(uScene, at);
    vec4 b = texture(uScene, at - vec2(split, 0.0));
    float alpha = max(g.a, max(r.a, b.a));
    vec3 c = vec3(r.r, g.g, b.b);
    float grain = hash12(floor(pixel / (2.0 * css)) + floor(t * 24.0) * vec2(13.1, 7.7));
    c += (grain - 0.5) * 0.32 * uNoise * alpha;
    c *= 0.86 + 0.14 * sin(pixel.y / css * 1.4);
    c *= 1.0 + 0.35 * smoothstep(0.94, 1.0, fract(uv.y + t * 0.12));
    return vec4(clamp(c, 0.0, alpha), alpha);
}`,
    );

    return new Effect<VhsUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/vhs", scope: "screen" });
}

// ── gameBoy ──────────────────────────────────────────────────────────────

export interface GameBoyOptions {
    /** Side of a big pixel, in pixels of the canvas. Default 4. */
    size?: number;
    /** The four tints, from the darkest to the lightest. Default the greens of the first Game Boy. */
    palette?: readonly [ColorInput, ColorInput, ColorInput, ColorInput];
    /** Strength of the dithering between two tints, from 0 (flat bands) to 1. Default 1. */
    dither?: number;
}

/** The uniforms of {@link gameBoy}. */
export interface GameBoyUniforms {
    uSize: number;
    /** The darkest tint, `[r, g, b]` from 0 to 1. */
    uColorA: number[];
    uColorB: number[];
    uColorC: number[];
    /** The lightest tint. */
    uColorD: number[];
    uDither: number;
}

/**
 * The screen of an old handheld: four tints of green, an ordered dithering (Bayer 4 × 4) and big pixels.
 * Uniforms: `uSize`, `uColorA` to `uColorD`, `uDither`. Cost: light.
 */
export function gameBoy(options: GameBoyOptions = {}): Effect<GameBoyUniforms> {
    enroll("shaders/gameBoy", gameBoy);
    const palette = options.palette;
    const uniforms: GameBoyUniforms = {
        uSize: options.size ?? 4,
        uColorA: colorAt(palette, 0, "#0f380f"),
        uColorB: colorAt(palette, 1, "#306230"),
        uColorC: colorAt(palette, 2, "#8bac0f"),
        uColorD: colorAt(palette, 3, "#9bbc0f"),
        uDither: options.dither ?? 1,
    };
    const fragment = glsl(
        COLOR_HELPERS,
        bayerOf(4),
        BLOCK,
        `vec4 effect(vec2 uv) {
    vec2 cell;
    vec4 c = blockAt(uv, cell);
    float level = clamp(floor(luma(straight(c)) * 3.0 + 0.5 + bayer(cell) * uDither), 0.0, 3.0);
    vec3 color = mix(mix(mix(uColorA, uColorB, step(0.5, level)), uColorC, step(1.5, level)), uColorD, step(2.5, level));
    return vec4(color * c.a, c.a);
}`,
    );

    return new Effect<GameBoyUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/gameBoy" });
}

// ── dither ───────────────────────────────────────────────────────────────

export interface DitherOptions {
    /** The number of levels of each of red, green and blue (2: eight colors). Default 4. */
    levels?: number;
    /** The side of the matrix of thresholds: 2, 4 or 8 (finer patterns). Fixed when created. Default 4. */
    matrix?: 2 | 4 | 8;
    /** Side of a dot of the pattern, in pixels of the canvas. Default 2. */
    size?: number;
    /**
     * Instead of `levels`: the colors the image is made of, from the darkest to the lightest (2 to 16), picked by
     * brightness. Fixed when created (their number); their values are the `vec4` of `arrays.uPalette`.
     */
    palette?: readonly ColorInput[];
}

/** The uniforms of {@link dither}. */
export interface DitherUniforms {
    /** Levels of each channel; not read with a `palette`. */
    uLevels: number;
    uSize: number;
}

/**
 * An ordered dithering (Bayer): the image in a few levels of each channel, or in the colors of a palette, the steps
 * between them made of patterns of dots. Uniforms: `uLevels`, `uSize`. Cost: light.
 */
export function dither(options: DitherOptions = {}): Effect<DitherUniforms> {
    enroll("shaders/dither", dither);
    const uniforms: DitherUniforms = { uLevels: options.levels ?? 4, uSize: options.size ?? 2 };
    const colors = options.palette?.slice(0, 16) ?? [];
    const arrays: Record<string, Float32Array> = {};
    let pick = `float steps = max(floor(uLevels + 0.5), 2.0) - 1.0;
    vec3 rgb = floor(straight(c) * steps + 0.5 + bayer(cell)) / steps;`;

    if (colors.length >= 2) {
        const last = colors.length - 1;
        const values = colors.flatMap((color: ColorInput): number[] => [...colorUniform(color), 1]);
        arrays.uPalette = new Float32Array(values);
        pick = `float level = clamp(floor(luma(straight(c)) * ${last}.0 + 0.5 + bayer(cell)), 0.0, ${last}.0);
    vec3 rgb = uPalette[int(level)].rgb;`;
    }

    const fragment = glsl(
        COLOR_HELPERS,
        bayerOf(options.matrix ?? 4),
        BLOCK,
        `vec4 effect(vec2 uv) {
    vec2 cell;
    vec4 c = blockAt(uv, cell);
    ${pick}
    return vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`,
    );

    return new Effect<DitherUniforms>([passOf(fragment)], uniforms, arrays, { name: "shaders/dither" });
}

// ── halftone ─────────────────────────────────────────────────────────────

export interface HalftoneOptions {
    /** Distance between two dots, in pixels of the canvas. Default 8. */
    size?: number;
    /** Angle of the screen of dots, in radians; the black screen is at 45° more. Default 0. */
    angle?: number;
    /**
     * `"mono"` (default): dots of ink, larger where the image is dark. `"cmyk"`: four screens of cyan, magenta,
     * yellow and black dots, each at its own angle, as in print. Fixed when created.
     */
    mode?: "mono" | "cmyk";
    /** The color of the ink (the black of `"cmyk"`). Default almost black. */
    ink?: ColorInput;
    /** The color of the paper. Default off-white. */
    paper?: ColorInput;
}

/** The uniforms of {@link halftone}. */
export interface HalftoneUniforms {
    uSize: number;
    uAngle: number;
    uInk: number[];
    uPaper: number[];
}

/** How much of each ink a color takes: `vec4(cyan, magenta, yellow, black)`. */
const CMYK = `vec4 cmykOf(vec3 rgb) {
    float black = 1.0 - max(rgb.r, max(rgb.g, rgb.b));
    vec3 cmy = (1.0 - rgb - black) / max(1.0 - black, 1e-4);
    return vec4(cmy, black);
}`;

/**
 * How much the dot of the screen turned by `angle` covers `pixel` (pixels of the canvas), for the ink `mask` takes
 * out of `inksOf`: the dot is read at the center of its cell, its area is about the amount of ink (a little more
 * toward 1, where the dots must cover the corners of their cells).
 */
const SCREEN = `float screenDot(vec2 pixel, float angle, vec4 mask) {
    float size = max(uSize, 2.0);
    mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
    vec2 local = transpose(turn) * pixel;
    vec2 center = (floor(local / size) + 0.5) * size;
    vec4 c = texture(uScene, (turn * center - uOrigin) / uResolution);
    float amount = dot(inksOf(straight(c)), mask) * step(1e-4, c.a);
    amount = clamp(amount, 0.0, 1.0);
    float radius = sqrt(amount / 3.14159265) * (1.0 + 0.25 * amount * amount) * size;
    return clamp(radius - distance(local, center) + 0.5, 0.0, 1.0);
}`;

/**
 * A screen of printing dots: their size follows how dark the image is. `"mono"` prints one ink on paper, `"cmyk"`
 * four screens of colored dots. Uniforms: `uSize`, `uAngle`, `uInk`, `uPaper`. Cost: light (`"mono"`) to medium.
 */
export function halftone(options: HalftoneOptions = {}): Effect<HalftoneUniforms> {
    enroll("shaders/halftone", halftone);
    const cmyk = options.mode === "cmyk";
    const uniforms: HalftoneUniforms = {
        uSize: options.size ?? 8,
        uAngle: options.angle ?? 0,
        uInk: colorUniform(options.ink ?? "#1b1b22"),
        uPaper: colorUniform(options.paper ?? "#f4efe1"),
    };
    // the classic angles of print: cyan 15°, magenta 75°, yellow 0°, black 45°
    const inks = cmyk
        ? `${CMYK}

vec4 inksOf(vec3 rgb) {
    return cmykOf(rgb);
}`
        : `vec4 inksOf(vec3 rgb) {
    return vec4(0.0, 0.0, 0.0, 1.0 - luma(rgb));
}`;
    const print = cmyk
        ? `vec3 rgb = uPaper;
    rgb *= mix(vec3(1.0), vec3(0.0, 0.68, 0.94), screenDot(pixel, uAngle + 0.2618, vec4(1.0, 0.0, 0.0, 0.0)));
    rgb *= mix(vec3(1.0), vec3(0.93, 0.0, 0.55), screenDot(pixel, uAngle + 1.309, vec4(0.0, 1.0, 0.0, 0.0)));
    rgb *= mix(vec3(1.0), vec3(1.0, 0.95, 0.0), screenDot(pixel, uAngle, vec4(0.0, 0.0, 1.0, 0.0)));
    rgb *= mix(vec3(1.0), uInk, screenDot(pixel, uAngle + 0.7854, vec4(0.0, 0.0, 0.0, 1.0)));`
        : "vec3 rgb = mix(uPaper, uInk, screenDot(pixel, uAngle + 0.7854, vec4(0.0, 0.0, 0.0, 1.0)));";
    const fragment = glsl(
        COLOR_HELPERS,
        inks,
        SCREEN,
        `vec4 effect(vec2 uv) {
    vec2 pixel = uOrigin + uv * uResolution;
    ${print}
    float alpha = texture(uScene, uv).a;
    return vec4(rgb * alpha, alpha);
}`,
    );

    return new Effect<HalftoneUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/halftone" });
}

// ── kaleidoscope ─────────────────────────────────────────────────────────

export interface KaleidoscopeOptions {
    /** The number of sectors, each one a mirror of the same slice. Default 6. */
    segments?: number;
    /** Turn of the mirrors, in radians: animate it to make them spin. Default 0. */
    angle?: number;
    /** The center of the mirrors, from 0 to 1 across the filtered image (the screen). Default `[0.5, 0.5]`. */
    center?: readonly [number, number];
}

/** The uniforms of {@link kaleidoscope}. */
export interface KaleidoscopeUniforms {
    uSegments: number;
    uAngle: number;
    uCenter: number[];
}

/**
 * Mirrors around a center: the image is cut in sectors, each one a mirror of the same slice. Uniforms: `uSegments`,
 * `uAngle`, `uCenter`. Cost: light.
 */
export function kaleidoscope(options: KaleidoscopeOptions = {}): Effect<KaleidoscopeUniforms> {
    enroll("shaders/kaleidoscope", kaleidoscope);
    const uniforms: KaleidoscopeUniforms = {
        uSegments: options.segments ?? 6,
        uAngle: options.angle ?? 0,
        uCenter: [...(options.center ?? [0.5, 0.5])],
    };
    const fragment = `vec4 effect(vec2 uv) {
    // in pixels, so that the sectors are not squashed by the shape of the image
    vec2 center = uCenter * uResolution;
    vec2 p = uv * uResolution - center;
    float sector = 6.2831853 / max(floor(uSegments + 0.5), 1.0);
    float angle = mod(atan(p.y, p.x) - uAngle, sector);
    angle = min(angle, sector - angle) + uAngle;
    vec2 at = center + vec2(cos(angle), sin(angle)) * length(p);
    return texture(uScene, at / uResolution);
}`;

    return new Effect<KaleidoscopeUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/kaleidoscope" });
}

// ── heatHaze ─────────────────────────────────────────────────────────────

export interface HeatHazeOptions {
    /** How far the picture moves, in pixels of the canvas. Default 4. */
    strength?: number;
    /** Size of a ripple, in pixels of the canvas. Default 40. */
    scale?: number;
    /** Speed the air rises at: 0 freezes it. Default 1. */
    speed?: number;
}

/** The uniforms of {@link heatHaze}. */
export interface HeatHazeUniforms {
    uStrength: number;
    uScale: number;
    uSpeed: number;
}

/**
 * The air shimmers as over a fire or a hot road: the picture ripples, the ripples rising. Uniforms: `uStrength`,
 * `uScale`, `uSpeed`. On an object, it reaches `strength` pixels out of it. Cost: light.
 */
export function heatHaze(options: HeatHazeOptions = {}): Effect<HeatHazeUniforms> {
    enroll("shaders/heatHaze", heatHaze);
    const uniforms: HeatHazeUniforms = {
        uStrength: options.strength ?? 4,
        uScale: options.scale ?? 40,
        uSpeed: options.speed ?? 1,
    };
    const fragment = glsl(
        VALUE_NOISE,
        `vec4 effect(vec2 uv) {
    vec2 p = (uOrigin + uv * uResolution) / max(uScale, 1.0);
    float t = uTime * uSpeed;
    // the ripples are taller than wide, and go up
    vec3 q = vec3(p.x, p.y * 0.5 - t, t * 0.3);
    vec2 shift = vec2(valueNoise(q), valueNoise(q + vec3(17.0, 5.0, 9.0))) - 0.5;
    shift *= vec2(2.0, 1.0) * uStrength;
    return texture(uScene, uv + shift * uTexel);
}`,
    );
    const margin = (current: Readonly<HeatHazeUniforms>, context: FilterContext): number =>
        Math.abs(current.uStrength) / context.pixelRatio;

    return new Effect<HeatHazeUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/heatHaze", margin });
}

// ── motionBlur ───────────────────────────────────────────────────────────

export interface MotionBlurOptions {
    /**
     * How far each pixel is spread, on each side, in pixels of the canvas, `y` up: the move of the camera in a
     * frame, for instance. Default `[16, 0]`.
     */
    direction?: readonly [number, number];
    /** The number of reads along the direction: more is smoother and costs more. Fixed when created. Default 12. */
    samples?: number;
}

/** The uniforms of {@link motionBlur}. */
export interface MotionBlurUniforms {
    uDirection: number[];
}

/**
 * A blur along one direction, as of a fast move: each pixel is the mean of the image from `-direction` to
 * `direction` around it. Uniform: `uDirection`. On an object, it reaches as far out of it, on the sides it points
 * to. Cost: light to medium (`samples` reads).
 */
export function motionBlur(options: MotionBlurOptions = {}): Effect<MotionBlurUniforms> {
    enroll("shaders/motionBlur", motionBlur);
    const samples = Math.round(Math.min(64, Math.max(2, options.samples ?? 12)));
    const uniforms: MotionBlurUniforms = { uDirection: [...(options.direction ?? [16, 0])] };
    const fragment = `vec4 effect(vec2 uv) {
    vec2 reach = uDirection * uTexel;
    vec2 step = reach * ${(2 / (samples - 1)).toFixed(6)};
    vec2 at = uv - reach;
    vec4 sum = vec4(0.0);

    for (int i = 0; i < ${samples}; i++) {
        sum += texture(uScene, at);
        at += step;
    }

    return sum / ${samples}.0;
}`;

    const margin = (current: Readonly<MotionBlurUniforms>, context: FilterContext): FilterMargin => {
        const x = Math.abs(current.uDirection[0] ?? 0) / context.pixelRatio;
        const y = Math.abs(current.uDirection[1] ?? 0) / context.pixelRatio;
        return { left: x, right: x, top: y, bottom: y };
    };

    return new Effect<MotionBlurUniforms>([passOf(fragment)], uniforms, {}, { name: "shaders/motionBlur", margin });
}
