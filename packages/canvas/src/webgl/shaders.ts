/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { TEXTURE_UNITS } from "./instance-batch";

const VERTEX = `#version 300 es
precision highp float;

layout(location = 0) in vec4 aM0;     // a b c d
layout(location = 1) in vec4 aM1;     // e f halfWidth halfHeight
layout(location = 2) in vec4 aP;      // radii, half segment, or texture rectangle
layout(location = 3) in vec2 aMisc;   // stroke width, kind + 8 * texture unit
layout(location = 4) in vec4 aFill;
layout(location = 5) in vec4 aStroke;

uniform vec2 uViewport;

out vec2 vLocal;
flat out vec4 vP;
flat out vec3 vSize;      // half width, half height, stroke width
flat out vec4 vFill;
flat out vec4 vStroke;
flat out int vKind;
flat out int vUnit;

void main() {
    // the four corners of the quad, as a triangle strip
    vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
    int packedKind = int(aMisc.y + 0.5);
    int kind = packedKind & 7;
    float strokeWidth = aMisc.x;

    // room around the shape for its stroke and its smooth edge (2 pixels)
    vec2 pixel = 1.0 / max(vec2(length(aM0.xy), length(aM0.zw)), vec2(1e-6));
    vec2 pad = kind == 4 ? vec2(0.0) : vec2(strokeWidth * 0.5) + 2.0 * pixel;
    vec2 local = corner * (aM1.zw + pad);
    vec2 device = mat2(aM0.xy, aM0.zw) * local + aM1.xy;

    gl_Position = vec4(device.x / uViewport.x * 2.0 - 1.0, 1.0 - device.y / uViewport.y * 2.0, 0.0, 1.0);
    vLocal = local;
    vP = aP;
    vSize = vec3(aM1.zw, strokeWidth);
    vFill = vec4(aFill.rgb * aFill.a, aFill.a);
    vStroke = vec4(aStroke.rgb * aStroke.a, aStroke.a);
    vKind = kind;
    vUnit = packedKind >> 3;
}
`;

function textureSelector(): string {
    const uniforms: string[] = [];
    const branches: string[] = [];

    for (let unit = 0; unit < TEXTURE_UNITS; unit++) {
        uniforms.push(`uniform sampler2D uTexture${unit};`);
        branches.push(`    if (unit == ${unit}) { return textureLod(uTexture${unit}, uv, 0.0); }`);
    }

    // GLSL ES 3.00 cannot index an array of samplers with a variable
    return `${uniforms.join("\n")}

vec4 sampleUnit(int unit, vec2 uv) {
${branches.join("\n")}
    return vec4(0.0);
}`;
}

const FRAGMENT = `#version 300 es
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

out vec4 outColor;

${textureSelector()}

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

void main() {
    vec2 p = vLocal;
    // size of a pixel in the units of the shape: where the edge fades out
    float pixel = max(length(vec2(length(dFdx(p)), length(dFdy(p)))) * 0.70710678, 1e-6);

    if (vKind == 4) {
        vec2 t = p / (2.0 * max(vSize.xy, vec2(1e-6))) + 0.5;
        outColor = sampleUnit(vUnit, mix(vP.xy, vP.zw, t)) * vFill;
        return;
    }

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

    vec4 color = vFill * clamp(0.5 - d / pixel, 0.0, 1.0);

    if (vSize.z > 0.0) {
        float band = abs(d) - vSize.z * 0.5;
        vec4 stroke = vStroke * clamp(0.5 - band / pixel, 0.0, 1.0);
        color = stroke + color * (1.0 - stroke.a);
    }

    outColor = color;
}
`;

/** Attribute layout of an instance, in bytes: see `InstanceBatch`. */
export const ATTRIBUTES = [
    { location: 0, size: 4, type: "FLOAT", normalized: false, offset: 0 },
    { location: 1, size: 4, type: "FLOAT", normalized: false, offset: 16 },
    { location: 2, size: 4, type: "FLOAT", normalized: false, offset: 32 },
    { location: 3, size: 2, type: "FLOAT", normalized: false, offset: 48 },
    { location: 4, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 56 },
    { location: 5, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 60 },
] as const;

/** `source` with the line number of an error of the compiler's log (`ERROR: 0:12: …`) and the line it points at. */
export function describeCompileError(log: string, source: string, label: string): string {
    const match = /ERROR: \d+:(?<line>\d+):/.exec(log);
    const line = match?.groups?.line;

    if (line === undefined) {
        return `${label}: ${log.trim()}`;
    }

    const text = source.split("\n")[Number(line) - 1] ?? "";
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

void main() {
    gl_Position = vec4(aPosition.x / uViewport.x * 2.0 - 1.0, 1.0 - aPosition.y / uViewport.y * 2.0, 0.0, 1.0);
    vEdge = aEdge;
    vColor = vec4(aColor.rgb * aColor.a, aColor.a);
    vCover = aMisc.x;
}
`;

const MESH_FRAGMENT = `#version 300 es
precision highp float;

in vec3 vEdge;
in vec4 vColor;
in float vCover;

out vec4 outColor;

void main() {
    // distance to the line, in pixels: 1 inside it, 0 outside, a soft edge between
    float coverage = vCover * clamp((vEdge.y - abs(vEdge.x) + 0.5 * vEdge.z) / vEdge.z, 0.0, 1.0);
    outColor = vColor * coverage;
}
`;

/** Attribute layout of a mesh vertex, in bytes: see `MeshBatch`. */
export const MESH_ATTRIBUTES = [
    { location: 0, size: 2, type: "FLOAT", normalized: false, offset: 0 },
    { location: 1, size: 3, type: "FLOAT", normalized: false, offset: 8 },
    { location: 2, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 20 },
    { location: 3, size: 4, type: "UNSIGNED_BYTE", normalized: true, offset: 24 },
] as const;

function compile(gl: WebGL2RenderingContext, type: number, source: string, label: string): WebGLShader {
    const shader = gl.createShader(type);

    if (!shader) {
        throw new Error(`WebGL: cannot create the ${label}`);
    }

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader) ?? "";
        gl.deleteShader(shader);
        throw new Error(describeCompileError(log, source, label));
    }

    return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram {
    const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource, "vertex shader");
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource, "fragment shader");
    const program = gl.createProgram();

    if (!program) {
        throw new Error("WebGL: cannot create the program");
    }

    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(program) ?? "";
        gl.deleteProgram(program);
        throw new Error(`shader program: ${log.trim()}`);
    }

    return program;
}

/** The program that draws the instances. Throws with the compiler's message when it does not build. */
export function createShapeProgram(gl: WebGL2RenderingContext): WebGLProgram {
    return createProgram(gl, VERTEX, FRAGMENT);
}

/** The program that draws the triangles of the mesh. */
export function createMeshProgram(gl: WebGL2RenderingContext): WebGLProgram {
    return createProgram(gl, MESH_VERTEX, MESH_FRAGMENT);
}
