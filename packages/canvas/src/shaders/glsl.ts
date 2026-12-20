/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Chunks of GLSL ES 3.00 to put in shaders of your own: noise, distance functions, palettes, rotations, easings.
 * Each one is wrapped in `#ifndef NOX_<NAME>` guards and holds the chunks it needs, so that joining a chunk twice,
 * or with one of its dependencies, defines nothing twice. This module imports nothing: the renderer can take a
 * chunk without the catalogue.
 *
 * The hash functions are the "hash without sine" of Dave Hoskins (MIT): stable on mobile GPUs, unlike
 * `fract(sin(x) * 43758.5)`. The distance functions and the cosine palette are the formulas of Inigo Quilez (MIT),
 * written again.
 */

/** `hash11(float)`, `hash12(vec2)`, `hash13(vec3)` → float; `hash22(vec2)` → vec2; `hash33(vec3)` → vec3. All in [0, 1). */
export const HASH = `#ifndef NOX_HASH
#define NOX_HASH
float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
}
#endif
`;

/** `valueNoise(vec2)`, `valueNoise(vec3)`: smooth noise in [0, 1], one cell per unit. Includes `HASH`. */
export const VALUE_NOISE = `${HASH}#ifndef NOX_VALUE_NOISE
#define NOX_VALUE_NOISE
float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float valueNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float a = mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x);
    float b = mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x);
    float c = mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x);
    float d = mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x);
    return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}
#endif
`;

/**
 * `fbm(vec2)` (5 octaves), `fbm(vec2, int octaves)` (up to 12), `ridged(vec2)` (sharp crests), `warp(vec2)` (domain
 * warping: fbm of a point moved by fbm): all in [0, 1]. Includes `VALUE_NOISE`.
 */
export const FBM = `${VALUE_NOISE}#ifndef NOX_FBM
#define NOX_FBM
// each octave is turned, so that the grid of the noise does not show
const mat2 NOX_OCTAVE = mat2(1.6, 1.2, -1.2, 1.6);

float fbm(vec2 p, int octaves) {
    float sum = 0.0;
    float amplitude = 0.5;
    float total = 0.0;

    for (int i = 0; i < 12; i++) {
        if (i >= octaves) {
            break;
        }

        sum += amplitude * valueNoise(p);
        total += amplitude;
        p = NOX_OCTAVE * p;
        amplitude *= 0.5;
    }

    return sum / max(total, 1e-6);
}

float fbm(vec2 p) {
    return fbm(p, 5);
}

float ridged(vec2 p) {
    float sum = 0.0;
    float amplitude = 0.5;

    for (int i = 0; i < 5; i++) {
        float crest = 1.0 - abs(valueNoise(p) * 2.0 - 1.0);
        sum += amplitude * crest * crest;
        p = NOX_OCTAVE * p;
        amplitude *= 0.5;
    }

    return sum / 0.96875;
}

float warp(vec2 p) {
    vec2 q = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
    return fbm(p + 4.0 * q);
}
#endif
`;

/** `voronoi(vec2)` → `vec2(distance to the nearest point, id of its cell in [0, 1))`, one cell per unit. Includes `HASH`. */
export const VORONOI = `${HASH}#ifndef NOX_VORONOI
#define NOX_VORONOI
vec2 voronoi(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float nearest = 8.0;
    float id = 0.0;

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y));
            float d = length(g + hash22(cell + g) - f);

            if (d < nearest) {
                nearest = d;
                id = hash12(cell + g);
            }
        }
    }

    return vec2(nearest, id);
}
#endif
`;

/**
 * Signed distances (negative inside): `sdCircle(p, r)`, `sdBox(p, halfSize)`, `sdRoundBox(p, halfSize, r)`,
 * `sdSegment(p, a, b)`, `sdHexagon(p, r)`, `sdStar(p, r, points, m)` (`m` from 2 to `points`: the sharpness);
 * `opUnion(a, b)`, `opSmoothUnion(a, b, k)`, `opSubtract(a, b)` (a minus b); `fillAA(d)`: 1 inside, 0 outside,
 * an edge smoothed over one pixel.
 */
export const SDF = `#ifndef NOX_SDF
#define NOX_SDF
float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

float sdBox(vec2 p, vec2 halfSize) {
    vec2 d = abs(p) - halfSize;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdRoundBox(vec2 p, vec2 halfSize, float r) {
    vec2 q = abs(p) - halfSize + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}

float sdHexagon(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
}

float sdStar(vec2 p, float r, float points, float m) {
    float an = 3.141593 / points;
    float en = 3.141593 / m;
    vec2 acs = vec2(cos(an), sin(an));
    vec2 ecs = vec2(cos(en), sin(en));
    float bn = mod(atan(p.x, p.y), 2.0 * an) - an;
    p = length(p) * vec2(cos(bn), abs(sin(bn)));
    p -= r * acs;
    p += ecs * clamp(-dot(p, ecs), 0.0, r * acs.y / ecs.y);
    return length(p) * sign(p.x);
}

float opUnion(float a, float b) {
    return min(a, b);
}

float opSmoothUnion(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

float opSubtract(float a, float b) {
    return max(a, -b);
}

float fillAA(float d) {
    return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0);
}
#endif
`;

/**
 * `hexGrid(vec2)` → `vec4(position in the cell, center of the cell)`: hexagons with their points up, one unit from
 * a side to the opposite one. `hexEdge(vec2 position)`: 0 at the center, 0.5 on the sides.
 */
export const HEX = `#ifndef NOX_HEX
#define NOX_HEX
vec4 hexGrid(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec2 h = s * 0.5;
    vec2 a = mod(p, s) - h;
    vec2 b = mod(p - h, s) - h;
    vec2 local = dot(a, a) < dot(b, b) ? a : b;
    return vec4(local, p - local);
}

float hexEdge(vec2 local) {
    vec2 q = abs(local);
    return max(dot(q, vec2(0.5, 0.8660254)), q.x);
}
#endif
`;

/** `palette(t, a, b, c, d)`: the cosine palette `a + b · cos(2π (c · t + d))`, all `vec3`. */
export const PALETTE = `#ifndef NOX_PALETTE
#define NOX_PALETTE
vec3 palette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
    return a + b * cos(6.28318531 * (c * t + d));
}
#endif
`;

/** `rotate2d(angle)` → the `mat2` that turns a vector by `angle` radians, counterclockwise: `rotate2d(a) * v`. */
export const ROTATE = `#ifndef NOX_ROTATE
#define NOX_ROTATE
mat2 rotate2d(float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return mat2(c, s, -s, c);
}
#endif
`;

/**
 * The easings of the library, same names and curves as in JavaScript: `smootherstep(edge0, edge1, x)`,
 * `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInSine`,
 * `easeOutSine`, `easeInOutSine`, `easeInExpo`, `easeOutExpo`, `easeOutBack` (from `t` in [0, 1]).
 */
export const EASE = `#ifndef NOX_EASE
#define NOX_EASE
float smootherstep(float edge0, float edge1, float x) {
    float t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float easeInQuad(float t) {
    return t * t;
}

float easeOutQuad(float t) {
    return 1.0 - (1.0 - t) * (1.0 - t);
}

float easeInOutQuad(float t) {
    return t < 0.5 ? 2.0 * t * t : 1.0 - pow(-2.0 * t + 2.0, 2.0) / 2.0;
}

float easeInCubic(float t) {
    return t * t * t;
}

float easeOutCubic(float t) {
    return 1.0 - pow(1.0 - t, 3.0);
}

float easeInOutCubic(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
}

float easeInSine(float t) {
    return 1.0 - cos(t * 1.57079633);
}

float easeOutSine(float t) {
    return sin(t * 1.57079633);
}

float easeInOutSine(float t) {
    return (1.0 - cos(3.14159265 * t)) / 2.0;
}

float easeInExpo(float t) {
    return t <= 0.0 ? 0.0 : pow(2.0, 10.0 * t - 10.0);
}

float easeOutExpo(float t) {
    return t >= 1.0 ? 1.0 : 1.0 - pow(2.0, -10.0 * t);
}

float easeOutBack(float t) {
    float u = t - 1.0;
    return 1.0 + 2.70158 * u * u * u + 1.70158 * u * u;
}
#endif
`;

/**
 * Colors: `hsv2rgb(vec3)` and `rgb2hsv(vec3)` (hue, saturation, value from 0 to 1), `luma(vec3)`, `straight(vec4)`
 * → `vec3` (the color of a pixel multiplied by its alpha, without it) and `premultiply(vec4)` (a color not
 * multiplied by its alpha → multiplied).
 */
export const COLOR = `#ifndef NOX_COLOR
#define NOX_COLOR
vec3 hsv2rgb(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

vec3 rgb2hsv(vec3 c) {
    vec4 k = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, k.wz), vec4(c.gb, k.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}

vec4 premultiply(vec4 c) {
    return vec4(c.rgb * c.a, c.a);
}

// the same as the helpers of the provided effects, under the same guard
#ifndef NOX_STRAIGHT
#define NOX_STRAIGHT
vec3 straight(vec4 c) {
    return c.a > 1e-4 ? c.rgb / c.a : vec3(0.0);
}

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
#endif
#endif
`;

/**
 * `sphereNormal(uv)` → `vec4(normal, mask)`: the normal of a ball seen from the front, for `uv` from 0 to 1 across
 * the shape (a circle), and its coverage with an edge smoothed over one pixel (planets, lava, plasma).
 */
export const SPHERE = `#ifndef NOX_SPHERE
#define NOX_SPHERE
vec4 sphereNormal(vec2 uv) {
    vec2 p = uv * 2.0 - 1.0;
    float r = length(p);
    float mask = clamp((1.0 - r) / max(fwidth(r), 1e-6), 0.0, 1.0);
    return vec4(p, sqrt(max(1.0 - r * r, 0.0)), mask);
}
#endif
`;

/**
 * Joins chunks of GLSL and code of your own, a line between each: `glsl(FBM, PALETTE, code)`. The guards of the
 * chunks make a chunk given twice harmless.
 */
export function glsl(...parts: readonly string[]): string {
    return parts.join("\n");
}
