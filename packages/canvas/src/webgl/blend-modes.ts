/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * The blend modes a blend function cannot do: they read the color of the backdrop in a way the GPU blending does not
 * (W3C *Compositing and Blending Level 1*). WebGL2 draws them into a layer, copies the backdrop under it, and blends
 * both in the last pass of the layer. @internal
 */

/** The advanced modes, in the order of their code (1 for the first). */
const ADVANCED: readonly GlobalCompositeOperation[] = [
    "overlay",
    "hard-light",
    "soft-light",
    "color-dodge",
    "color-burn",
    "difference",
    "hue",
    "saturation",
    "color",
    "luminosity",
];

/** The code of an advanced mode (1 to 10), or 0 for one the GPU blending does. */
export function advancedMode(mode: GlobalCompositeOperation): number {
    return ADVANCED.indexOf(mode) + 1;
}

/** `B(cb, cs)` of each mode, the colors not multiplied by their alpha. */
const FORMULAS: readonly string[] = [
    "hardLight(s, b)",
    "hardLight(b, s)",
    "softLight(b, s)",
    "colorDodge(b, s)",
    "colorBurn(b, s)",
    "abs(b - s)",
    "setLum(setSat(s, sat(b)), lum(b))",
    "setLum(setSat(b, sat(s)), lum(b))",
    "setLum(s, lum(b))",
    "setLum(b, lum(s))",
];

const SEPARABLE = `
vec3 hardLight(vec3 b, vec3 s) {
    vec3 low = b * 2.0 * s;
    vec3 high = b + (2.0 * s - 1.0) - b * (2.0 * s - 1.0);
    return mix(low, high, step(0.5, s));
}

vec3 softLight(vec3 b, vec3 s) {
    vec3 d = mix(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25)));
    vec3 low = b - (1.0 - 2.0 * s) * b * (1.0 - b);
    vec3 high = b + (2.0 * s - 1.0) * (d - b);
    return mix(low, high, step(0.5, s));
}

vec3 colorDodge(vec3 b, vec3 s) {
    vec3 dodged = min(vec3(1.0), b / max(1.0 - s, vec3(1e-5)));
    return mix(dodged, vec3(0.0), step(b, vec3(0.0)));
}

vec3 colorBurn(vec3 b, vec3 s) {
    vec3 burnt = 1.0 - min(vec3(1.0), (1.0 - b) / max(s, vec3(1e-5)));
    return mix(burnt, vec3(1.0), step(vec3(1.0), b));
}
`;

const NON_SEPARABLE = `
float lum(vec3 c) {
    return dot(c, vec3(0.3, 0.59, 0.11));
}

vec3 clipColor(vec3 c) {
    float l = lum(c);
    float n = min(c.r, min(c.g, c.b));
    float x = max(c.r, max(c.g, c.b));
    vec3 clipped = n < 0.0 ? l + (c - l) * l / max(l - n, 1e-5) : c;
    return x > 1.0 ? l + (clipped - l) * (1.0 - l) / max(x - l, 1e-5) : clipped;
}

vec3 setLum(vec3 c, float l) {
    return clipColor(c + (l - lum(c)));
}

float sat(vec3 c) {
    return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
}

vec3 setSat(vec3 c, float s) {
    float n = min(c.r, min(c.g, c.b));
    float x = max(c.r, max(c.g, c.b));
    return x > n ? (c - n) * s / (x - n) : vec3(0.0);
}
`;

/**
 * GLSL of `blendBackdrop(src)`: the premultiplied color of the layer blended with the copy of the backdrop under it,
 * as the blend function `ONE, ONE_MINUS_SRC_ALPHA` takes it (`cs·(1 − αb) + αs·αb·B(Cb, Cs)`, and `αs`): the blending
 * of the GPU adds `cb·(1 − αs)`, which gives the formula of the specification. `uBackdropOrigin` is where the copy
 * starts in the framebuffer drawn into.
 */
export function blendGlsl(code: number): string {
    const formula = FORMULAS[code - 1] ?? "s";
    const helpers = code >= 7 ? NON_SEPARABLE : SEPARABLE;

    return `
uniform sampler2D uBackdrop;
uniform vec2 uBackdropOrigin;
${helpers}
vec4 blendBackdrop(vec4 src) {
    vec4 dst = texelFetch(uBackdrop, ivec2(gl_FragCoord.xy - uBackdropOrigin), 0);
    vec3 s = src.a > 1e-5 ? src.rgb / src.a : vec3(0.0);
    vec3 b = dst.a > 1e-5 ? dst.rgb / dst.a : vec3(0.0);
    vec3 mixed = clamp(${formula}, 0.0, 1.0);
    return vec4(src.rgb * (1.0 - dst.a) + src.a * dst.a * mixed, src.a);
}
`;
}
