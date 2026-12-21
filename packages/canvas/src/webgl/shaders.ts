/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { LINE_MARK } from "../render/glsl-lines";
import { NO_NORMAL, NORMAL_SHIFT, PAINT_SHIFT, TEXTURE_UNITS, UNIT_SHIFT } from "./instance-batch";
import { RAMP_WIDTH } from "./paints";

/** A range of texture units. */
export interface UnitRange {
    readonly first: number;
    readonly count: number;
    /** The range it shares its units with, when two uses can never meet in one draw: the reason is in {@link UNITS}. */
    readonly shares?: UnitUse;
}

/** The uses of the texture units, named. @internal */
export type UnitUse = "images" | "ramp" | "patterns" | "scratch" | "shaderImages" | "mesh" | "meshNormals";

/**
 * Every texture unit the programs of the scene use: WebGL2 guarantees 16 (0 to 15). A new fixed unit is taken here
 * and nowhere else. Two ranges share a unit only when they cannot meet in one draw: a textured mesh is never painted
 * by a shader (its picture is its paint), so the image of a mesh and its normal map take the units of the images a
 * shader paint reads. Unit 14 is kept for the copy of the backdrop of the blend modes that read it, 15 in reserve;
 * past that, a texture goes through the pool of the images. The passes of the effects have their own programs, so
 * their own units. @internal
 */
export const UNITS: Readonly<Record<UnitUse, UnitRange>> = {
    /** The pool of the images of a batch: pictures, normal maps, the text atlas. */
    images: { first: 0, count: TEXTURE_UNITS },
    /** The ramps of the gradients. */
    ramp: { first: TEXTURE_UNITS, count: 1 },
    /** The patterns of the fill and of the stroke. */
    patterns: { first: TEXTURE_UNITS + 1, count: 2 },
    /** Where the textures are bound to be filled: none of the units above. */
    scratch: { first: TEXTURE_UNITS + 3, count: 1 },
    /** The images a shader paint reads (`uniform sampler2D`). */
    shaderImages: { first: TEXTURE_UNITS + 4, count: 2 },
    /** The image of a textured mesh. */
    mesh: { first: TEXTURE_UNITS + 4, count: 1, shares: "shaderImages" },
    /** The normal map of a textured mesh. */
    meshNormals: { first: TEXTURE_UNITS + 5, count: 1, shares: "shaderImages" },
};

/** Texture units of the paints: the ramps of the gradients, the patterns of the fill and of the stroke. */
export const RAMP_UNIT: number = UNITS.ramp.first;
export const PATTERN_UNIT: number = UNITS.patterns.first;
/** Where the textures of the images are bound to be filled: none of the units above. */
export const SCRATCH_UNIT: number = UNITS.scratch.first;
/** The image of a textured mesh: one for each batch of triangles. */
export const MESH_UNIT: number = UNITS.mesh.first;
/** The normal map of a textured mesh. */
export const MESH_NORMAL_UNIT: number = UNITS.meshNormals.first;
/** Slots of a mesh vertex past the paints (0 is its own color, 1 and 2 the fill and the stroke): its color times the mesh texture, and its color alone. */
export const MESH_TEXTURED = 3;
export const MESH_COLORED = 4;

/**
 * The paints, shared by the two fragment shaders: a slot is the fill (0) or the stroke (1), set by
 * uniforms for the whole batch; a shape says in its own data whether it uses it.
 */
/** The code of a shader of the user, and the declarations of its uniforms. */
export interface CustomGlsl {
    declarations: string;
    code: string;
}

/** Marks where the code of the user starts in a fragment shader: its lines are counted from there. */
export const USER_MARK = "// ---- code of the shader ----";

/** `vec3 normal(vec2 uv, vec2 world)` in the code of a shader paint: the normal of its pixels, for the relief. */
const PAINT_NORMAL = /\bvec3\s+normal\s*\(\s*vec2\s+\w+\s*,\s*vec2\s+\w+\s*\)/;

/**
 * Whether the code of a shader paint defines `vec3 normal(vec2 uv, vec2 world)`: the variant of its programs for the
 * G-buffer then writes that normal instead of a flat one. @internal
 */
export function paintHasNormal(code: string): boolean {
    return PAINT_NORMAL.test(code);
}

/** Defined in the variant of a program that also writes the normal of its pixels: the G-buffer is on. */
const NORMALS_DEFINE = "#define NOX_NORMALS";

/**
 * Part of the contract of every program that draws into the scene: with `NOX_NORMALS` defined (the variant made
 * while the G-buffer of the lighting is on), a second output, the normal of the pixel on the screen, and what writes
 * it. Its output 0 must then be declared `layout(location = 0) out vec4 outColor`. A program writes
 * `flatNormal(coverage)` for a flat surface, `vec4(0.0)` for what is not a surface (a shadow): the normal under it
 * stays. Without `NOX_NORMALS`, nothing is declared. @internal
 */
export const NORMAL_OUTPUT = `
#ifdef NOX_NORMALS
layout(location = 1) out vec4 outNormal;

// a normal of the screen (x right, y up, z toward the eye) as the G-buffer keeps it: premultiplied by the coverage
vec4 packNormal(vec3 n, float coverage) {
    return vec4((n * 0.5 + 0.5) * coverage, coverage);
}

vec4 flatNormal(float coverage) {
    return vec4(0.5, 0.5, 1.0, 1.0) * coverage;
}

// a normal of a normal map (x right, y up the picture) turned onto the screen. q is where the pixel is in the picture,
// in texels, y going up it: its derivatives on the screen are the frame of the picture there (rotation, mirrors,
// stretch); the scale is taken out, so that a zoom does not change the relief
vec3 orientNormal(vec3 n, vec2 q) {
    vec2 dx = dFdx(q);
    vec2 dy = dFdy(q);
    float scale = sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), 1e-12));
    vec2 xy = vec2(dot(dx, n.xy), dot(dy, n.xy)) / scale;
    return normalize(vec3(xy, n.z));
}

// the normal of a texel of a normal map: OpenGL convention, or DirectX (green down the picture) when directx is true
vec3 decodeNormal(vec4 texel, bool directx) {
    vec3 n = texel.rgb * 2.0 - 1.0;
    return directx ? vec3(n.x, -n.y, n.z) : n;
}
#endif
`;

/**
 * Part of the contract of every program that draws into the scene, with {@link NORMAL_OUTPUT}: the color filters of the
 * batch (`g.filter()`), which `colorFilter()` applies to the premultiplied color the program writes to `outColor`,
 * once, where its `main` ends (no early `return`). `uColorMatrix` and `uColorOffset.rgb` are the matrix of the filters
 * (`c' = M·c + o·a` in premultiplied colors, then clamped), `uColorOffset.a` scales the alpha; `uColorBias.rgb` is
 * added where the pixel is transparent (white for the `darken` of WebGL, which takes the smallest color), and
 * `uColorBias.a` is 1 when the matrix is on. Left at 0, they change nothing. `uOrigin`: the lower-left corner of the
 * image drawn into in the canvas, in device pixels (0 on the canvas itself); `gl_FragCoord.xy + uOrigin` is where the
 * pixel is in the canvas. @internal
 */
export const COLOR_FILTER = `
uniform mat3 uColorMatrix;
uniform vec4 uColorOffset;
uniform vec4 uColorBias;
uniform vec2 uOrigin;

vec4 colorFilter(vec4 c) {
    if (uColorBias.a > 0.5) {
        c = vec4(clamp(uColorMatrix * c.rgb + uColorOffset.rgb * c.a, 0.0, c.a), c.a) * uColorOffset.a;
    }

    return vec4(c.rgb + uColorBias.rgb * (1.0 - c.a), c.a);
}
`;

/** The source of a program with `NOX_NORMALS` defined: its variant that writes normals. */
export function withNormals(source: string): string {
    const end = source.indexOf("\n") + 1;
    return `${source.slice(0, end)}${NORMALS_DEFINE}\n${source.slice(end)}`;
}

/** The normal() of the user turned onto the screen, in the variant of the G-buffer: only when the code defines it. */
const SHADER_NORMAL = `
#ifdef NOX_NORMALS
// the normal() of the shader of the user (x along uv.x, y along uv.y, z toward the eye) turned onto the screen, packed
// with the coverage. q: where the pixel is, in the frame of the uv and in the units of the shape
vec4 shaderNormal(vec2 at, vec4 box, vec2 q, float coverage) {
    vec2 uv = gHasShapeUv ? gShapeUv : (at - box.xy) / max(box.zw - box.xy, vec2(1e-6));
    vec3 n = normal(uv, at);
    n = dot(n, n) > 1e-12 ? normalize(n) : vec3(0.0, 0.0, 1.0);
    return packNormal(orientNormal(n, q), coverage);
}
#endif
`;

function customGlsl(custom: CustomGlsl): string {
    return `
uniform float uTime;
uniform vec2 uResolution;
${custom.declarations}
${USER_MARK}
${custom.code}
// ---- end of the code of the shader ----

// the paint of the user: its color, as the paint of this shader
vec4 shaderPaint(vec2 at, vec4 box, vec4 base) {
    vec2 uv = gHasShapeUv ? gShapeUv : (at - box.xy) / max(box.zw - box.xy, vec2(1e-6));
    vec4 c = paint(uv, at);
    return vec4(c.rgb * c.a, c.a) * base.a;
}
${paintHasNormal(custom.code) ? SHADER_NORMAL : ""}`;
}

/** The normal under the paint of a slot: the normal() of the shader of the user where it paints, flat elsewhere. */
const PAINT_NORMAL_GLSL = `
#ifdef NOX_NORMALS
vec4 paintNormal(int slot, float coverage) {
    if (uPaintKind[slot] != 5) {
        return flatNormal(coverage);
    }

    vec2 at = paintAt(slot);
    return shaderNormal(at, uPaintP[slot], gHasShapeUv ? gShapeLocal : at, coverage);
}
#endif
`;

/** Whether the programs of this shader paint write its own normal() in the variant of the G-buffer. */
function ownNormal(custom: CustomGlsl | null): boolean {
    return custom !== null && paintHasNormal(custom.code);
}

function paintGlsl(custom: CustomGlsl | null): string {
    return `
uniform int uPaintKind[2];
uniform vec4 uPaintA[2];
uniform vec4 uPaintB[2];
uniform vec4 uPaintP[2];
uniform vec4 uPaintQ[2];
uniform vec2 uViewport;
uniform sampler2D uRamp;
uniform sampler2D uPattern0;
uniform sampler2D uPattern1;

const float TAU = 6.28318530718;

// where the pixel is in the shape (0 to 1), when the shape knows it: the instances do, the meshes do not
vec2 gShapeUv = vec2(0.0);
vec2 gShapeLocal = vec2(0.0);
bool gHasShapeUv = false;
${custom ? customGlsl(custom) : ""}

// the color of the ramp at t, as it was made: not multiplied by its alpha
vec4 ramp(float t, float row) {
    float u = clamp(t, 0.0, 1.0) * (${RAMP_WIDTH - 1}.0 / ${RAMP_WIDTH}.0) + 0.5 / ${RAMP_WIDTH}.0;
    return textureLod(uRamp, vec2(u, row), 0.0);
}

// where this fragment is in the space of the paint of the slot (uViewport: the size of the canvas)
vec2 paintAt(int slot) {
    vec4 a = uPaintA[slot];
    vec4 b = uPaintB[slot];
    vec2 frag = gl_FragCoord.xy + uOrigin;
    vec2 device = vec2(frag.x, uViewport.y - frag.y);
    return vec2(a.x * device.x + a.z * device.y + b.x, a.y * device.x + a.w * device.y + b.y);
}

// the premultiplied color of the paint of the slot where this fragment is, times what base says (its alpha: opacity)
vec4 paintColor(int slot, vec4 base) {
    int kind = uPaintKind[slot];
    vec4 b = uPaintB[slot];
    vec4 p = uPaintP[slot];
    vec4 q = uPaintQ[slot];
    vec2 at = paintAt(slot);
    ${custom ? "if (kind == 5) { return shaderPaint(at, p, base); }" : ""}
    vec4 color;

    if (kind == 1) {
        if (q.x == 0.0) {
            return vec4(0.0);
        }

        color = ramp(dot(at - p.xy, p.zw) * q.x, b.z);
    } else if (kind == 2) {
        // the circles go from (x0, y0, r0) to (x0, y0, r0) + (q.xy, p.w); the pixel is on the last one that has a radius
        vec2 pd = at - p.xy;
        float qa = dot(q.xy, q.xy) - p.w * p.w;
        float qb = dot(pd, q.xy) + p.z * p.w;
        float qc = dot(pd, pd) - p.z * p.z;
        float t;

        if (abs(qa) < 1e-6) {
            if (abs(qb) < 1e-9) {
                return vec4(0.0);
            }

            t = qc / (2.0 * qb);

            if (p.z + t * p.w < 0.0) {
                return vec4(0.0);
            }
        } else {
            float disc = qb * qb - qa * qc;

            if (disc < 0.0) {
                return vec4(0.0);
            }

            float root = sqrt(disc);
            float t1 = (qb + root) / qa;
            float t2 = (qb - root) / qa;
            float hi = max(t1, t2);
            float lo = min(t1, t2);

            if (p.z + hi * p.w >= 0.0) {
                t = hi;
            } else if (p.z + lo * p.w >= 0.0) {
                t = lo;
            } else {
                return vec4(0.0);
            }
        }

        color = ramp(t, b.z);
    } else if (kind == 3) {
        vec2 d = at - p.xy;
        color = ramp(fract((atan(d.y, d.x) - p.z) / TAU), b.z);
    } else {
        vec2 uv = at * p.xy;
        bool inside = true;

        if (p.z > 0.5) {
            uv.x = fract(uv.x);
        } else if (uv.x < 0.0 || uv.x > 1.0) {
            inside = false;
        }

        if (p.w > 0.5) {
            uv.y = fract(uv.y);
        } else if (uv.y < 0.0 || uv.y > 1.0) {
            inside = false;
        }

        // the texture is already multiplied by its alpha
        vec4 texel = slot == 0 ? textureLod(uPattern0, uv, 0.0) : textureLod(uPattern1, uv, 0.0);
        return inside ? texel * base.a : vec4(0.0);
    }

    return vec4(color.rgb * color.a, color.a) * base.a;
}
${ownNormal(custom) ? PAINT_NORMAL_GLSL : ""}`;
}

const VERTEX = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aM0;     // a b c d
layout(location = 1) in vec4 aM1;     // e f halfWidth halfHeight
layout(location = 2) in vec4 aP;      // radii, half segment, or texture rectangle
layout(location = 3) in vec2 aMisc;   // stroke width, kind + 8 * texture unit
layout(location = 4) in vec4 aFill;
layout(location = 5) in vec4 aStroke;
layout(location = 6) in float aBlur;  // how far the edge of a shadow is blurred, in pixels

uniform vec2 uViewport;

out vec2 vLocal;
flat out vec4 vP;
flat out vec3 vSize;      // half width, half height, stroke width
flat out vec4 vFill;
flat out vec4 vStroke;
flat out int vKind;
flat out int vUnit;
flat out int vPaint;
flat out float vBlur;
#ifdef NOX_NORMALS
flat out int vNormal;
#endif

void main() {
    // the four corners of the quad, as a triangle strip
    vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
    int packedKind = int(aMisc.y + 0.5);
    int kind = packedKind & 7;
    float strokeWidth = aMisc.x;

    // room around the shape for its stroke and its smooth edge (2 pixels), and for the blur of a shadow (3 sigmas)
    mat2 m = mat2(aM0.xy, aM0.zw);
    vec2 pixel = 1.0 / max(vec2(length(aM0.xy), length(aM0.zw)), vec2(1e-6));
    // a mask and a glyph of a field have their margin in their bitmap: the edge of a text, the range of a field
    bool margined = kind == 5 || kind == 7;
    vec2 pad = margined ? vec2(0.0) : vec2(strokeWidth * 0.5) + (2.0 + aBlur * 1.5) * pixel;

    if (kind == 4) {
        // a picture has a smooth edge too, like in Canvas2D, but one whose edges lie on the edges of the pixels covers
        // them whole: no room around it (a draw that replaces the pixels writes nothing past the picture); nor has one
        // with sharp edges (a tile, laid edge to edge with others: two half-covered edges would show as a seam)
        bool sharp = ((packedKind >> ${PAINT_SHIFT}) & 1) != 0;
        vec2 low = m * -aM1.zw + aM1.xy;
        vec2 high = m * aM1.zw + aM1.xy;
        bool square = (aM0.y == 0.0 && aM0.z == 0.0) || (aM0.x == 0.0 && aM0.w == 0.0);
        vec2 off = max(abs(low - round(low)), abs(high - round(high)));
        bool snapped = off.x < 1e-3 && off.y < 1e-3;
        pad = sharp || (square && snapped) ? vec2(0.0) : 2.0 * pixel;
    }

    vec2 local = corner * (aM1.zw + pad);
    vec2 device = m * local + aM1.xy;

    gl_Position = vec4(device.x / uViewport.x * 2.0 - 1.0, 1.0 - device.y / uViewport.y * 2.0, 0.0, 1.0);
    vLocal = local;
    vP = aP;
    vSize = vec3(aM1.zw, strokeWidth);
    vFill = vec4(aFill.rgb * aFill.a, aFill.a);
    vStroke = vec4(aStroke.rgb * aStroke.a, aStroke.a);
    vKind = kind;
    vUnit = (packedKind >> ${UNIT_SHIFT}) & 7;
    // which of the fill and the stroke are painted with the paint slots
    vPaint = (packedKind >> ${PAINT_SHIFT}) & 3;
    vBlur = aBlur;
#ifdef NOX_NORMALS
    vNormal = packedKind >> ${NORMAL_SHIFT};
#endif
}
`;

function textureSelector(): string {
    const uniforms: string[] = [];
    const branches: string[] = [];
    const bounded: string[] = [];
    const sizes: string[] = [];

    for (let unit = 0; unit < TEXTURE_UNITS; unit++) {
        uniforms.push(`uniform sampler2D uTexture${unit};`);
        branches.push(`    if (unit == ${unit}) { return textureLod(uTexture${unit}, uv, 0.0); }`);
        bounded.push(
            `    if (unit == ${unit}) { vec2 h = 0.5 / vec2(textureSize(uTexture${unit}, 0)); return textureLod(uTexture${unit}, clamp(uv, lo + h, hi - h), 0.0); }`,
        );
        sizes.push(`    if (unit == ${unit}) { return textureSize(uTexture${unit}, 0); }`);
    }

    // GLSL ES 3.00 cannot index an array of samplers with a variable
    return `${uniforms.join("\n")}

vec4 sampleUnit(int unit, vec2 uv) {
${branches.join("\n")}
    return vec4(0.0);
}

// the same, held inside the rectangle lo to hi by half a texel: a part of an atlas does not bleed its neighbors
vec4 sampleWithin(int unit, vec2 uv, vec2 lo, vec2 hi) {
${bounded.join("\n")}
    return vec4(0.0);
}

ivec2 unitSize(int unit) {
${sizes.join("\n")}
    return ivec2(1);
}`;
}

/** A shape painted by a shader with a normal(): the normal of its fill, then of its stroke over it, as the colors. */
const OWN_FILL_NORMAL = `#ifdef NOX_NORMALS
        surface = (vPaint & 1) != 0 ? paintNormal(0, color.a) : flatNormal(color.a);
#endif
`;
const OWN_STROKE_NORMAL = `
#ifdef NOX_NORMALS
            vec4 edge = (vPaint & 2) != 0 ? paintNormal(1, stroke.a) : flatNormal(stroke.a);
            surface = edge + surface * (1.0 - stroke.a);
#endif`;

function instanceFragment(custom: CustomGlsl | null): string {
    const own = ownNormal(custom);
    return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vLocal;
flat in vec4 vP;
flat in vec3 vSize;
flat in vec4 vFill;
flat in vec4 vStroke;
flat in int vKind;
flat in int vUnit;
flat in int vPaint;
flat in float vBlur;
#ifdef NOX_NORMALS
flat in int vNormal;
#endif

layout(location = 0) out vec4 outColor;
${NORMAL_OUTPUT}
${COLOR_FILTER}
${paintGlsl(custom)}
${textureSelector()}
#ifdef NOX_NORMALS

// the normal of a flat shape, or none for a shadow
vec4 shapeNormal(float coverage) {
    return vNormal == ${NO_NORMAL} ? vec4(0.0) : flatNormal(coverage);
}

// the normal of a pixel of an image at uv: the one of its normal map (its unit and its convention in vNormal), or flat
vec4 imageNormal(vec2 uv, vec2 lo, vec2 hi, float coverage) {
    if (vNormal == 0 || vNormal == ${NO_NORMAL}) {
        return shapeNormal(coverage);
    }

    int unit = (vNormal - 1) & 7;
    vec3 n = decodeNormal(sampleWithin(unit, uv, lo, hi), vNormal > 8);
    vec2 q = uv * vec2(unitSize(unit)) * vec2(1.0, -1.0);
    return packNormal(orientNormal(n, q), coverage);
}
#endif

// how much of the pixel at distance d (in the units of the shape) from the edge is inside: a sharp edge one pixel wide,
// or, for a shadow, the edge of a blur: the Gaussian of sigma = blur / 2, as the logistic curve that looks like it
float coverage(float d, float pixel) {
    if (vBlur > 0.0) {
        return 1.0 / (1.0 + exp(3.404 * d / (pixel * vBlur)));
    }

    return clamp(0.5 - d / pixel, 0.0, 1.0);
}

// distance to a rectangle of half size b; r holds the radii of the corners: (min x, min y), (max x, min y), (max x, max y), (min x, max y)
float roundRect(vec2 p, vec2 b, vec4 r) {
    float radius = p.x < 0.0 ? (p.y < 0.0 ? r.x : r.w) : (p.y < 0.0 ? r.y : r.z);
    vec2 q = abs(p) - b + radius;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
}

// approximate distance to an ellipse of half axes ab
float ellipse(vec2 p, vec2 ab) {
    float k0 = length(p / ab);
    float k1 = length(p / (ab * ab));
    return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

// the distance range of the field on each unit, in its texels: negative for one channel (red, SDF), positive for the
// median of three (MSDF)
uniform float uFieldRange[${TEXTURE_UNITS}];

float median(vec3 c) {
    return max(min(c.r, c.g), min(max(c.r, c.g), c.b));
}

// a glyph cut out of a distance field at p: its edge moved out by vSize.z texels, smooth over one pixel of the screen
// (blurred, for a shadow), painted with the fill. The field ends range / 2 texels from the edge: a blur fades out
// before it, rather than stopping at the side of the glyph
vec4 fieldColor(vec2 p, float pixel) {
    vec2 t = p / (2.0 * max(vSize.xy, vec2(1e-6))) + 0.5;
    vec2 lo = min(vP.xy, vP.zw);
    vec2 hi = max(vP.xy, vP.zw);
    vec4 texel = sampleWithin(vUnit, mix(vP.xy, vP.zw, t), lo, hi);
    float range = uFieldRange[vUnit];
    float width = max(abs(range), 1e-6);
    float value = range < 0.0 ? texel.r : median(texel.rgb);
    // texels of the field under one pixel of the screen, and the range in pixels (at least one: no aliasing)
    float texels = (hi.x - lo.x) * float(unitSize(vUnit).x) / (2.0 * max(vSize.x, 1e-6)) * pixel;
    float screenRange = max(width / max(texels, 1e-6), 1.0);
    float d = (value - 0.5 + vSize.z / width) * screenRange;
    float fade = vBlur > 0.0 ? smoothstep(0.0, 0.25, value) : 1.0;
    vec4 paint = (vPaint & 1) != 0 ? paintColor(0, vFill) : vFill;
    return paint * coverage(-d, 1.0) * fade;
}

void main() {
    vec2 p = vLocal;
    gShapeUv = p / (2.0 * max(vSize.xy, vec2(1e-6))) + 0.5;
    gShapeLocal = p;
    gHasShapeUv = true;
    // size of a pixel in the units of the shape: where the edge fades out
    float pixel = max(length(vec2(length(dFdx(p)), length(dFdy(p)))) * 0.70710678, 1e-6);
    // the one exit writes color, through the color filters, and surface, the normal
    vec4 color;
#ifdef NOX_NORMALS
    vec4 surface;
#endif

    if (vKind == 4) {
        vec2 t = p / (2.0 * max(vSize.xy, vec2(1e-6))) + 0.5;
        vec2 uv = mix(vP.xy, vP.zw, t);
        vec2 lo = min(vP.xy, vP.zw);
        vec2 hi = max(vP.xy, vP.zw);
        // the edge of the picture is smooth: a turned or shifted picture covers a part of its border pixels (but a
        // picture with sharp edges covers whole the pixels whose center it holds, as the tiles next to it do)
        vec2 q = abs(p) - vSize.xy;
        float edge = (vPaint & 1) != 0 ? 1.0 : coverage(max(q.x, q.y), pixel);
        color = sampleWithin(vUnit, uv, lo, hi) * vFill * edge;
#ifdef NOX_NORMALS
        surface = imageNormal(uv, lo, hi, color.a);
#endif
    } else if (vKind == 5) {
        // the alpha of the texture, painted with the fill
        vec2 t = p / (2.0 * max(vSize.xy, vec2(1e-6))) + 0.5;
        vec4 paint = (vPaint & 1) != 0 ? paintColor(0, vFill) : vFill;
        color = paint * sampleUnit(vUnit, mix(vP.xy, vP.zw, t)).a;
#ifdef NOX_NORMALS
        surface = shapeNormal(color.a);
#endif
    } else if (vKind == 7) {
        // the glyph of a distance field is flat, even in a program whose shader has a normal()
        color = fieldColor(p, pixel);
#ifdef NOX_NORMALS
        surface = shapeNormal(color.a);
#endif
    } else {
        float d;

        if (vKind == 0) {
            d = roundRect(p, vSize.xy, vP);
        } else if (vKind == 6) {
            // square corners, inside and outside: a stroke with miter joins
            vec2 q = abs(p) - vSize.xy;
            d = max(q.x, q.y);
        } else if (vKind == 1) {
            d = length(p) - vSize.x;
        } else if (vKind == 2) {
            d = ellipse(p, max(vSize.xy, vec2(1e-6)));
        } else {
            d = length(vec2(p.x - clamp(p.x, -vP.x, vP.x), p.y)) - vSize.y;
        }

        vec4 fill = (vPaint & 1) != 0 ? paintColor(0, vFill) : vFill;
        color = fill * coverage(d, pixel);
${own ? OWN_FILL_NORMAL : ""}
        if (vSize.z > 0.0) {
            float band = abs(d) - vSize.z * 0.5;
            vec4 strokeColor = (vPaint & 2) != 0 ? paintColor(1, vStroke) : vStroke;
            vec4 stroke = strokeColor * coverage(band, pixel);
            color = stroke + color * (1.0 - stroke.a);${own ? OWN_STROKE_NORMAL : ""}
        }
#ifdef NOX_NORMALS

        surface = ${own ? `vNormal == ${NO_NORMAL} ? vec4(0.0) : surface` : "shapeNormal(color.a)"};
#endif
    }

    outColor = colorFilter(color);
#ifdef NOX_NORMALS
    outNormal = surface;
#endif
}
`;
}

/** Attribute layout of an instance, in bytes: see `InstanceBatch`. */
export const ATTRIBUTES = [
    { location: 0, size: 4, type: "FLOAT", normalized: false, offset: 0 },
    { location: 1, size: 4, type: "FLOAT", normalized: false, offset: 16 },
    { location: 2, size: 4, type: "FLOAT", normalized: false, offset: 32 },
    { location: 3, size: 2, type: "FLOAT", normalized: false, offset: 48 },
    { location: 4, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 56 },
    { location: 5, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 60 },
    { location: 6, size: 1, type: "FLOAT", normalized: false, offset: 64 },
] as const;

/**
 * Where the line at `index` (from 0) of `lines` was written, from the last line mark (`// @line 12 marble.frag`)
 * between `from` and it. Null without a mark: the code was given as one string.
 */
function writtenAt(lines: readonly string[], from: number, index: number): { file: string; line: number } | null {
    for (let i = index - 1; i >= from; i--) {
        const mark = LINE_MARK.exec(lines[i] ?? "");

        if (mark?.groups) {
            const start = Number(mark.groups.line);
            return { file: mark.groups.file ?? "", line: start + index - i - 1 };
        }
    }

    return null;
}

/**
 * The message of the compiler, with the line it points at. An error in the code of a shader of the user is told
 * with the number of the line in that code (`your shader, line 3`), or in the file it was written in when the code
 * was put together from files (`marble.frag, line 12`, from its line marks).
 */
export function describeCompileError(
    log: string,
    source: string,
    label: string,
    custom: CustomGlsl | null = null,
): string {
    const match = /ERROR: \d+:(?<line>\d+):/.exec(log);
    const line = match?.groups?.line;

    if (line === undefined) {
        return `${label}: ${log.trim()}`;
    }

    const lines = source.split("\n");
    const text = lines[Number(line) - 1] ?? "";

    if (custom) {
        const first = lines.indexOf(USER_MARK) + 2;
        const count = custom.code.split("\n").length;

        if (Number(line) >= first && Number(line) < first + count) {
            const written = writtenAt(lines, first - 1, Number(line) - 1);
            const own = written ? written.line : Number(line) - first + 1;
            const file = written ? written.file : "your shader";
            const message = log.trim().replace(/ERROR: \d+:\d+:/, `ERROR: ${file}, line ${own}:`);
            return `${label}: ${message}\n  line ${own}: ${text.trim()}`;
        }
    }

    return `${label}: ${log.trim()}\n  line ${line}: ${text.trim()}`;
}

const MESH_VERTEX = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPosition;   // device pixels
layout(location = 1) in vec3 aEdge;       // across, half width, soft edge
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec4 aMisc;       // coverage factor, paint slot

uniform vec2 uViewport;

out vec3 vEdge;
out vec4 vColor;
out float vCover;
flat out int vSlot;
#ifdef NOX_NORMALS
flat out int vShadow;
#endif

void main() {
    gl_Position = vec4(aPosition.x / uViewport.x * 2.0 - 1.0, 1.0 - aPosition.y / uViewport.y * 2.0, 0.0, 1.0);
    vEdge = aEdge;
    vColor = vec4(aColor.rgb * aColor.a, aColor.a);
    vCover = aMisc.x;
    // 0: the color of the vertex; 1: the fill paint; 2: the stroke paint
    vSlot = int(aMisc.y * 255.0 + 0.5);
#ifdef NOX_NORMALS
    // a shadow is not a surface: it writes no normal
    vShadow = int(aMisc.z * 255.0 + 0.5);
#endif
}
`;

/** A path painted by a shader with a normal(): that normal where it paints, none for a shadow. */
const OWN_MESH_NORMAL = `vShadow != 0 ? vec4(0.0) : (vSlot == 0 ? flatNormal(color.a) : paintNormal(vSlot - 1, color.a))`;

function meshFragment(custom: CustomGlsl | null): string {
    return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec3 vEdge;
in vec4 vColor;
in float vCover;
flat in int vSlot;
#ifdef NOX_NORMALS
flat in int vShadow;
#endif

layout(location = 0) out vec4 outColor;
uniform sampler2D uMeshTexture;
${NORMAL_OUTPUT}
${COLOR_FILTER}
${paintGlsl(custom)}
#ifdef NOX_NORMALS
// the normal map of a textured mesh, and how to read it: 0 none, 1 OpenGL, 2 DirectX
uniform sampler2D uMeshNormals;
uniform int uMeshNormalKind;

vec4 meshNormal(bool textured, vec2 uv, float coverage) {
    if (vShadow != 0) {
        return vec4(0.0);
    }

    if (!textured || uMeshNormalKind == 0) {
        return flatNormal(coverage);
    }

    vec3 n = decodeNormal(textureLod(uMeshNormals, uv, 0.0), uMeshNormalKind == 2);
    vec2 q = uv * vec2(textureSize(uMeshNormals, 0)) * vec2(1.0, -1.0);
    return packNormal(orientNormal(n, q), coverage);
}
#endif

void main() {
    // the one exit writes color, through the color filters, and surface, the normal
    vec4 color;
#ifdef NOX_NORMALS
    vec4 surface;
#endif

    if (vSlot >= ${MESH_TEXTURED}) {
        // a triangle of a mesh: the texture coordinates are in vEdge.xy, the color of the vertex multiplies the picture
        color = (vSlot == ${MESH_TEXTURED} ? textureLod(uMeshTexture, vEdge.xy, 0.0) : vec4(1.0)) * vColor * vCover;
#ifdef NOX_NORMALS
        surface = meshNormal(vSlot == ${MESH_TEXTURED}, vEdge.xy, color.a);
#endif
    } else {
        // distance to the line, in pixels: 1 inside it, 0 outside, a soft edge between
        float coverage = vCover * clamp((vEdge.y - abs(vEdge.x) + 0.5 * vEdge.z) / vEdge.z, 0.0, 1.0);
        vec4 painted = vSlot == 0 ? vColor : paintColor(vSlot - 1, vColor);
        color = painted * coverage;
#ifdef NOX_NORMALS
        surface = ${ownNormal(custom) ? OWN_MESH_NORMAL : "meshNormal(false, vEdge.xy, color.a)"};
#endif
    }

    outColor = colorFilter(color);
#ifdef NOX_NORMALS
    outNormal = surface;
#endif
}
`;
}

/** Attribute layout of a mesh vertex, in bytes: see `MeshBatch`. */
export const MESH_ATTRIBUTES = [
    { location: 0, size: 2, type: "FLOAT", normalized: false, offset: 0 },
    { location: 1, size: 3, type: "FLOAT", normalized: false, offset: 8 },
    { location: 2, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 20 },
    { location: 3, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 24 },
] as const;

/** Makes a shader and starts compiling it: nothing waits for the driver here. */
function startShader(gl: WebGL2RenderingContext, type: number, source: string, label: string): WebGLShader {
    const shader = gl.createShader(type);

    if (!shader) {
        throw new Error(`WebGL: cannot create the ${label}`);
    }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
}

/**
 * A program the driver compiles and links. Asking whether a shader compiled, or a program linked, waits for the
 * driver: on Windows (ANGLE over D3D11) that wait blocks the GPU process of the browser, so the whole page, for as
 * long as the compiler runs. With `KHR_parallel_shader_compile`, the result is only read once the driver says it is
 * done (`COMPLETION_STATUS_KHR`, a query that does not wait, {@link ready}), by the {@link ProgramCompiler} when the
 * GPU process caught up; without it, it is read at once, which waits. @internal
 */
export class ProgramBuild {
    public readonly program: WebGLProgram;
    readonly #gl: WebGL2RenderingContext;
    /** `COMPLETION_STATUS_KHR`, or `null` without the extension: the result is read at once. */
    readonly #completion: number | null;
    readonly #vertexSource: string;
    readonly #fragmentSource: string;
    readonly #custom: CustomGlsl | null;
    /** The two shaders, until the result is read. */
    #shaders: readonly [WebGLShader, WebGLShader] | null;
    #compiling = true;
    /** The driver said it is done: reading the result no longer waits for the compiler. */
    #done = false;
    #error: Error | null = null;
    #deleted = false;

    /** Starts compiling and linking; throws only when the context cannot make the objects. */
    public constructor(
        gl: WebGL2RenderingContext,
        vertexSource: string,
        fragmentSource: string,
        custom: CustomGlsl | null,
        completion: number | null,
    ) {
        this.#gl = gl;
        this.#completion = completion;
        this.#vertexSource = vertexSource;
        this.#fragmentSource = fragmentSource;
        this.#custom = custom;
        const vertex = startShader(gl, gl.VERTEX_SHADER, vertexSource, "vertex shader");
        let fragment: WebGLShader;

        try {
            fragment = startShader(gl, gl.FRAGMENT_SHADER, fragmentSource, "fragment shader");
        } catch (error) {
            gl.deleteShader(vertex);
            throw error;
        }

        const program = gl.createProgram();

        if (!program) {
            gl.deleteShader(vertex);
            gl.deleteShader(fragment);
            throw new Error("WebGL: cannot create the program");
        }

        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        this.program = program;
        this.#shaders = [vertex, fragment];

        if (completion === null) {
            this.#finish();
        }
    }

    /** Whether the driver is still at it: the program cannot be used yet. */
    public get compiling(): boolean {
        return this.#compiling;
    }

    /** Whether it did not build: {@link result} throws the message of the compiler. */
    public get failed(): boolean {
        return this.#error !== null;
    }

    /**
     * Asks the driver, without waiting, whether it is done; once it said so it is not asked again. The result is not
     * read here: {@link finish} reads it, which no longer compiles but still waits for the GPU process of the browser.
     */
    public ready(): boolean {
        if (this.#compiling && !this.#done && this.#completion !== null) {
            this.#done = this.#gl.getProgramParameter(this.program, this.#completion) === true;
        }

        return this.#done || !this.#compiling;
    }

    /** Waits for the driver, for a program needed right now: it blocks like a build without the extension. */
    public finish(): void {
        if (this.#compiling) {
            this.#finish();
        }
    }

    /** The program, or `null` while the driver compiles it. Throws the message of the compiler when it did not build. */
    public result(): WebGLProgram | null {
        if (this.#compiling) {
            return null;
        }

        if (this.#error) {
            throw this.#error;
        }

        return this.program;
    }

    /** Deletes the program, built or not: it is no longer waited for. */
    public dispose(): void {
        const gl = this.#gl;

        if (this.#shaders) {
            gl.deleteShader(this.#shaders[0]);
            gl.deleteShader(this.#shaders[1]);
            this.#shaders = null;
        }

        if (!this.#deleted) {
            gl.deleteProgram(this.program);
            this.#deleted = true;
        }

        this.#compiling = false;
    }

    /** Reads the result: it waits for the driver while it compiles, and for the GPU process of the browser always. */
    #finish(): void {
        const gl = this.#gl;
        const shaders = this.#shaders;
        this.#compiling = false;

        if (!shaders) {
            return;
        }

        const [vertex, fragment] = shaders;
        // every query waits for the GPU process: one when the program linked, the shaders are asked only when not
        const linked = gl.getProgramParameter(this.program, gl.LINK_STATUS) === true;
        let error: Error | null = null;

        if (!linked) {
            error =
                this.#compileError(vertex, this.#vertexSource, "vertex shader", null)
                ?? this.#compileError(fragment, this.#fragmentSource, "fragment shader", this.#custom)
                ?? this.#linkError();
        }

        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        this.#shaders = null;

        if (error) {
            this.#error = error;
            gl.deleteProgram(this.program);
            this.#deleted = true;
        }
    }

    #compileError(shader: WebGLShader, source: string, label: string, custom: CustomGlsl | null): Error | null {
        const gl = this.#gl;

        if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            return null;
        }

        const log = gl.getShaderInfoLog(shader) ?? "";
        return new Error(describeCompileError(log, source, label, custom));
    }

    #linkError(): Error {
        const log = this.#gl.getProgramInfoLog(this.program) ?? "";
        return new Error(`shader program: ${log.trim()}`);
    }
}

/** What `KHR_parallel_shader_compile` adds to WebGL: the one query that does not wait. */
interface ParallelCompile {
    readonly COMPLETION_STATUS_KHR: number;
}

/** How long {@link ProgramCompiler.poll} may spend reading the programs that are done, in a frame (ms). */
const READ_BUDGET = 4;

/**
 * Starts the programs of a context, and knows which ones the driver is still compiling: with
 * `KHR_parallel_shader_compile` they compile side by side, away from the page, and {@link poll} (once a frame)
 * reads the ones that are done. Without the extension every program is built at once, as before.
 *
 * Reading a program that is done does not compile anything, but it still waits for the GPU process of the browser,
 * which also rasterizes the page and starts the other programs: hundreds of milliseconds when it is busy (a cold
 * start). So the results are read once a fence put after the programs went through, that is when the GPU process
 * caught up, and a few at a time: the frame stops reading after {@link READ_BUDGET}, the rest waits for the next
 * fence. @internal
 */
export class ProgramCompiler {
    readonly #gl: WebGL2RenderingContext;
    #completion: number | null = null;
    readonly #compiling = new Set<ProgramBuild>();
    /** The fence the results wait for; `null` when none is waited for. */
    #fence: WebGLSync | null = null;

    public constructor(gl: WebGL2RenderingContext) {
        this.#gl = gl;
        this.#enable();
    }

    /** Whether the programs compile without blocking: the browser has `KHR_parallel_shader_compile`. */
    public get parallel(): boolean {
        return this.#completion !== null;
    }

    /** The programs the driver is still compiling. */
    public get compiling(): number {
        return this.#compiling.size;
    }

    /** Starts a program; throws only when the context cannot make the objects. */
    public start(vertexSource: string, fragmentSource: string, custom: CustomGlsl | null): ProgramBuild {
        const build = new ProgramBuild(this.#gl, vertexSource, fragmentSource, custom, this.#completion);

        if (build.compiling) {
            this.#compiling.add(build);
        }

        return build;
    }

    /**
     * Asks the driver, without waiting, which programs are done, and reads them once the GPU process caught up, for
     * {@link READ_BUDGET} at most (one at least), in the order they were started. Returns how many were read.
     */
    public poll(): number {
        let ready = false;

        for (const build of this.#compiling) {
            if (build.ready()) {
                ready = true;
            }
        }

        if (!ready || !this.#caughtUp()) {
            return 0;
        }

        const start = performance.now();
        let done = 0;

        for (const build of this.#compiling) {
            if (!build.ready()) {
                continue;
            }

            build.finish();
            this.#compiling.delete(build);
            done++;

            if (performance.now() - start >= READ_BUDGET) {
                break;
            }
        }

        return done;
    }

    /** Forgets the programs being compiled: they died with the context. */
    public reset(): void {
        this.#compiling.clear();
        this.#fence = null;
    }

    /** The context came back: its extensions must be asked for again, or their queries are refused. */
    public restore(): void {
        this.reset();
        this.#enable();
    }

    /**
     * Whether the GPU process went through what was sent before the fence, asked without waiting (the status of a
     * fence is updated between the tasks of the page). The first call puts the fence; a context without fences
     * reads at once.
     */
    #caughtUp(): boolean {
        const gl = this.#gl;

        if (this.#fence === null) {
            this.#fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
            return this.#fence === null;
        }

        if (gl.getSyncParameter(this.#fence, gl.SYNC_STATUS) !== gl.SIGNALED) {
            return false;
        }

        gl.deleteSync(this.#fence);
        this.#fence = null;
        return true;
    }

    #enable(): void {
        const extension = this.#gl.getExtension("KHR_parallel_shader_compile") as Partial<ParallelCompile> | null;
        const completion = extension?.COMPLETION_STATUS_KHR;
        this.#completion = typeof completion === "number" ? completion : null;
    }
}

/** Builds a program at once, waiting for the driver. Throws with the message of the compiler when it does not build. */
export function createProgram(
    gl: WebGL2RenderingContext,
    vertexSource: string,
    fragmentSource: string,
    custom: CustomGlsl | null,
): WebGLProgram {
    return new ProgramBuild(gl, vertexSource, fragmentSource, custom, null).result() as WebGLProgram;
}

/** The sources of the program that draws the instances; with `normals`, of its variant that writes the G-buffer. */
export function shapeSources(custom: CustomGlsl | null = null, normals = false): readonly [string, string] {
    const fragment = instanceFragment(custom);

    if (normals) {
        return [withNormals(VERTEX), withNormals(fragment)];
    }

    return [VERTEX, fragment];
}

/** The sources of the program that draws the triangles of the mesh; with `normals`, of its variant for the G-buffer. */
export function meshSources(custom: CustomGlsl | null = null, normals = false): readonly [string, string] {
    const fragment = meshFragment(custom);

    if (normals) {
        return [withNormals(MESH_VERTEX), withNormals(fragment)];
    }

    return [MESH_VERTEX, fragment];
}

/**
 * The program that draws the instances; with `normals`, its variant that also writes the normals of the G-buffer.
 * Built at once: throws with the compiler's message when it does not build.
 */
export function createShapeProgram(
    gl: WebGL2RenderingContext,
    custom: CustomGlsl | null = null,
    normals = false,
): WebGLProgram {
    const [vertex, fragment] = shapeSources(custom, normals);
    return createProgram(gl, vertex, fragment, custom);
}

/** The program that draws the triangles of the mesh; with `normals`, its variant for the G-buffer. Built at once. */
export function createMeshProgram(
    gl: WebGL2RenderingContext,
    custom: CustomGlsl | null = null,
    normals = false,
): WebGLProgram {
    const [vertex, fragment] = meshSources(custom, normals);
    return createProgram(gl, vertex, fragment, custom);
}

/** Where the uniforms of a program are: the size of the surface, and the paint slots. */
export interface Locations {
    viewport: WebGLUniformLocation | null;
    kind: WebGLUniformLocation | null;
    a: WebGLUniformLocation | null;
    b: WebGLUniformLocation | null;
    p: WebGLUniformLocation | null;
    q: WebGLUniformLocation | null;
    /** How the normal map of a textured mesh is read, in the variant of the G-buffer. */
    meshNormal: WebGLUniformLocation | null;
    /** The distance ranges of the fields on the texture units, in the program of the instances. */
    fieldRange: WebGLUniformLocation | null;
    /** The color filters of the batch: see {@link COLOR_FILTER}. */
    colorMatrix: WebGLUniformLocation | null;
    colorOffset: WebGLUniformLocation | null;
    colorBias: WebGLUniformLocation | null;
    /** Where the framebuffer drawn into is on the canvas: see {@link COLOR_FILTER}. */
    origin: WebGLUniformLocation | null;
}

/** Finds the uniforms of `program`, and points its samplers of paints at their units. The program must be in use. */
export function locate(gl: WebGL2RenderingContext, program: WebGLProgram): Locations {
    gl.uniform1i(gl.getUniformLocation(program, "uRamp"), RAMP_UNIT);
    gl.uniform1i(gl.getUniformLocation(program, "uPattern0"), PATTERN_UNIT);
    gl.uniform1i(gl.getUniformLocation(program, "uPattern1"), PATTERN_UNIT + 1);
    // only in the variant of the G-buffer of a mesh: elsewhere the location is null, and setting it does nothing
    gl.uniform1i(gl.getUniformLocation(program, "uMeshNormals"), MESH_NORMAL_UNIT);
    return {
        viewport: gl.getUniformLocation(program, "uViewport"),
        kind: gl.getUniformLocation(program, "uPaintKind"),
        a: gl.getUniformLocation(program, "uPaintA"),
        b: gl.getUniformLocation(program, "uPaintB"),
        p: gl.getUniformLocation(program, "uPaintP"),
        q: gl.getUniformLocation(program, "uPaintQ"),
        meshNormal: gl.getUniformLocation(program, "uMeshNormalKind"),
        fieldRange: gl.getUniformLocation(program, "uFieldRange"),
        colorMatrix: gl.getUniformLocation(program, "uColorMatrix"),
        colorOffset: gl.getUniformLocation(program, "uColorOffset"),
        colorBias: gl.getUniformLocation(program, "uColorBias"),
        origin: gl.getUniformLocation(program, "uOrigin"),
    };
}
