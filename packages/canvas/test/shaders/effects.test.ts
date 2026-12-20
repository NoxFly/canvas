/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { FilterMargin, FilterSource } from "../../src/render/filter";
import {
    dither,
    fog,
    gameBoy,
    halftone,
    heatHaze,
    kaleidoscope,
    motionBlur,
    sobel,
    vhs,
} from "../../src/shaders/effects";
import * as library from "../../src/shaders/index";
import { layoutOf } from "../../src/webgl/custom-shader";
import { Effect } from "../../src/webgl/effect";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { refNamed } from "../../src/world/registry";
import { createFakeGl, type FakeGl } from "../webgl/fake-gl";
import "../helpers/env";

/** Each entry, its scope and the GLSL types of its uniforms. */
const ENTRIES: readonly (readonly [string, () => Effect, "any" | "screen", Record<string, string>])[] = [
    ["sobel", sobel, "any", { uColor: "vec3", uStrength: "float", uKeep: "float" }],
    ["fog", fog, "screen", { uColor: "vec3", uDensity: "float", uHeight: "float", uScale: "float", uSpeed: "float" }],
    ["vhs", vhs, "screen", { uGlitch: "float", uNoise: "float", uSpeed: "float" }],
    [
        "gameBoy",
        gameBoy,
        "any",
        { uSize: "float", uColorA: "vec3", uColorB: "vec3", uColorC: "vec3", uColorD: "vec3", uDither: "float" },
    ],
    ["dither", dither, "any", { uLevels: "float", uSize: "float" }],
    ["halftone", halftone, "any", { uSize: "float", uAngle: "float", uInk: "vec3", uPaper: "vec3" }],
    ["kaleidoscope", kaleidoscope, "any", { uSegments: "float", uAngle: "float", uCenter: "vec2" }],
    ["heatHaze", heatHaze, "any", { uStrength: "float", uScale: "float", uSpeed: "float" }],
    ["motionBlur", motionBlur, "any", { uDirection: "vec2" }],
];

/** The entries whose pattern is tied to the pixels of the canvas: computed on `uOrigin + uv * uResolution`. */
const ALIGNED = new Set(["fog", "vhs", "gameBoy", "dither", "halftone", "heatHaze"]);

const context = { pixelRatio: 2, yUp: true, width: 200, height: 100 };

/** The fragments of every pass of an effect, joined. */
function codeOf(source: Effect): string {
    return source.passes.map((pass: { fragment: string }): string => pass.fragment).join("\n");
}

/** The thresholds of the Bayer matrix written in a fragment. */
function bayerIn(code: string): number[] {
    const list = /const float BAYER\[\d+\] = float\[\d+\]\((?<values>[^)]*)\)/.exec(code)?.groups?.values ?? "";
    return list.split(",").map(Number);
}

describe("the effects of /shaders", () => {
    it.each(ENTRIES)(
        "%s() is a named Effect of one pass, with its scope and its uniforms",
        (name: string, factory: () => Effect, scope: string, types: Record<string, string>) => {
            const look = factory();
            expect(look).toBeInstanceOf(Effect);
            expect(look.name).toBe(`shaders/${name}`);
            expect(look.scope).toBe(scope);
            expect(look.enabled).toBe(true);
            expect(look.passes.map((pass: { scale: number }): number => pass.scale)).toEqual([1]);
            expect(codeOf(look)).toMatch(/vec4 effect\(vec2 uv\)/);
            // no color matrix and no Canvas2D equivalent: none of them only reads its own pixel
            expect(look.color).toBeUndefined();
            expect(look.canvas2d).toBeUndefined();
            const declared = Object.fromEntries(
                layoutOf(look.uniforms).layout.map((entry: { name: string; type: string }): [string, string] => [
                    entry.name,
                    entry.type,
                ]),
            );
            expect(declared).toEqual(types);

            for (const uniform of Object.keys(types)) {
                expect(codeOf(look)).toContain(uniform);
            }
        },
    );

    it.each(ENTRIES)("%s() does not assume the whole screen", (name: string, factory: () => Effect) => {
        const code = codeOf(factory());
        expect(code).not.toContain("gl_FragCoord");

        if (ALIGNED.has(name)) {
            expect(code).toContain("uOrigin + uv * uResolution");
        }
    });

    it("keeps the alpha it reads, except the effects of the whole screen", () => {
        for (const [name, factory, scope] of ENTRIES) {
            const code = codeOf(factory());

            if (scope === "any") {
                // an alpha of 1 written as is would make a filtered object opaque
                expect(code, name).not.toMatch(/return vec4\([^;]*,\s*1\.0\);/);
            }
        }
    });

    it("exports every effect from the barrel", () => {
        for (const [name] of ENTRIES) {
            expect(name in library).toBe(true);
        }
    });

    it("is a FilterSource, with typed uniforms", () => {
        const sources: FilterSource[] = ENTRIES.map(
            ([, factory]: readonly [string, () => Effect, string, Record<string, string>]): Effect => factory(),
        );
        expect(sources).toHaveLength(ENTRIES.length);
        const edges = sobel();
        edges.uniforms.uStrength = 3;
        // @ts-expect-error: no such uniform
        edges.uniforms.uStrenght = 3;
        expect(edges.uniforms.uStrength).toBe(3);
    });

    it("makes a new instance at each call, with its own uniforms and the same code", () => {
        const a = vhs();
        const b = vhs({ glitch: 0.8 });
        a.uniforms.uNoise = 1;
        expect(b.uniforms.uNoise).toBe(0.5);
        expect(b.uniforms.uGlitch).toBe(0.8);
        expect(codeOf(a)).toBe(codeOf(b));
    });

    it("turns the options into uniforms, the colors into [r, g, b] from 0 to 1", () => {
        expect(sobel({ color: "#ff0000", strength: 1, keep: 0.5 }).uniforms).toEqual({
            uColor: [1, 0, 0],
            uStrength: 1,
            uKeep: 0.5,
        });
        expect(fog({ color: "#000", density: 0.5, height: 0.4, scale: 100, speed: 0 }).uniforms).toEqual({
            uColor: [0, 0, 0],
            uDensity: 0.5,
            uHeight: 0.4,
            uScale: 100,
            uSpeed: 0,
        });
        expect(gameBoy({ size: 6, palette: ["#000", "#444", "#888", "#fff"], dither: 0 }).uniforms).toEqual({
            uSize: 6,
            uColorA: [0, 0, 0],
            uColorB: [0x44 / 255, 0x44 / 255, 0x44 / 255],
            uColorC: [0x88 / 255, 0x88 / 255, 0x88 / 255],
            uColorD: [1, 1, 1],
            uDither: 0,
        });
        expect(dither({ levels: 2, size: 3 }).uniforms).toEqual({ uLevels: 2, uSize: 3 });
        expect(halftone({ size: 12, angle: 1, ink: "#ff0000", paper: [0, 0, 1] }).uniforms).toEqual({
            uSize: 12,
            uAngle: 1,
            uInk: [1, 0, 0],
            uPaper: [0, 0, 1],
        });
        expect(kaleidoscope({ segments: 8, angle: 0.5, center: [0.2, 0.7] }).uniforms).toEqual({
            uSegments: 8,
            uAngle: 0.5,
            uCenter: [0.2, 0.7],
        });
        expect(heatHaze({ strength: 6, scale: 20, speed: 2 }).uniforms).toEqual({
            uStrength: 6,
            uScale: 20,
            uSpeed: 2,
        });
        expect(motionBlur({ direction: [-8, 4] }).uniforms).toEqual({ uDirection: [-8, 4] });
    });

    it("copies the arrays it is given: changing the uniform does not change the options", () => {
        const center: [number, number] = [0.5, 0.5];
        const mirrors = kaleidoscope({ center });
        mirrors.uniforms.uCenter[0] = 0;
        expect(center[0]).toBe(0.5);
    });

    it("gives the margins of the effects that reach out of an object, in CSS pixels", () => {
        const edges = sobel();
        expect(edges.margin?.(edges.uniforms, context)).toBe(1);
        const haze = heatHaze({ strength: 6 });
        expect(haze.margin?.(haze.uniforms, context)).toBe(3);
        haze.uniforms.uStrength = 10;
        expect(haze.margin?.(haze.uniforms, context)).toBe(5);

        // the others stay inside the object
        for (const look of [fog(), vhs(), gameBoy(), dither(), halftone(), kaleidoscope()]) {
            expect(look.margin).toBeUndefined();
        }
    });

    it("gives motionBlur a margin along its direction only, on both sides", () => {
        const smear = motionBlur({ direction: [-12, 4] });
        const margin = smear.margin?.(smear.uniforms, context) as FilterMargin;
        expect(margin).toEqual({ left: 6, right: 6, top: 2, bottom: 2 });
        smear.uniforms.uDirection = [0, -20];
        expect(smear.margin?.(smear.uniforms, context)).toEqual({ left: 0, right: 0, top: 10, bottom: 10 });
    });

    it("writes the number of samples of motionBlur in its code, from 2 to 64", () => {
        expect(codeOf(motionBlur())).toContain("i < 12;");
        expect(codeOf(motionBlur({ samples: 5 }))).toContain("i < 5;");
        expect(codeOf(motionBlur({ samples: 1 }))).toContain("i < 2;");
        expect(codeOf(motionBlur({ samples: 500 }))).toContain("i < 64;");
    });

    it("writes the Bayer matrix of the size asked for: every threshold once, evenly spaced", () => {
        expect(bayerIn(codeOf(dither({ matrix: 2 })))).toEqual([-0.375, 0.125, 0.375, -0.125]);

        for (const size of [2, 4, 8] as const) {
            const values = bayerIn(codeOf(dither({ matrix: size })));
            const count = size * size;
            const sorted = [...values].sort((a: number, b: number): number => a - b);
            const expected = Array.from(
                { length: count },
                (_value: unknown, k: number): number => (k + 0.5) / count - 0.5,
            );
            expect(values).toHaveLength(count);

            sorted.forEach((value: number, k: number): void => {
                expect(value).toBeCloseTo(expected[k] as number, 5);
            });
        }

        expect(bayerIn(codeOf(gameBoy()))).toHaveLength(16);
    });

    it("dithers to the colors of a palette, given as an array of vec4", () => {
        const look = dither({ palette: ["#000000", "#ff0000", "#ffffff"] });
        expect(Array.from(look.arrays.uPalette ?? [])).toEqual([0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1]);
        expect(codeOf(look)).toContain("uPalette[int(level)]");
        expect(codeOf(look)).toContain("2.0");
        // without a palette, the levels of each channel
        expect(dither().arrays).toEqual({});
        expect(codeOf(dither())).not.toContain("uPalette");
    });

    it("prints one ink, or four screens of colored dots in cmyk", () => {
        expect(codeOf(halftone())).not.toContain("cmykOf");
        expect(codeOf(halftone({ mode: "cmyk" }))).toContain("cmykOf");
        expect(codeOf(halftone({ mode: "cmyk" })).match(/screenDot\(pixel/g)).toHaveLength(4);
    });

    it("draws sobel edges of one color, or of a drifting neon", () => {
        expect(sobel().uniforms.uColor).toEqual([1, 1, 1]);
        expect(sobel({ color: "neon" }).uniforms.uColor).toEqual([1, 1, 1]);
        expect(codeOf(sobel({ color: "neon" }))).toContain("uOrigin + uv * uResolution");
        expect(codeOf(sobel())).not.toContain("cos(");
    });

    it("refuses a color it cannot read", () => {
        expect(() => fog({ color: "nope" })).toThrow("nope");
    });

    it("names each effect for saving at its first call, or by registerShaders", () => {
        library.registerShaders(fog, vhs);
        expect(refNamed("shaders/fog")).toBe(fog);
        expect(refNamed("shaders/vhs")).toBe(vhs);
        kaleidoscope();
        expect(refNamed("shaders/kaleidoscope")).toBe(kaleidoscope);
    });
});

describe("the effects of /shaders in the WebGL renderer", () => {
    function rendererWith(effects: Effect[]): { fake: FakeGl; renderer: WebglRenderer } {
        const fake = createFakeGl();
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        return { fake, renderer: new WebglRenderer(canvas, fake.gl, { effects }) };
    }

    it("runs every effect of the catalogue, one program each", () => {
        const all = ENTRIES.map(
            ([, factory]: readonly [string, () => Effect, string, Record<string, string>]): Effect => factory(),
        );
        const { fake, renderer } = rendererWith(all);
        const before = fake.named("createProgram").length;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(before + all.length);
        expect(fake.named("drawArrays")).toHaveLength(all.length);
    });

    it("compiles two sobel of other settings once", () => {
        const { fake, renderer } = rendererWith([sobel(), sobel({ strength: 1, keep: 0.6 })]);
        const before = fake.named("createProgram").length;
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(before + 1);
    });

    it("declares and sends the palette of dither", () => {
        const { fake, renderer } = rendererWith([dither({ palette: ["#000", "#fff"] })]);
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        const sources = fake.named("shaderSource").map((call: { args: unknown[] }): string => call.args[1] as string);
        expect(sources.some((source: string): boolean => source.includes("uniform vec4 uPalette[2];"))).toBe(true);
        const sent = fake
            .named("uniform4fv")
            .filter((call: { args: unknown[] }): boolean => (call.args[0] as { name: string }).name === "uPalette");
        expect(sent).toHaveLength(1);
    });
});
