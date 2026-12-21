/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import type { Graphics } from "../../src/render/graphics";
import { normalMapCount } from "../../src/render/normal-map";
import { type Shader, shader } from "../../src/render/shader";
import { Camera } from "../../src/sketch/camera";
import type { Sketch } from "../../src/sketch/sketch";
import { type Lighting, type LightingOptions, lighting } from "../../src/webgl/lighting";
import { paintHasNormal } from "../../src/webgl/shaders";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

// The counter of the paints with a normal() is shared by the whole file: the tests that need it at 0 come first.

const FLAT = "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }";
const RIDGES = `
float ridge(vec2 uv) { return sin(uv.x * 40.0) * 0.5; }
vec4 paint(vec2 uv, vec2 world) { return vec4(0.6, 0.3, 0.2, 1.0); }
vec3 normal(vec2 uv, vec2 world) {
    float dx = ridge(uv + vec2(0.001, 0.0)) - ridge(uv - vec2(0.001, 0.0));
    return vec3(-dx, 0.0, 0.02);
}`;

interface Lit {
    fake: FakeGl;
    renderer: WebglRenderer;
    lights: Lighting;
    camera: Camera;
    sketch: Sketch;
}

/** A WebGL renderer on a fake context, lit by `lighting(options)` with one light at the given height. */
function lit(options: LightingOptions = {}, height: number | null = 30): Lit {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const fake = createFakeGl();
    const renderer = new WebglRenderer(canvas, fake.gl);
    const lights = lighting(options);
    lights.add({ x: 0, y: 0, radius: 100, height });
    const camera = new Camera();
    camera.setScreen(200, 100, true, "center");
    const sketch = { renderer, pixelRatio: 1, camera } as unknown as Sketch;
    lights.install(sketch);
    return { fake, renderer, lights, camera, sketch };
}

/** One frame where a rectangle, a circle with a stroke and a path are painted with `paint`. */
function frame(setup: Lit, paint: Shader): void {
    setup.renderer.beginFrame();
    setup.lights.beforeDraw({} as Graphics, setup.camera, setup.sketch);
    setup.renderer.setFill(paint);
    setup.renderer.rect(-20, -10, 40, 20);
    setup.renderer.setStroke(paint);
    setup.renderer.setLineWidth(4);
    setup.renderer.circle(30, 0, 10);
    setup.renderer.triangle(0, 0, 10, 0, 0, 10);
    setup.renderer.endFrame();
}

/** The fragment shaders given to the fake context. */
function fragments(fake: FakeGl): string[] {
    return fake
        .named("shaderSource")
        .map(call => call.args[1] as string)
        .filter(source => source.includes("outColor"));
}

describe("normal() of a shader paint", () => {
    it("is found in the code: vec3 normal(vec2, vec2), whatever the spaces and the names", () => {
        expect(paintHasNormal(RIDGES)).toBe(true);
        expect(paintHasNormal("vec3   normal ( vec2 a,vec2 b ) { return vec3(0.0); }")).toBe(true);
        expect(paintHasNormal(FLAT)).toBe(false);
        expect(paintHasNormal("vec3 normalAt(vec2 uv, vec2 world) { return vec3(0.0); }")).toBe(false);
        expect(paintHasNormal("vec3 bumpNormal(vec2 uv, vec2 world) { return vec3(0.0); }")).toBe(false);
        expect(paintHasNormal("vec3 normal(vec2 uv) { return vec3(0.0); }")).toBe(false);
        expect(paintHasNormal("float normal(vec2 uv, vec2 world) { return 0.0; }")).toBe(false);
    });

    it("leaves a paint without it as it was: no G-buffer in auto, no program more, a flat normal", () => {
        expect(normalMapCount()).toBe(0);
        const setup = lit();
        const paint = shader({ fragment: FLAT });
        frame(setup, paint);
        frame(setup, paint);
        expect(normalMapCount()).toBe(0);
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);

        const on = lit({ normals: true });
        frame(on, paint);
        const programs = on.fake.named("createProgram").length;
        frame(on, paint);
        expect(on.fake.named("createProgram")).toHaveLength(programs);

        for (const source of fragments(on.fake)) {
            expect(source).not.toContain("shaderNormal");
            expect(source).not.toContain("paintNormal");
        }

        const variants = fragments(on.fake).filter(source => source.includes("#define NOX_NORMALS"));
        expect(variants.some(source => source.includes("surface = shapeNormal(color.a);"))).toBe(true);
        expect(variants.some(source => source.includes("surface = meshNormal(false, vEdge.xy, color.a);"))).toBe(true);
        expect(variants.every(source => source.includes("outNormal = surface;"))).toBe(true);
    });

    it("turns the G-buffer on from the next frame, in auto, under a light with a height", () => {
        const before = normalMapCount();
        const setup = lit();
        const paint = shader({ fragment: RIDGES });
        frame(setup, paint);
        expect(normalMapCount()).toBe(before + 1);
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);
        frame(setup, paint);
        const gl = setup.fake.gl;
        expect(setup.fake.named("drawBuffers")[0]?.args[0]).toEqual([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    });

    it("is not asked for by its light when the light has no height", () => {
        const setup = lit({}, null);
        const paint = shader({ fragment: RIDGES });
        frame(setup, paint);
        frame(setup, paint);
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);
    });

    it("is written by the variants of the G-buffer only, for the shapes and for the paths", () => {
        const setup = lit({ normals: true });
        const paint = shader({ fragment: RIDGES });
        frame(setup, paint);
        const own = fragments(setup.fake).filter(source => source.includes("vec3 normal(vec2 uv"));
        // the plain programs and their variants, for the instances and for the triangles
        expect(own).toHaveLength(4);
        const variants = own.filter(source => source.includes("#define NOX_NORMALS"));
        expect(variants).toHaveLength(2);

        for (const source of variants) {
            expect(source).toContain("vec4 shaderNormal(vec2 at, vec4 box, vec2 q, float coverage)");
            expect(source).toContain("vec4 paintNormal(int slot, float coverage)");
        }

        const [shapes, paths] = variants as [string, string];
        // the fill, then the stroke over it, as the colors; flat for a glyph of a distance field; none for a shadow
        expect(shapes).toContain("vec4 surface;");
        expect(shapes).toContain("surface = (vPaint & 1) != 0 ? paintNormal(0, color.a) : flatNormal(color.a);");
        expect(shapes).toContain("surface = shapeNormal(color.a);");
        expect(shapes).toContain("surface = edge + surface * (1.0 - stroke.a);");
        expect(shapes).toMatch(/surface = vNormal == \d+ \? vec4\(0\.0\) : surface;/);
        expect(shapes).toContain("outNormal = surface;");
        expect(shapes).toContain("gShapeLocal = p;");
        expect(paths).toContain("paintNormal(vSlot - 1, color.a)");

        // the code of the normal is only there where the G-buffer is: under its #ifdef
        for (const source of own) {
            const at = source.indexOf("vec4 shaderNormal(");
            const guard = source.lastIndexOf("#ifdef NOX_NORMALS", at);
            expect(guard).toBeGreaterThan(-1);
            expect(source.lastIndexOf("#endif", at)).toBeLessThan(guard);
        }
    });

    it("shares the programs of one source, as any shader", () => {
        const setup = lit({ normals: true });
        frame(setup, shader({ fragment: RIDGES }));
        const programs = setup.fake.named("createProgram").length;
        frame(setup, shader({ fragment: RIDGES }));
        expect(setup.fake.named("createProgram")).toHaveLength(programs);
    });
});
