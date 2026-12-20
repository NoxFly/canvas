/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Graphics } from "../../src/render/graphics";
import { normalMap, normalMapCount, normalMapOf } from "../../src/render/normal-map";
import { createRenderTexture } from "../../src/render/render-texture";
import type { GlyphRun, ParticleRun } from "../../src/render/renderer";
import { shader } from "../../src/render/shader";
import { SpriteSheet } from "../../src/render/sprite";
import { Camera } from "../../src/sketch/camera";
import type { Sketch } from "../../src/sketch/sketch";
import {
    INSTANCE_FLOATS,
    InstanceBatch,
    InstanceKind,
    NO_NORMAL,
    NORMAL_SHIFT,
    PAINT_SHIFT,
    packRgba,
    UNIT_SHIFT,
} from "../../src/webgl/instance-batch";
import { type Lighting, type LightingOptions, lighting } from "../../src/webgl/lighting";
import { MeshBatch } from "../../src/webgl/mesh-batch";
import { createTarget } from "../../src/webgl/post-process";
import { MESH_NORMAL_UNIT, UNITS, type UnitRange } from "../../src/webgl/shaders";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createWorld } from "../../src/world/world";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

/** A canvas of this size, as an image or as the canvas of a sketch. */
function canvasOf(width = 200, height = 100): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

interface Lit {
    fake: FakeGl;
    renderer: WebglRenderer;
    lights: Lighting;
    camera: Camera;
    sketch: Sketch;
}

/** A WebGL renderer on a fake context, lit by `lighting(options)`, with a main camera on a 200 × 100 canvas. */
function lit(options: LightingOptions = {}, ratio = 1): Lit {
    const fake = createFakeGl();
    const renderer = new WebglRenderer(canvasOf(), fake.gl);
    const lights = lighting(options);
    const camera = new Camera();
    camera.setScreen(200, 100, true, "center");
    const sketch = { renderer, pixelRatio: ratio, camera } as unknown as Sketch;
    lights.install(sketch);
    return { fake, renderer, lights, camera, sketch };
}

/** One frame: the lights are placed, `draw` draws the world, the effects run. */
function frame(setup: Lit, draw: (renderer: WebglRenderer) => void = (): void => {}): void {
    setup.renderer.beginFrame();
    setup.lights.beforeDraw({} as Graphics, setup.camera, setup.sketch);
    draw(setup.renderer);
    setup.renderer.endFrame();
}

/** The fields of the packed kind of the instance `index` of the first batch sent. */
function packed(
    fake: FakeGl,
    index: number,
    upload = 0,
): { kind: number; unit: number; paint: number; normal: number } {
    const value = fake.uploads[upload]?.[index * INSTANCE_FLOATS + 13] as number;
    return {
        kind: value & 7,
        unit: (value >> UNIT_SHIFT) & 7,
        paint: (value >> PAINT_SHIFT) & 3,
        normal: value >> NORMAL_SHIFT,
    };
}

/** The fragment shaders of the programs used to draw (the ones that drew instances, triangles or a pass), in order. */
function usedFragments(fake: FakeGl): string[] {
    const sources = new Map<unknown, string>();
    const fragments = new Map<unknown, string>();

    for (const call of fake.calls) {
        if (call.name === "shaderSource") {
            sources.set(call.args[0], call.args[1] as string);
        } else if (call.name === "attachShader") {
            const source = sources.get(call.args[1]) ?? "";

            if (source.includes("outColor")) {
                fragments.set(call.args[0], source);
            }
        }
    }

    const used: string[] = [];
    let current: unknown = null;

    for (const call of fake.calls) {
        if (call.name === "useProgram") {
            current = call.args[0];
        } else if (["drawArraysInstanced", "drawElements", "drawArrays"].includes(call.name)) {
            used.push(fragments.get(current) ?? "");
        }
    }

    return used;
}

const declared: object[] = [];

/** Declares a normal map, to be taken back after the test: the registry is shared. */
function declare(...args: Parameters<typeof normalMap>): void {
    normalMap(...args);
    declared.push(args[0]);
}

afterEach(() => {
    for (const target of declared.splice(0)) {
        normalMap(target as HTMLCanvasElement, null);
    }
});

describe("normalMap()", () => {
    it("declares a normal map on the picture of an image, a sheet or a render texture, and takes it back", () => {
        const image = canvasOf(16, 16);
        const normals = canvasOf(8, 8);
        const before = normalMapCount();
        declare(image, normals, { format: "directx" });
        expect(normalMapOf(image)).toEqual({ normals, format: "directx" });

        const sheet = SpriteSheet.grid(canvasOf(32, 16), { frameWidth: 16, frameHeight: 16 });
        declare(sheet, normals);
        expect(normalMapOf(sheet.image)?.format).toBe("opengl");

        const texture = createRenderTexture(8, 8);
        declare(texture, createRenderTexture(8, 8));
        expect(normalMapOf(texture)?.normals).toBeInstanceOf(HTMLCanvasElement);
        expect(normalMapCount()).toBe(before + 3);

        // declared again: replaced, not counted twice
        declare(image, normals);
        expect(normalMapCount()).toBe(before + 3);
        normalMap(image, null);
        normalMap(image, null);
        expect(normalMapOf(image)).toBeNull();
        expect(normalMapCount()).toBe(before + 2);
    });

    it("declares it on the sheet of a tileset", () => {
        const sheet = SpriteSheet.grid(canvasOf(32, 16), { frameWidth: 16, frameHeight: 16 });
        const normals = canvasOf(32, 16);
        declare({ sheet }, normals);
        expect(normalMapOf(sheet.image)?.normals).toBe(normals);
    });

    it("warns once about an atlas whose frames are stored rotated", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const sheet = new SpriteSheet(canvasOf(32, 32), [{ x: 0, y: 0, width: 16, height: 8, rotated: true }]);
        declare(sheet, canvasOf(32, 32));
        expect(warn.mock.calls.some(call => String(call[0]).includes("rotated"))).toBe(true);
        warn.mockRestore();
    });
});

describe("the G-buffer of normals, off", () => {
    it("is not made without a normal map, nor a light with a height: nothing changes", () => {
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100 });
        const programs = setup.fake.named("createProgram").length;
        frame(setup, renderer => renderer.image(canvasOf(8, 8), 0, 0, 8, 8, true));
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);
        const attachments = setup.fake.named("framebufferTexture2D").map(call => call.args[1]);
        expect(attachments).not.toContain(setup.fake.gl.COLOR_ATTACHMENT1);
        // the program of the lighting only
        expect(setup.fake.named("createProgram").length).toBe(programs + 1);
        expect(packed(setup.fake, 0).normal).toBe(0);
    });

    it("is not made with normal maps while no light has a height, and says so once", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const image = canvasOf(8, 8);
        declare(image, canvasOf(8, 8));
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100 });
        frame(setup, renderer => renderer.image(image, 0, 0, 8, 8, true));
        frame(setup);
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);
        expect(warn.mock.calls.filter(call => String(call[0]).includes("height"))).toHaveLength(1);
        warn.mockRestore();
    });

    it("is never made with normals: false", () => {
        declare(canvasOf(8, 8), canvasOf(8, 8));
        const setup = lit({ normals: false });
        setup.lights.add({ x: 0, y: 0, radius: 100, height: 20 });
        frame(setup);
        expect(setup.fake.named("drawBuffers")).toHaveLength(0);
    });
});

describe("the G-buffer of normals, on", () => {
    it("is made with a normal map and a light with a height: a second attachment, two more programs", () => {
        const image = canvasOf(8, 8);
        declare(image, canvasOf(8, 8));
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100, height: 25 });
        const programs = setup.fake.named("createProgram").length;
        frame(setup, renderer => renderer.image(image, 0, 0, 8, 8, true));
        const gl = setup.fake.gl;
        const attachments = setup.fake.named("framebufferTexture2D").map(call => call.args[1]);
        expect(attachments).toContain(gl.COLOR_ATTACHMENT1);
        expect(setup.fake.named("drawBuffers")[0]?.args[0]).toEqual([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        // the lighting, the instances and the triangles that write normals
        expect(setup.fake.named("createProgram").length).toBe(programs + 3);
        // the lighting reads them
        const has = setup.fake
            .named("uniform1f")
            .find(call => (call.args[0] as { name: string }).name === "uHasNormals");
        expect(has?.args[1]).toBe(1);
    });

    it("is made with normals: true, without a normal map", () => {
        const setup = lit({ normals: true });
        frame(setup, renderer => renderer.circle(0, 0, 10));
        expect(setup.fake.named("drawBuffers").length).toBeGreaterThan(0);
    });

    it("goes away when the lights lose their height", () => {
        declare(canvasOf(8, 8), canvasOf(8, 8));
        const setup = lit();
        const lamp = setup.lights.add({ x: 0, y: 0, radius: 100, height: 25 });
        frame(setup, renderer => renderer.circle(0, 0, 10));
        lamp.height = null;
        const calls = setup.fake.calls.length;
        frame(setup, renderer => renderer.circle(0, 0, 10));
        const after = setup.fake.calls.slice(calls);
        expect(after.some(call => call.name === "drawBuffers")).toBe(false);
        expect(after.some(call => call.name === "deleteTexture")).toBe(true);
    });

    it("packs the unit and the convention of the normal map of an image, and none for its shadow", () => {
        const image = canvasOf(8, 8);
        const other = canvasOf(8, 8);
        declare(image, canvasOf(8, 8));
        declare(other, canvasOf(8, 8), { format: "directx" });
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100, height: 25 });

        frame(setup, renderer => {
            renderer.circle(0, 0, 5);
            renderer.image(image, 0, 0, 8, 8, true);
            renderer.image(other, 0, 0, 8, 8, true);
            renderer.setShadow("#000000", 0, 4, 4);
            renderer.image(image, 0, 0, 8, 8, true);
        });

        // a shape: flat
        expect(packed(setup.fake, 0).normal).toBe(0);
        // the image on unit 0, its normal map on unit 1, read up the picture
        expect(packed(setup.fake, 1)).toEqual({ kind: InstanceKind.Image, unit: 0, paint: 0, normal: 1 + 1 });
        // the second one on unit 2, its normal map on unit 3, read down the picture
        expect(packed(setup.fake, 2)).toEqual({ kind: InstanceKind.Image, unit: 2, paint: 0, normal: 1 + 8 + 3 });
        // its shadow writes no normal
        expect(packed(setup.fake, 3)).toEqual({ kind: InstanceKind.Mask, unit: 0, paint: 0, normal: NO_NORMAL });
        expect(packed(setup.fake, 4).normal).toBe(1 + 1);
    });

    it("sends the normal maps as they are: not multiplied by their alpha, without a color conversion", () => {
        const image = canvasOf(8, 8);
        declare(image, canvasOf(8, 8));
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100, height: 25 });
        frame(setup, renderer => renderer.image(image, 0, 0, 8, 8, true));
        const gl = setup.fake.gl;
        const stores = setup.fake.named("pixelStorei").map(call => call.args);
        expect(stores).toContainEqual([gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false]);
        expect(stores).toContainEqual([gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE]);
        // put back for the colors
        expect(stores.at(-1)).toEqual([gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL]);
    });

    it("draws with programs that write the normals, and only colors in another blend mode", () => {
        const setup = lit({ normals: true });
        const paint = shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }" });
        const calls = setup.fake.calls.length;

        frame(setup, renderer => {
            renderer.circle(0, 0, 5);
            renderer.setFill(paint);
            renderer.rect(0, 0, 10, 10);
            renderer.triangle(0, 0, 10, 0, 0, 10);
            renderer.setFill("#ffffff");
            renderer.setBlendMode("lighter");
            renderer.circle(0, 0, 5);
        });

        const gl = setup.fake.gl;
        const fragments = usedFragments(setup.fake);
        const scene = fragments.filter(source => !source.includes("vec4 effect(vec2"));
        // the circle and the rectangle of the shader in one batch, the triangle of the shader, the glow
        expect(scene).toHaveLength(3);
        expect(scene.filter(source => source.includes("vec4 paint(vec2 uv"))).toHaveLength(2);

        for (const source of scene) {
            expect(source).toContain("#define NOX_NORMALS");
            expect(source).toContain("layout(location = 1) out vec4 outNormal");
        }

        const buffers = setup.fake.calls.slice(calls).filter(call => call.name === "drawBuffers");
        expect(buffers.at(-1)?.args[0]).toEqual([gl.COLOR_ATTACHMENT0, gl.NONE]);
    });

    it("gives the particles a flat normal, and none under an additive blend", () => {
        const run: ParticleRun = {
            count: 2,
            xs: new Float32Array([0, 10]),
            ys: new Float32Array([0, 10]),
            cos: new Float32Array([1, 1]),
            sin: new Float32Array(2),
            sizes: new Float32Array([4, 4]),
            stretches: new Float32Array([8, 8]),
            colors: new Uint32Array(2).fill(packRgba(255, 128, 0, 255)),
            shape: "circle",
            softness: 0,
        };
        const setup = lit({ normals: true });
        const gl = setup.fake.gl;

        frame(setup, renderer => {
            renderer.particles(run);
        });

        expect(packed(setup.fake, 1).normal).toBe(0);
        const lastBuffers = (): unknown => setup.fake.calls.filter(call => call.name === "drawBuffers").at(-1)?.args[0];
        expect(lastBuffers()).toEqual([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

        frame(setup, renderer => {
            renderer.setBlendMode("lighter");
            renderer.particles(run);
            renderer.setBlendMode("source-over");
        });

        expect(lastBuffers()).toEqual([gl.COLOR_ATTACHMENT0, gl.NONE]);
    });

    it("gives the textured particles a flat normal, even when their picture has a normal map", () => {
        const image = canvasOf(16, 16);
        declare(image, canvasOf(16, 16));
        const run: ParticleRun = {
            count: 2,
            xs: new Float32Array([0, 10]),
            ys: new Float32Array([0, 10]),
            cos: new Float32Array([1, 1]),
            sin: new Float32Array(2),
            sizes: new Float32Array([4, 4]),
            stretches: new Float32Array(2),
            colors: new Uint32Array(2).fill(packRgba(255, 255, 255, 255)),
            shape: "sprite",
            softness: 0,
            image,
            rects: new Float32Array([0, 0, 16, 16]),
            frames: new Uint16Array(2),
        };
        const setup = lit({ normals: true });
        const gl = setup.fake.gl;

        frame(setup, renderer => {
            renderer.particles(run);
        });

        const sprite = packed(setup.fake, 1);
        expect(sprite.kind).toBe(InstanceKind.Image);
        expect(sprite.normal).toBe(0);
        const buffers = setup.fake.calls.filter(call => call.name === "drawBuffers").at(-1)?.args[0];
        expect(buffers).toEqual([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

        for (const source of usedFragments(setup.fake).filter(source => !source.includes("vec4 effect(vec2"))) {
            expect(source).toContain("layout(location = 1) out vec4 outNormal");
        }
    });

    it("gives the glyphs of a bitmap font a flat normal, and their shadows none", () => {
        const run: GlyphRun = {
            count: 1,
            pages: [canvasOf(16, 16)],
            pageOf: [0],
            boxes: [0, 0, 8, 8],
            crops: [0, 0, 8, 8],
            color: null,
        };
        const setup = lit({ normals: true });

        frame(setup, renderer => {
            renderer.setShadow("#000000", 0, 2, 2);
            renderer.glyphs(run);
        });

        expect(packed(setup.fake, 0).normal).toBe(NO_NORMAL);
        expect(packed(setup.fake, 1)).toMatchObject({ kind: InstanceKind.Image, normal: 0 });
        const fragments = usedFragments(setup.fake).filter(source => !source.includes("vec4 effect(vec2"));
        expect(fragments[0]).toContain("layout(location = 1) out vec4 outNormal");
    });

    it("gives the glyphs of a distance field a flat normal, and their shadows none", () => {
        const run: GlyphRun = {
            count: 1,
            pages: [canvasOf(16, 16)],
            pageOf: [0],
            boxes: [0, 0, 8, 8],
            crops: [0, 0, 8, 8],
            color: null,
            field: { channels: 3, range: 4, dilate: 0 },
        };
        const setup = lit({ normals: true });

        frame(setup, renderer => {
            renderer.setShadow("#000000", 2, 2, 2);
            renderer.glyphs(run);
        });

        expect(packed(setup.fake, 0)).toMatchObject({ kind: InstanceKind.Field, normal: NO_NORMAL });
        expect(packed(setup.fake, 1)).toMatchObject({ kind: InstanceKind.Field, normal: 0 });
        const fragments = usedFragments(setup.fake).filter(source => !source.includes("vec4 effect(vec2"));
        expect(fragments[0]).toContain("layout(location = 1) out vec4 outNormal");
        expect(fragments[0]).toContain("vec4 fieldColor(");
    });

    it("binds the normal map of a textured mesh on its own unit", () => {
        const image = canvasOf(8, 8);
        declare(image, canvasOf(8, 8), { format: "directx" });
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 100, height: 25 });
        frame(setup, renderer =>
            renderer.mesh({ vertices: [0, 0, 10, 0, 0, 10], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] }, image),
        );
        const gl = setup.fake.gl;
        const units = setup.fake.named("activeTexture").map(call => call.args[0]);
        expect(units).toContain(gl.TEXTURE0 + MESH_NORMAL_UNIT);
        const kind = setup.fake
            .named("uniform1i")
            .find(call => (call.args[0] as { name: string }).name === "uMeshNormalKind");
        expect(kind?.args[1]).toBe(2);
    });

    it("clears the normals with the colors", () => {
        const setup = lit({ normals: true });

        frame(setup, renderer => {
            renderer.setBlendMode("lighter");
            renderer.circle(0, 0, 5);
            renderer.clear();
        });

        const gl = setup.fake.gl;
        const index = setup.fake.calls.findIndex(call => call.name === "clear");
        const before = setup.fake.calls.slice(0, index).filter(call => call.name === "drawBuffers");
        expect(before.at(-1)?.args[0]).toEqual([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    });
});

describe("the lights in relief", () => {
    it("sends a fourth vec4 per light: its height in device pixels, its reflection", () => {
        const setup = lit({}, 2);
        setup.camera.zoom = 1.5;
        setup.lights.add({ x: 0, y: 0, radius: 40, height: 10, specular: 0.5, shininess: 8 });
        frame(setup);
        const lights = Array.from(setup.fake.named("uniform4fv")[0]?.args[1] as Float32Array);
        // zoom 1.5 × 2 device pixels per CSS pixel
        expect(lights.slice(12, 16)).toEqual([30, 0.5, 8, 0]);
        expect(lights[2]).toBe(120);
    });

    it("shows the normals instead of the light, with its G-buffer", () => {
        const setup = lit();
        setup.lights.showNormals = true;
        frame(setup);
        const show = setup.fake
            .named("uniform1f")
            .find(call => (call.args[0] as { name: string }).name === "uShowNormals");
        expect(show?.args[1]).toBe(1);
        expect(setup.fake.named("drawBuffers").length).toBeGreaterThan(0);
    });

    it("is an effect of the whole screen", () => {
        const setup = lit();
        frame(setup);
        const fragment = usedFragments(setup.fake).find(source => source.includes("vec4 effect(vec2"));
        expect(fragment).toContain("uniform sampler2D uNormals");
    });
});

describe("the occluders that do not shade their own face", () => {
    it("groups the sides of a convex occluder, and joins the loose segments", () => {
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 300 });
        setup.camera.rotation = 0.5;
        setup.lights.boxes = [-10, -5, 10, 5, 20, 20, 30, 30];
        setup.lights.segments = [0, 0, 20, 0, 0, 0, 0, 20];
        frame(setup);
        const runs = Array.from(setup.fake.named("uniform4fv")[3]?.args[1] as Float32Array);
        // two diamonds of four sides, then two loose segments in one run
        expect(runs.slice(0, 6)).toEqual([0, 4, 4, 4, 8, -2]);
        const count = setup.fake
            .named("uniform1f")
            .find(call => (call.args[0] as { name: string }).name === "uPolygonCount");
        expect(count?.args[1]).toBe(3);
    });

    it("makes a box turned by its body or by its own angle a convex occluder", () => {
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 300 });
        const world = createWorld();
        world.spawn({ x: 0, y: 0, rotation: 0.4, shape: { type: "rect", width: 20, height: 10 }, body: "static" });
        world.spawn({
            x: 40,
            y: 0,
            shape: { type: "rect", width: 10, height: 10 },
            collider: { type: "box", width: 10, height: 10, angle: 0.3 },
            body: "static",
        });
        setup.lights.occludeWorld(world);
        frame(setup);
        const value = (name: string): unknown =>
            setup.fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === name)?.args[1];
        const runs = Array.from(setup.fake.named("uniform4fv")[3]?.args[1] as Float32Array);
        expect(value("uBoxCount")).toBe(0);
        expect(value("uPolygonCount")).toBe(2);
        expect(runs.slice(0, 4)).toEqual([0, 4, 4, 4]);
        // the first corner of the turned box: (-10, -5) turned by 0.4, on the canvas of 200 × 100, Y up
        const segments = Array.from(setup.fake.named("uniform4fv")[2]?.args[1] as Float32Array);
        const cornerX = -10 * Math.cos(0.4) + 5 * Math.sin(0.4);
        const cornerY = -10 * Math.sin(0.4) - 5 * Math.cos(0.4);
        expect(segments[0]).toBeCloseTo(100 + cornerX, 4);
        expect(segments[1]).toBeCloseTo(50 + cornerY, 4);
    });

    it("leaves out the colliders that no light seen on the screen can reach", () => {
        const setup = lit();
        setup.lights.add({ x: 0, y: 0, radius: 50 });
        const world = createWorldWith([
            [0, 0],
            [5000, 0],
        ]);
        setup.lights.occludeWorld(world);
        frame(setup);
        const count = setup.fake
            .named("uniform1f")
            .find(call => (call.args[0] as { name: string }).name === "uBoxCount");
        expect(count?.args[1]).toBe(1);
    });
});

describe("the texture units", () => {
    it("stay under 16, and share a unit only by a documented exclusion", () => {
        const ranges = Object.entries(UNITS) as [string, UnitRange][];

        for (const [name, range] of ranges) {
            expect(range.first + range.count, name).toBeLessThanOrEqual(15);

            for (const [other, against] of ranges) {
                const overlap =
                    range.first < against.first + against.count && against.first < range.first + range.count;
                const shared = range.shares === other || against.shares === name;

                if (other !== name && overlap && !shared) {
                    expect.unreachable(`${name} and ${other} share a unit`);
                }
            }
        }

        expect(MESH_NORMAL_UNIT).toBe(13);
    });
});

describe("the data of the batches", () => {
    it("packs the normal of an instance past its paints", () => {
        const batch = new InstanceBatch();
        batch.add(InstanceKind.Image, 3, 0, [1, 0, 0, 1, 0, 0], 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 12);
        expect(batch.data[13]).toBe(InstanceKind.Image + (3 << UNIT_SHIFT) + (12 << NORMAL_SHIFT));
    });

    it("marks the vertices of a shadow", () => {
        const mesh = new MeshBatch();
        mesh.vertex(0, 0, 0, 1, 0, 0, 1, 2);
        mesh.shadow = true;
        mesh.vertex(0, 0, 0, 1, 0, 0, 1, 2);
        const words = new Uint32Array(mesh.vertexData.buffer, 0, 14);
        expect([(words[6] as number) >>> 16, (words[13] as number) >>> 16]).toEqual([0, 1]);
    });

    it("makes a target with a second attachment for the normals", () => {
        const fake = createFakeGl();
        const target = createTarget(fake.gl, 4, 4, { normals: true });
        expect(target?.normals).not.toBeNull();
        expect(fake.named("drawBuffers")).toHaveLength(1);
        expect(createTarget(fake.gl, 4, 4)?.normals).toBeNull();
    });

    it("leaves none of the textures of a target bound: a scene drawn into it would read what it writes", () => {
        const fake = createFakeGl();
        createTarget(fake.gl, 4, 4, { normals: true });
        const binds = fake.named("bindTexture");
        expect(binds.length).toBeGreaterThan(0);
        expect(binds.at(-1)?.args[1]).toBeNull();
    });
});

/** A world with a static box of 10 × 10 at each point. */
function createWorldWith(points: [number, number][]): ReturnType<typeof createWorld> {
    const world = createWorld();

    for (const [x, y] of points) {
        world.spawn({ x, y, shape: { type: "rect", width: 10, height: 10 }, body: "static" });
    }

    return world;
}
