/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Color } from "../../src/core/color/color";
import { paintOf } from "../../src/render/paint";
import { Shader } from "../../src/render/shader";
import * as library from "../../src/shaders/index";
import { checker, dots, flowGradient, grid, noiseField, radialGlow, stripes } from "../../src/shaders/patterns";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { refNamed } from "../../src/world/registry";
import { createFakeGl } from "../webgl/fake-gl";
import "../helpers/env";

const ENTRIES = [
    ["noiseField", noiseField],
    ["flowGradient", flowGradient],
    ["stripes", stripes],
    ["checker", checker],
    ["dots", dots],
    ["grid", grid],
    ["radialGlow", radialGlow],
] as const;

/** The components of a color, from 0 to 1, rounded. */
function rgbaOf(color: Color | string): number[] {
    const parsed = typeof color === "string" ? Color.parse(color) : color;
    return [parsed.r, parsed.g, parsed.b, parsed.a].map(value => Math.round(value * 1000) / 1000);
}

describe("the patterns of /shaders", () => {
    it.each(ENTRIES)(
        "%s() is a named Shader paint, with paint() and a fallback",
        (name: string, factory: () => Shader) => {
            const paint = factory();
            expect(paint).toBeInstanceOf(Shader);
            expect(paint.name).toBe(`shaders/${name}`);
            expect(paint.fragment).toMatch(/vec4 paint\(vec2 uv, vec2 world\)/);
            expect(paintOf(paint)).toBe(paint);
            expect(paint.fallback).toBeInstanceOf(Color);
        },
    );

    it("makes a new instance at each call, with its own uniforms", () => {
        const a = stripes();
        const b = stripes();
        a.uniforms.uWidth = 30;
        expect(b.uniforms.uWidth).toBe(12);
        expect(a.fragment).toBe(b.fragment);
    });

    it("turns the options into uniforms, the colors into [r, g, b] from 0 to 1", () => {
        const band = stripes({ colors: ["#ff0000", new Color(0, 0, 1)], width: 8, angle: 0, speed: 2 });
        expect(band.uniforms).toEqual({ uColorA: [1, 0, 0], uColorB: [0, 0, 1], uWidth: 8, uAngle: 0, uSpeed: 2 });
        const field = noiseField({ colors: [[0.1, 0.2, 0.3], "white"], scale: 50, speed: 0, seed: 4 });
        expect(field.uniforms).toEqual({
            uColorA: [0.1, 0.2, 0.3],
            uColorB: [1, 1, 1],
            uScale: 50,
            uSpeed: 0,
            uSeed: 4,
        });
        expect(grid({ spacing: 10, width: 2 }).uniforms.uSpacing).toBe(10);
        expect(dots({ radius: 3 }).uniforms.uRadius).toBe(3);
        expect(checker({ size: 5 }).uniforms.uSize).toBe(5);
        expect(radialGlow({ falloff: 3 }).uniforms.uFalloff).toBe(3);
    });

    it("types the uniforms: a misspelled name does not compile", () => {
        const band = stripes();
        band.uniforms.uSpeed = 3;
        // @ts-expect-error: no such uniform
        band.uniforms.uSpeeed = 3;
        expect(band.uniforms.uSpeed).toBe(3);
    });

    it("lays the pattern in world space by default, over the shape with space: uv", () => {
        expect(stripes().fragment).toContain("dot(world, direction)");
        expect(stripes({ space: "uv" }).fragment).toContain("dot(uv, direction)");
        expect(stripes({ space: "uv" }).uniforms.uWidth).toBe(0.1);
        expect(checker({ space: "uv" }).fragment).toContain("vec2 p = uv / uSize;");
    });

    it("writes the structural options in the code: another kind is another program", () => {
        expect(noiseField({ kind: "value" }).fragment).toContain("valueNoise(vec3(p, t * 0.4))");
        expect(noiseField({ kind: "value" }).fragment).not.toContain("NOX_FBM");
        expect(noiseField({ kind: "warp" }).fragment).toContain("warp(");
        expect(flowGradient({ colors: ["red", "blue"] }).fragment).toContain("% 2");
        expect(flowGradient({ colors: ["red", "lime", "blue", "white"] }).fragment).toContain("% 4");
        const palette = flowGradient({
            palette: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.33, 0.67] },
        });
        expect(palette.fragment).toContain("NOX_PALETTE");
        expect(palette.uniforms.uColorD).toEqual([0, 0.33, 0.67]);
    });

    it("picks the fallback of each entry, which an option replaces", () => {
        expect(rgbaOf(stripes({ colors: ["#ff0000", "#0000ff"] }).fallback)).toEqual([0.5, 0, 0.5, 1]);
        expect(rgbaOf(dots({ colors: ["#ffffff", "#000000"] }).fallback)).toEqual([0, 0, 0, 1]);
        expect(rgbaOf(grid({ background: "#00ff00" }).fallback)).toEqual([0, 1, 0, 1]);
        expect(rgbaOf(radialGlow({ color: "#ffffff" }).fallback)).toEqual([1, 1, 1, 0.5]);
        expect(rgbaOf(noiseField({ colors: ["#ff0000", "#000000"] }).fallback)).toEqual([1, 0, 0, 1]);
        // the palette at t = 0: a + b cos(2π d)
        const palette = flowGradient({
            palette: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.5, 0.25] },
        });
        expect(rgbaOf(palette.fallback)).toEqual([1, 0, 0.5, 1]);
        expect(stripes({ fallback: "#123456" }).fallback).toBe("#123456");
    });

    it("refuses a color it cannot read", () => {
        expect(() => stripes({ colors: ["nope", "red"] })).toThrow("nope");
    });

    it("converts a color for a uniform with colorUniform()", () => {
        expect(library.colorUniform("#ff0000")).toEqual([1, 0, 0]);
        expect(library.colorUniform(new Color(0, 1, 0, 0.5))).toEqual([0, 1, 0]);
        expect(library.colorUniform([0.2, 0.4, 0.6, 1])).toEqual([0.2, 0.4, 0.6]);
    });

    it("exports registerShaders, which names the entries for saving", () => {
        library.registerShaders(grid);
        expect(refNamed("shaders/grid")).toBe(grid);
    });
});

describe("the patterns in the WebGL renderer", () => {
    function rendererOf(): { fake: ReturnType<typeof createFakeGl>; renderer: WebglRenderer } {
        const fake = createFakeGl();
        const canvas = document.createElement("canvas");
        canvas.width = 200;
        canvas.height = 100;
        return { fake, renderer: new WebglRenderer(canvas, fake.gl) };
    }

    it("compiles the two programs of two stripes() once, and deletes them once", () => {
        const { fake, renderer } = rendererOf();
        const before = fake.named("createProgram").length;
        renderer.setStroke(null);
        renderer.setFill(stripes());
        renderer.circle(0, 0, 5);
        renderer.setFill(stripes({ width: 30 }));
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        // the shapes and the triangles: two programs for the two instances
        expect(fake.named("createProgram")).toHaveLength(before + 2);
        // two instances are two batches
        expect(fake.named("drawArraysInstanced")).toHaveLength(2);
        const deleted = fake.named("deleteProgram").length;
        renderer.destroy();
        expect(fake.named("deleteProgram")).toHaveLength(deleted + 4);
    });

    it("compiles another program for another structural option", () => {
        const { fake, renderer } = rendererOf();
        const before = fake.named("createProgram").length;
        renderer.setStroke(null);
        renderer.setFill(stripes());
        renderer.circle(0, 0, 5);
        renderer.setFill(stripes({ space: "uv" }));
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(before + 4);
    });

    it("builds the shared programs again after a lost context", () => {
        const { fake, renderer } = rendererOf();
        const a = stripes();
        const b = stripes();
        renderer.setStroke(null);
        renderer.setFill(a);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        renderer.canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
        const restored = fake.named("createProgram").length;
        renderer.beginFrame();
        renderer.setFill(a);
        renderer.circle(0, 0, 5);
        renderer.setFill(b);
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(restored + 2);
    });
});
