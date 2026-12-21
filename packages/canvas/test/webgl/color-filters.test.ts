/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { grayscale, invert } from "../../src/filters/index";
import { filterChain } from "../../src/render/filter";
import { COLOR_FILTER, createMeshProgram, createShapeProgram } from "../../src/webgl/shaders";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl, type GlCall } from "./fake-gl";
import "../helpers/env";

let fake: FakeGl;
let renderer: WebglRenderer;

beforeEach(() => {
    fake = createFakeGl();
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    renderer = new WebglRenderer(canvas, fake.gl);
    renderer.beginFrame();
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** How many instances each draw call drew. */
function draws(): number[] {
    return fake.named("drawArraysInstanced").map((call: GlCall): number => call.args[3] as number);
}

/** The values given to a uniform, call after call. */
function uniform(method: string, name: string): unknown[][] {
    return fake
        .named(method)
        .filter((call: GlCall): boolean => (call.args[0] as { name: string } | null)?.name === name)
        .map((call: GlCall): unknown[] => call.args.slice(1));
}

describe("WebglRenderer color filters", () => {
    it("draws a filtered shape in the same pass, with no framebuffer: a matrix in the shader", () => {
        const before = fake.named("bindFramebuffer").length;
        renderer.setFilter(filterChain([grayscale()]));
        renderer.circle(10, 10, 5);
        renderer.rect(0, 0, 4, 4);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
        expect(fake.named("bindFramebuffer")).toHaveLength(before);
        const [matrix] = uniform("uniformMatrix3fv", "uColorMatrix");
        const columns = Array.from(matrix?.[1] as Float32Array).map((value: number): number => +value.toFixed(4));
        expect(columns).toEqual([0.2126, 0.2126, 0.2126, 0.7152, 0.7152, 0.7152, 0.0722, 0.0722, 0.0722]);
        expect(Array.from(uniform("uniform4fv", "uColorOffset")[0]?.[0] as Float32Array)).toEqual([0, 0, 0, 1]);
        expect(uniform("uniform4f", "uColorBias")).toEqual([[0, 0, 0, 1]]);
    });

    it("cuts the batch where the filter changes, not between two shapes of the same filter", () => {
        const gray = filterChain([grayscale()]);
        renderer.circle(0, 0, 5);
        renderer.setFilter(gray);
        renderer.circle(0, 0, 5);
        renderer.save();
        renderer.circle(0, 0, 5);
        renderer.restore();
        renderer.setFilter(null);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([1, 2, 1]);
        expect(uniform("uniform4f", "uColorBias").map((values: unknown[]): unknown => values[3])).toEqual([0, 1, 0]);
    });

    it("cuts it too when the same filter has other values", () => {
        const filter = grayscale(1);
        const chain = filterChain([filter]);
        renderer.setFilter(chain);
        renderer.circle(0, 0, 5);
        filter.uniforms.uAmount = 0.5;
        renderer.setFilter(chain);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1]);
        const reds = uniform("uniformMatrix3fv", "uColorMatrix").map((values: unknown[]): number => {
            return (values[1] as Float32Array)[0] ?? 0;
        });
        expect(reds[0]).toBeCloseTo(0.2126, 4);
        expect(reds[1]).toBeCloseTo(0.6063, 4);
    });

    it("leaves the background unfiltered, and a filter that changes nothing costs nothing", () => {
        renderer.setFilter(filterChain([invert()]));
        renderer.background("#336");
        renderer.circle(0, 0, 5);
        renderer.setFilter(filterChain([invert(0)]));
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1, 1]);
        expect(uniform("uniform4f", "uColorBias").map((values: unknown[]): unknown => values[3])).toEqual([0, 1, 0]);
    });
});

describe("WebglRenderer blend modes", () => {
    it("reads the aliases normal and add", () => {
        renderer.setBlendMode("add");
        renderer.circle(0, 0, 5);
        renderer.setBlendMode("normal");
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1]);
        const funcs = fake.named("blendFuncSeparate");
        expect(funcs).toHaveLength(2);
        expect(funcs[0]?.args[1]).toBe(fake.gl.ONE);
        expect(funcs[1]?.args[1]).toBe(fake.gl.ONE_MINUS_SRC_ALPHA);
    });

    it("draws exclusion with a blend function, darken and lighten with MIN and MAX, without a warning", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const gl = fake.gl;

        for (const mode of ["exclusion", "darken", "lighten", "source-over"] as const) {
            renderer.setBlendMode(mode);
            renderer.circle(0, 0, 5);
        }

        renderer.endFrame();
        expect(warn).not.toHaveBeenCalled();
        const funcs = fake.named("blendFuncSeparate").map((call: GlCall): unknown[] => call.args);
        expect(funcs[0]).toEqual([gl.ONE_MINUS_DST_COLOR, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_ALPHA]);
        const equations = fake.named("blendEquationSeparate").map((call: GlCall): unknown[] => call.args);
        expect(equations).toEqual([
            [gl.FUNC_ADD, gl.FUNC_ADD],
            [gl.MIN, gl.FUNC_ADD],
            [gl.MAX, gl.FUNC_ADD],
            [gl.FUNC_ADD, gl.FUNC_ADD],
        ]);
        // what darken leaves transparent is white: the smallest color then keeps the backdrop
        expect(uniform("uniform4f", "uColorBias")).toEqual([
            [0, 0, 0, 0],
            [1, 1, 1, 0],
            [0, 0, 0, 0],
            [0, 0, 0, 0],
        ]);
    });
});

describe("the contract of the programs that draw into the scene", () => {
    const custom = { declarations: "", code: "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }" };

    it("filters the color once, where main ends, with no early return, in each program and variant", () => {
        const gl = createFakeGl();

        for (const glsl of [null, custom]) {
            for (const normals of [false, true]) {
                createShapeProgram(gl.gl, glsl, normals);
                createMeshProgram(gl.gl, glsl, normals);
            }
        }

        const fragments = gl
            .named("shaderSource")
            .map((call: GlCall): string => call.args[1] as string)
            .filter((source: string): boolean => source.includes("outColor"));
        expect(fragments).toHaveLength(8);

        for (const source of fragments) {
            const main = source.slice(source.indexOf("void main()"));
            expect(source).toContain(COLOR_FILTER);
            expect(main.split("outColor =")).toHaveLength(2);
            expect(main).toContain("outColor = colorFilter(color);");
            expect(main).not.toMatch(/\breturn\b/);
            expect(source).toContain("vec2 frag = gl_FragCoord.xy + uOrigin;");
        }
    });
});
