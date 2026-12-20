/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import {
    COLOR,
    EASE,
    FBM,
    glsl,
    HASH,
    HEX,
    PALETTE,
    ROTATE,
    SDF,
    SPHERE,
    VALUE_NOISE,
    VORONOI,
} from "../../src/shaders/glsl";
import { COLOR_HELPERS } from "../../src/webgl/effect";

/** Each chunk, its guard, the functions it defines and the guards of the chunks it holds. */
const CHUNKS: [string, string, string, string[], string[]][] = [
    ["HASH", HASH, "NOX_HASH", ["hash11", "hash12", "hash13", "hash22", "hash33"], []],
    ["VALUE_NOISE", VALUE_NOISE, "NOX_VALUE_NOISE", ["valueNoise"], ["NOX_HASH"]],
    ["FBM", FBM, "NOX_FBM", ["fbm", "ridged", "warp"], ["NOX_VALUE_NOISE", "NOX_HASH"]],
    ["VORONOI", VORONOI, "NOX_VORONOI", ["voronoi"], ["NOX_HASH"]],
    [
        "SDF",
        SDF,
        "NOX_SDF",
        [
            "sdCircle",
            "sdBox",
            "sdRoundBox",
            "sdSegment",
            "sdHexagon",
            "sdStar",
            "opUnion",
            "opSmoothUnion",
            "opSubtract",
            "fillAA",
        ],
        [],
    ],
    ["HEX", HEX, "NOX_HEX", ["hexGrid", "hexEdge"], []],
    ["PALETTE", PALETTE, "NOX_PALETTE", ["palette"], []],
    ["ROTATE", ROTATE, "NOX_ROTATE", ["rotate2d"], []],
    ["EASE", EASE, "NOX_EASE", ["smootherstep", "easeInOutCubic", "easeOutExpo", "easeOutBack"], []],
    ["COLOR", COLOR, "NOX_COLOR", ["hsv2rgb", "rgb2hsv", "luma", "straight", "premultiply"], ["NOX_STRAIGHT"]],
    ["SPHERE", SPHERE, "NOX_SPHERE", ["sphereNormal"], []],
];

/** The names guarded by `#ifndef` in a source. */
function guards(source: string): string[] {
    return [...source.matchAll(/#ifndef (?<name>\w+)/g)].map(match => match.groups?.name ?? "");
}

describe("GLSL chunks", () => {
    it.each(CHUNKS)("%s has balanced guards, its own one last", (_name: string, source: string, guard: string) => {
        const opened = source.match(/#if(?:n?def)?\b/g)?.length ?? 0;
        const closed = source.match(/#endif\b/g)?.length ?? 0;
        expect(opened).toBe(closed);
        expect(source).toContain(`#ifndef ${guard}\n#define ${guard}\n`);
        expect(source.trimEnd().endsWith("#endif")).toBe(true);
    });

    it.each(CHUNKS)(
        "%s defines its functions and holds its dependencies",
        (_name: string, source: string, _guard: string, functions: string[], dependencies: string[]) => {
            for (const name of functions) {
                expect(source).toMatch(new RegExp(`\\b(?:float|vec2|vec3|vec4|mat2) ${name}\\(`));
            }

            for (const dependency of dependencies) {
                expect(guards(source)).toContain(dependency);
            }
        },
    );

    it("gives every chunk a guard of its own", () => {
        const own = CHUNKS.map(([, , guard]) => guard);
        expect(new Set(own).size).toBe(own.length);
    });

    it("hashes without sine", () => {
        expect(HASH).not.toMatch(/\bsin\(/);
    });

    it("shares the guard of straight() and luma() with the helpers of the provided effects", () => {
        expect(guards(COLOR_HELPERS)).toEqual(["NOX_STRAIGHT"]);
        expect(guards(COLOR)).toContain("NOX_STRAIGHT");
    });

    it("joins chunks and code with glsl(), a chunk given twice being harmless", () => {
        const code = "vec4 paint(vec2 uv, vec2 world) { return vec4(fbm(world), 0.0, 0.0, 1.0); }";
        const source = glsl(FBM, VALUE_NOISE, code);
        expect(source).toBe(`${FBM}\n${VALUE_NOISE}\n${code}`);
        // the second VALUE_NOISE is inside a guard already defined by FBM
        expect(guards(source).filter(name => name === "NOX_VALUE_NOISE")).toHaveLength(2);
    });
});
