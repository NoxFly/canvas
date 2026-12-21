/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Color } from "../../src/core/color/color";
import { measureContext } from "../../src/render/canvas-factory";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { Gradient, Pattern } from "../../src/render/gradient";
import { Path } from "../../src/render/path";
import { createRenderTexture } from "../../src/render/render-texture";
import { ShapeKind, type ShapeRun } from "../../src/render/renderer";
import { type Shader, shader } from "../../src/render/shader";
import { webgl } from "../../src/webgl/index";
import {
    FILL_PAINT,
    INSTANCE_FLOATS,
    InstanceKind,
    packRgba,
    SHARP_EDGES,
    STROKE_PAINT,
} from "../../src/webgl/instance-batch";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

function canvasOf(width = 200, height = 100): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

let fake: FakeGl;
let renderer: WebglRenderer;

/** The draw calls so far: how many instances each one drew. */
function draws(): number[] {
    return fake.named("drawArraysInstanced").map(call => call.args[3] as number);
}

beforeEach(() => {
    fake = createFakeGl();
    renderer = new WebglRenderer(canvasOf(), fake.gl);
});

describe("WebglRenderer batching", () => {
    it("sends the shapes of a frame in one call, in drawing order", () => {
        renderer.beginFrame();
        renderer.circle(10, 20, 5);
        renderer.rect(0, 0, 4, 6);
        renderer.ellipse(1, 1, 3, 2, 0);
        expect(draws()).toEqual([]);
        renderer.endFrame();
        expect(draws()).toEqual([3]);

        const kinds = [0, 1, 2].map(i => fake.uploads[0]?.[i * INSTANCE_FLOATS + 13]);
        // the rectangle is stroked, with miter joins: its corners are square
        expect(kinds).toEqual([InstanceKind.Circle, InstanceKind.SharpRect, InstanceKind.Ellipse]);
    });

    it("writes the position in device pixels, the size, the stroke and the colors", () => {
        renderer.setTransform(2, 0, 0, 2, 100, 50);
        renderer.setFill("#ff0000");
        renderer.setStroke("#0000ff");
        renderer.setLineWidth(3);
        renderer.circle(10, 20, 5);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(Array.from(data.subarray(0, 14))).toEqual([
            2,
            0,
            0,
            2,
            120,
            90,
            5,
            5,
            0,
            0,
            0,
            0,
            3,
            InstanceKind.Circle,
        ]);
        expect(words[14]).toBe(packRgba(255, 0, 0, 255));
        expect(words[15]).toBe(packRgba(0, 0, 255, 255));
    });

    it("applies the opacity to the alpha of both colors, and no stroke width without stroke", () => {
        renderer.setAlpha(0.5);
        renderer.setStroke(null);
        renderer.setFill("#ffffff");
        renderer.rect(0, 0, 10, 10);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(data[12]).toBe(0);
        expect(words[14]).toBe(packRgba(255, 255, 255, 128));
    });

    it("draws nothing without fill and stroke", () => {
        renderer.setFill(null);
        renderer.setStroke(null);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([]);
    });

    it("sends the shapes drawn so far when the blend mode changes", () => {
        renderer.circle(0, 0, 1);
        renderer.circle(0, 0, 1);
        renderer.setBlendMode("lighter");
        renderer.circle(0, 0, 1);
        renderer.setBlendMode("source-over");
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(draws()).toEqual([2, 1, 1]);
        // the blend function changes only when the mode does
        expect(fake.named("blendFuncSeparate")).toHaveLength(3);
    });

    it("keeps one call for as many shapes as the blend mode and the clip allow", () => {
        for (let i = 0; i < 500; i++) {
            renderer.circle(i, 0, 1);
        }

        renderer.endFrame();
        expect(draws()).toEqual([500]);
    });

    it("warns once, and goes on with normal blending, for a mode it cannot do", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        renderer.setBlendMode("copy");
        renderer.setBlendMode("copy");
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(draws()).toEqual([1]);
        warn.mockRestore();
    });

    it("restores the state saved with save(), and ignores an extra restore()", () => {
        renderer.setFill("#ff0000");
        renderer.save();
        renderer.setFill("#00ff00");
        renderer.translate(5, 5);
        renderer.save();
        expect(renderer.depth).toBe(2);
        renderer.restoreTo(0);
        renderer.restore();
        expect(renderer.depth).toBe(0);
        renderer.circle(1, 1, 1);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect([data[4], data[5]]).toEqual([1, 1]);
        expect(new Uint32Array(data.buffer)[14]).toBe(packRgba(255, 0, 0, 255));
    });
});

describe("WebglRenderer lines and points", () => {
    it("draws a line as a rectangle turned along it, with the cap that was asked", () => {
        renderer.setLineWidth(4);
        renderer.line(0, 0, 10, 0);
        renderer.setLineCap("square");
        renderer.line(0, 0, 10, 0);
        renderer.setLineCap("round");
        renderer.line(0, 0, 10, 0);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const at = (i: number): number[] => Array.from(data.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS));
        expect(at(0).slice(4, 8)).toEqual([5, 0, 5, 2]);
        expect(at(0)[13]).toBe(InstanceKind.Rect);
        expect(at(1).slice(6, 8)).toEqual([7, 2]);
        expect(at(2).slice(6, 9)).toEqual([7, 2, 5]);
        expect(at(2)[13]).toBe(InstanceKind.Capsule);
    });

    it("draws a point as a disc as wide as the line, and nothing without stroke", () => {
        renderer.setLineWidth(6);
        renderer.point(1, 2);
        renderer.setStroke(null);
        renderer.point(1, 2);
        renderer.line(0, 0, 1, 1);
        renderer.endFrame();
        expect(draws()).toEqual([1]);
        expect(Array.from((fake.uploads[0] as Float32Array).subarray(4, 8))).toEqual([1, 2, 3, 3]);
    });
});

describe("WebglRenderer clip", () => {
    it("sends the shapes before and after a clip separately, and sets the scissor from the bottom", () => {
        renderer.circle(0, 0, 1);
        renderer.save();
        renderer.clipRect(10, 20, 30, 40);
        renderer.circle(0, 0, 1);
        renderer.restore();
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1, 1]);
        // canvas 200 × 100: the rows 20 to 60 from the top are 40 to 80 from the bottom
        expect(fake.named("scissor")[0]?.args).toEqual([10, 40, 30, 40]);
    });

    it("clips to the bounding box under the transform, and crosses nested clips", () => {
        renderer.translate(100, 0);
        renderer.clipRect(0, 0, 50, 50);
        renderer.clipRect(25, 10, 100, 100);
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(fake.named("scissor")[0]?.args).toEqual([125, 50, 25, 40]);
    });

    it("draws nothing visible inside an empty clip", () => {
        renderer.clipRect(10, 10, 5, 5);
        renderer.clipRect(100, 50, 5, 5);
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        const [x, , width, height] = (fake.named("scissor")[0]?.args ?? []) as number[];
        expect([x, width, height]).toEqual([100, 0, 0]);
    });
});

describe("WebglRenderer images", () => {
    function image(): HTMLCanvasElement {
        return canvasOf(4, 4);
    }

    it("sends an image once per frame it is drawn in, as a texture unit", () => {
        const source = image();
        renderer.beginFrame();
        renderer.image(source, 0, 0, 10, 10, false);
        renderer.image(source, 10, 0, 10, 10, false);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
        expect(images()).toHaveLength(1);

        renderer.beginFrame();
        renderer.image(source, 0, 0, 10, 10, false);
        renderer.endFrame();
        // a canvas can change between frames: sent again
        expect(images()).toHaveLength(2);
    });

    it("sends a render texture again only when it changed", () => {
        const texture = createRenderTexture(4, 4);
        renderer.beginFrame();
        renderer.image(texture.canvas, 0, 0, 10, 10, false);
        renderer.endFrame();
        expect(images()).toHaveLength(1);

        for (let i = 0; i < 3; i++) {
            renderer.beginFrame();
            renderer.image(texture.canvas, 0, 0, 10, 10, false);
            renderer.endFrame();
        }

        expect(images()).toHaveLength(1);

        texture.draw(g => {
            g.fill("#f00").rect(0, 0, 2, 2);
        });

        renderer.beginFrame();
        renderer.image(texture.canvas, 0, 0, 10, 10, false);
        renderer.image(texture.canvas, 10, 0, 10, 10, false);
        renderer.endFrame();
        expect(images()).toHaveLength(2);
        texture.invalidate();
        renderer.beginFrame();
        renderer.image(texture.canvas, 0, 0, 10, 10, false);
        renderer.endFrame();
        expect(images()).toHaveLength(3);
    });

    it("sets the texture rectangle, flipped when upright", () => {
        renderer.image(image(), 0, 0, 10, 10, true);
        renderer.image(image(), 0, 0, 10, 10, false);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(Array.from(data.subarray(8, 12))).toEqual([0, 1, 1, 0]);
        expect(Array.from(data.subarray(INSTANCE_FLOATS + 8, INSTANCE_FLOATS + 12))).toEqual([0, 0, 1, 1]);
    });

    it("shows a part of the image, in the coordinates of its texture", () => {
        renderer.image(image(), 0, 0, 10, 10, false, { x: 1, y: 2, width: 2, height: 1 });
        renderer.image(image(), 0, 0, 10, 10, true, { x: 1, y: 2, width: 2, height: 1 });
        renderer.endFrame();
        const [flat, upright] = instances();
        expect([8, 9, 10, 11].map(i => field(flat, i))).toEqual([0.25, 0.5, 0.75, 0.75]);
        expect([8, 9, 10, 11].map(i => field(upright, i))).toEqual([0.25, 0.75, 0.75, 0.5]);
    });

    it("multiplies the image by a tint, and by the opacity", () => {
        renderer.setAlpha(0.5);
        renderer.image(image(), 0, 0, 10, 10, false, undefined, Color.parse("#ff8000"));
        renderer.endFrame();
        const [shown] = instances();
        expect(new Uint32Array(shown.buffer, shown.byteOffset)[14]).toBe(packRgba(255, 128, 0, 128));
    });

    it("gives each image its own unit, then sends the batch when the units are taken", () => {
        for (let i = 0; i < 10; i++) {
            renderer.image(image(), i, 0, 5, 5, false);
        }

        renderer.endFrame();
        expect(draws()).toEqual([8, 2]);
        const units = [0, 1, 7].map(i => ((fake.uploads[0] as Float32Array)[i * INSTANCE_FLOATS + 13] as number) >> 3);
        expect(units).toEqual([0, 1, 7]);
    });

    it("skips an image that has no pixels yet", () => {
        renderer.image(canvasOf(0, 0), 0, 0, 10, 10, false);
        renderer.endFrame();
        expect(draws()).toEqual([]);
    });

    it("sends the batch before it changes how a texture is filtered", () => {
        const source = image();
        renderer.image(source, 0, 0, 10, 10, false);
        renderer.setSmoothing(false);
        renderer.image(source, 10, 0, 10, 10, false);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1]);
    });
});

describe("WebglRenderer world shapes", () => {
    it("draws circles and rects from the columns, at their interpolated position", () => {
        const run: ShapeRun = {
            entities: Uint32Array.from([1, 0, 2]),
            xs: Float64Array.from([10, 20, 30]),
            ys: Float64Array.from([1, 2, 3]),
            angles: Float64Array.from([0, 0, 0]),
            start: 0,
            end: 3,
            baseAlpha: 1,
            shapes: {
                kind: [ShapeKind.Circle, ShapeKind.Rect, ShapeKind.None],
                width: [0, 6, 0],
                height: [0, 4, 0],
                radius: [5, 0, 0],
                lineWidth: [1, 2, 1],
                alpha: [1, 0.5, 1],
                points: [],
                fill: ["#ff0000", "#00ff00", "#0000ff"],
                stroke: [undefined, "#ffffff", undefined],
            },
        };
        renderer.shapes(run);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(draws()).toEqual([2]);
        // the first of the run is entity 1, a rect with a stroke, at half opacity
        expect(Array.from(data.subarray(4, 8))).toEqual([10, 1, 3, 2]);
        expect(data[13]).toBe(InstanceKind.SharpRect);
        expect(words[14]).toBe(packRgba(0, 255, 0, 128));
        expect(words[15]).toBe(packRgba(255, 255, 255, 128));
        expect(data[12]).toBe(2);
        // then entity 0, a circle without stroke
        expect(Array.from(data.subarray(INSTANCE_FLOATS + 4, INSTANCE_FLOATS + 8))).toEqual([20, 2, 5, 5]);
        expect(data[INSTANCE_FLOATS + 12]).toBe(0);
    });

    /** A run of circles with these fills, at x = 0, 1, 2…, drawn with an opacity of 1. */
    function circles(fills: unknown[]): ShapeRun {
        const n = fills.length;
        return {
            entities: Uint32Array.from({ length: n }, (_, i) => i),
            xs: Float64Array.from({ length: n }, (_, i) => i),
            ys: new Float64Array(n),
            angles: new Float64Array(n),
            start: 0,
            end: n,
            baseAlpha: 1,
            shapes: {
                kind: new Array<number>(n).fill(ShapeKind.Circle),
                width: new Array<number>(n).fill(0),
                height: new Array<number>(n).fill(0),
                radius: new Array<number>(n).fill(2),
                lineWidth: new Array<number>(n).fill(1),
                alpha: new Array<number>(n).fill(1),
                points: [],
                fill: fills,
                stroke: new Array<undefined>(n).fill(undefined),
            },
        } as unknown as ShapeRun;
    }

    it("keeps the order of the shapes when a gradient comes between colors, in one batch", () => {
        const gradient = new Gradient(
            "linear",
            [0, 0, 10, 0],
            [
                [0, "#ff0000"],
                [1, "#0000ff"],
            ],
        );
        renderer.shapes(circles(["#ff0000", "#ff0000", gradient, gradient, "#00ff00"]));
        renderer.endFrame();
        expect(draws()).toEqual([5]);
        const painted = instances().map(instance => field(instance, 13) >= FILL_PAINT);
        expect(painted).toEqual([false, false, true, true, false]);
        expect(instances().map(instance => field(instance, 4))).toEqual([0, 1, 2, 3, 4]);
    });

    it("sends the batch when it is full, and goes on in the next one", () => {
        renderer.shapes(circles(new Array<string>(70000).fill("#ff0000")));
        renderer.endFrame();
        expect(draws()).toEqual([65536, 70000 - 65536]);
    });

    it("reads the color again for each run: a Color can change in between", () => {
        const color = Color.parse("#ff0000");
        renderer.shapes(circles([color]));
        color.r = 0;
        color.b = 1;
        renderer.shapes(circles([color]));
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(words[14]).toBe(packRgba(255, 0, 0, 255));
        expect(words[INSTANCE_FLOATS + 14]).toBe(packRgba(0, 0, 255, 255));
    });

    it("draws the shadow of a shape of the world, which has to go the usual way", () => {
        renderer.setShadow("#000", 0, 3, 3);
        renderer.shapes(circles(["#ff0000"]));
        renderer.endFrame();
        expect(instances()).toHaveLength(2);
    });
});

/** The images sent as textures (not the empty texture of the ramps). */
function images(): unknown[] {
    return fake.named("texImage2D").filter(call => call.args.length === 6);
}

/** The draw calls of both kinds, in order: `i3` for three instances, `m12` for twelve mesh indices. */
function order(): string[] {
    return fake.calls
        .filter(call => call.name === "drawArraysInstanced" || call.name === "drawElements")
        .map(call => (call.name === "drawElements" ? `m${call.args[1]}` : `i${call.args[3]}`));
}

describe("WebglRenderer meshes", () => {
    it("draws a polygon as triangles, with the ones of the next shapes", () => {
        renderer.setStroke(null);
        renderer.polygon([0, 0, 10, 0, 10, 10, 0, 10]);
        renderer.triangle(20, 0, 30, 0, 25, 8);
        expect(order()).toEqual([]);
        renderer.endFrame();
        // a square: 2 triangles inside and 8 for the ring (30 indices); a triangle: 1 and 6 (21)
        expect(order()).toEqual(["m51"]);
        expect(fake.named("drawArraysInstanced")).toHaveLength(0);
    });

    it("keeps the order of the drawing between instances and triangles", () => {
        renderer.circle(0, 0, 5);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.circle(5, 5, 5);
        renderer.circle(6, 6, 5);
        renderer.endFrame();
        expect(order().map(draw => draw[0])).toEqual(["i", "m", "i"]);
        expect(order()[2]).toBe("i2");
    });

    it("sends the triangles when the blend mode or the clip changes", () => {
        renderer.setStroke(null);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.setBlendMode("lighter");
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.clipRect(0, 0, 5, 5);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.endFrame();
        expect(order()).toHaveLength(3);
    });

    it("applies the transform of each shape in the same batch", () => {
        renderer.setStroke(null);
        renderer.translate(100, 0);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.setTransform(1, 0, 0, 1, 0, 0);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.endFrame();
        const vertices = fake.uploads[0] as Float32Array;
        expect(order()).toHaveLength(1);
        expect(vertices[0]).toBeGreaterThan(99);
        // the second shape starts after the 6 vertices of the first (3 inside, 3 on the ring)
        expect(vertices[6 * 7]).toBeLessThan(2);
    });

    it("draws an arc, a polyline and a path", () => {
        renderer.arc(0, 0, 10, 0, Math.PI, "pie");
        renderer.polyline([0, 0, 5, 5, 10, 0]);
        renderer.path("M0 0 L10 0 L10 10 Z");
        renderer.path(new Path().moveTo(0, 0).lineTo(5, 0).lineTo(5, 5));
        renderer.endFrame();
        expect(order()).toHaveLength(1);
        expect(fake.named("drawElements")[0]?.args[1]).toBeGreaterThan(60);
    });

    it("fills a path with a hole with the stencil, and smooths its edge", () => {
        renderer.setStroke(null);
        renderer.path("M0 0 H20 V20 H0 Z M5 5 V15 H15 V5 Z");
        renderer.endFrame();
        expect(fake.named("enable").some(call => call.args[0] === fake.gl.STENCIL_TEST)).toBe(true);
        expect(fake.named("stencilOpSeparate")).toHaveLength(2);
        expect(fake.named("colorMask").map(call => call.args[0])).toEqual([false, true]);
        // the fan, the rectangle, then the ring
        expect(order()).toHaveLength(3);
        expect(fake.named("disable").some(call => call.args[0] === fake.gl.STENCIL_TEST)).toBe(true);
    });

    it("fills an outline that crosses itself with the stencil", () => {
        renderer.setStroke(null);
        renderer.polygon([0, 0, 10, 10, 10, 0, 0, 10]);
        renderer.endFrame();
        expect(fake.named("stencilFunc")).toHaveLength(2);
    });

    it("draws a dashed outline from the mesh, and the fill from an instance", () => {
        renderer.setLineDash([4, 4], 0);
        renderer.rect(0, 0, 40, 20);
        renderer.circle(60, 10, 10);
        renderer.line(0, 0, 40, 0);
        renderer.endFrame();
        // the fills; the dashes come after
        expect(order()).toEqual([
            "i1",
            `m${fake.named("drawElements")[0]?.args[1]}`,
            "i1",
            `m${fake.named("drawElements")[1]?.args[1]}`,
        ]);
        // the instances have no stroke
        const instances = fake.uploads.filter(upload => upload.length === INSTANCE_FLOATS);
        expect(instances.every(instance => instance[12] === 0)).toBe(true);
    });

    it("keeps a solid line when the dash is cleared", () => {
        renderer.setLineDash([4, 4], 0);
        renderer.setLineDash([], 0);
        renderer.rect(0, 0, 40, 20);
        renderer.endFrame();
        expect(order()).toEqual(["i1"]);
    });

    it("uses square corners for a rectangle stroked with miter joins, round ones for round joins", () => {
        renderer.rect(0, 0, 10, 10);
        renderer.setLineJoin("round");
        renderer.rect(0, 0, 10, 10);
        renderer.setLineJoin("miter");
        renderer.rect(0, 0, 10, 10, 3);
        renderer.endFrame();
        const kinds = [0, 1, 2].map(i => fake.uploads[0]?.[i * INSTANCE_FLOATS + 13]);
        expect(kinds).toEqual([InstanceKind.SharpRect, InstanceKind.Rect, InstanceKind.Rect]);
    });

    it("draws the polygons of the world", () => {
        const run: ShapeRun = {
            entities: Uint32Array.from([0]),
            xs: Float64Array.from([10]),
            ys: Float64Array.from([10]),
            angles: Float64Array.from([Math.PI / 2]),
            start: 0,
            end: 1,
            baseAlpha: 1,
            shapes: {
                kind: [ShapeKind.Polygon],
                width: [0],
                height: [0],
                radius: [0],
                lineWidth: [1],
                alpha: [1],
                points: [Float64Array.from([-5, -5, 5, -5, 5, 5, -5, 5])],
                fill: ["#ff0000"],
                stroke: ["#00ff00"],
            },
        };
        renderer.shapes(run);
        renderer.endFrame();
        expect(order()).toHaveLength(1);
        expect(fake.named("drawElements")[0]?.args[1]).toBeGreaterThan(30);
    });

    it("draws nothing under a flat transform", () => {
        renderer.setTransform(1, 0, 1, 0, 0, 0);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.endFrame();
        expect(order()).toEqual([]);
    });
});

describe("WebglRenderer what it does not draw yet", () => {
    it("skips it with a single warning", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        renderer.path({} as Path2D);
        renderer.path({} as Path2D);
        renderer.endFrame();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(draws()).toEqual([]);
        warn.mockRestore();
    });
});

type Instances = [Float32Array, Float32Array, Float32Array, Float32Array];

/** The instances of the first upload, as arrays of their floats (as many as a test reads, to destructure). */
function instances(): Instances {
    const data = fake.uploads[0] as Float32Array;
    const out: Float32Array[] = [];

    for (let i = 0; i + INSTANCE_FLOATS <= data.length; i += INSTANCE_FLOATS) {
        out.push(data.subarray(i, i + INSTANCE_FLOATS));
    }

    return out as Instances;
}

/** One float of an instance. */
function field(instance: Float32Array, index: number): number {
    return instance[index] as number;
}

/** What the atlas of the texts was sent: its bitmaps, one `texSubImage2D` each. */
function bitmaps(): number {
    return fake.named("texSubImage2D").length;
}

describe("WebglRenderer text", () => {
    it("draws a text as one instance that reads the atlas, and keeps the bitmap for the next frames", () => {
        renderer.beginFrame();
        renderer.text("Hello", 10, 20, false);
        renderer.text("Hello", 50, 20, false);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
        expect(bitmaps()).toBe(1);
        const [first, second] = instances();
        expect(field(first, 13) & 7).toBe(InstanceKind.Mask);
        expect(field(second, 4) - field(first, 4)).toBe(40);

        renderer.beginFrame();
        renderer.text("Hello", 10, 20, false);
        renderer.endFrame();
        expect(bitmaps()).toBe(1);
    });

    it("makes a bitmap for each text, each size and each way to align it", () => {
        renderer.text("a", 0, 0, false);
        renderer.text("b", 0, 0, false);
        renderer.setFontSize(30);
        renderer.text("a", 0, 0, false);
        renderer.setTextAlign("center", "middle");
        renderer.text("a", 0, 0, false);
        renderer.endFrame();
        expect(bitmaps()).toBe(4);
        expect(draws()).toEqual([4]);
    });

    it("makes the bitmap for the scale of the transform, in steps", () => {
        renderer.text("a", 0, 0, false);
        renderer.scale(2, 2);
        renderer.text("a", 0, 0, false);
        renderer.scale(1.01, 1.01);
        renderer.text("a", 0, 0, false);
        renderer.endFrame();
        // 1, then 2, then 2.02, which is the same step as 2
        expect(bitmaps()).toBe(2);
    });

    it("draws nothing for an empty text, without fill, or fully transparent", () => {
        renderer.text("", 0, 0, false);
        renderer.setFill(null);
        renderer.text("a", 0, 0, false);
        renderer.setFill("#ff0000");
        renderer.setAlpha(0);
        renderer.text("a", 0, 0, false);
        renderer.endFrame();
        expect(draws()).toEqual([]);
    });

    it("turns the text upside down when it is upright", () => {
        renderer.text("a", 0, 0, true);
        renderer.text("a", 0, 0, false);
        renderer.endFrame();
        const [upright, flat] = instances();
        expect(field(upright, 9)).toBe(field(flat, 11));
        expect(field(upright, 11)).toBe(field(flat, 9));
    });

    it("paints it with the fill, a gradient included", () => {
        const gradient = new Gradient(
            "linear",
            [0, 0, 10, 0],
            [
                [0, "#ff0000"],
                [1, "#0000ff"],
            ],
        );
        renderer.setFill("#00ff00");
        renderer.text("a", 0, 0, false);
        renderer.setFill(gradient);
        renderer.text("a", 0, 0, false);
        renderer.endFrame();
        const [plain, painted] = instances();
        expect(new Uint32Array((plain as Float32Array).buffer, (plain as Float32Array).byteOffset)[14]).toBe(
            packRgba(0, 255, 0, 255),
        );
        expect((field(painted, 13) as number) & FILL_PAINT).toBe(FILL_PAINT);
    });

    it("puts a text on whole pixels when it is not scaled", () => {
        renderer.text("a", 10.3, 20.7, false);
        renderer.endFrame();
        const [text] = instances();
        const width = field(text, 6) * 2;
        expect((field(text, 4) - width / 2) % 1).toBeCloseTo(0, 5);
    });

    it("strokes a text with the stroke paint, from a bitmap of its own for each width", () => {
        renderer.setStroke("#0000ff");
        renderer.setLineWidth(3);
        renderer.strokeText("a", 0, 0, false);
        renderer.text("a", 0, 0, false);
        renderer.setLineWidth(5);
        renderer.strokeText("a", 0, 0, false);
        renderer.setLineWidth(0);
        renderer.strokeText("a", 0, 0, false);
        renderer.setStroke(null);
        renderer.setLineWidth(3);
        renderer.strokeText("a", 0, 0, false);
        renderer.endFrame();
        expect(bitmaps()).toBe(3);
        const [outline, filled, wider] = instances();
        const color = (instance: Float32Array): number =>
            new Uint32Array(instance.buffer, instance.byteOffset)[14] as number;
        expect(field(outline, 13) & 7).toBe(InstanceKind.Mask);
        expect(color(outline)).toBe(packRgba(0, 0, 255, 255));
        expect(color(filled)).toBe(packRgba(255, 255, 255, 255));
        // the outline goes half its width out of the glyphs
        expect(field(wider, 6) - field(outline, 6)).toBe(1);
        expect(draws()).toEqual([3]);
    });

    it("draws an emoji in its own colors, as an image as opaque as the fill", () => {
        renderer.setFill("rgba(255, 0, 0, 0.5)");
        renderer.text("hi 👍", 0, 0, false);
        renderer.setFill("#00ff00");
        renderer.text("hi 👍", 0, 0, false);
        renderer.text("hi", 0, 0, false);
        renderer.endFrame();
        const [red, green, plain] = instances();
        const color = (instance: Float32Array): number =>
            new Uint32Array(instance.buffer, instance.byteOffset)[14] as number;
        expect(field(red, 13) & 7).toBe(InstanceKind.Image);
        expect(color(red)).toBe(packRgba(255, 255, 255, 128));
        expect(field(green, 13) & 7).toBe(InstanceKind.Image);
        expect(field(plain, 13) & 7).toBe(InstanceKind.Mask);
        // one bitmap per color: the color is in the bitmap
        expect(bitmaps()).toBe(3);
    });

    it("measures a text from the point it is drawn at, as the 2D context does", () => {
        const context = measureContext() as unknown as Record<string, unknown>;
        renderer.setTextAlign("center", "middle");
        renderer.measureText("a");
        expect([context.textAlign, context.textBaseline]).toEqual(["center", "middle"]);
    });

    it("empties the atlas when it is full, after sending what reads it", () => {
        for (let i = 0; i < 3000; i++) {
            renderer.setFontSize(40);
            renderer.text(`text number ${i}`, 0, 0, false);
        }

        renderer.endFrame();
        expect(draws().length).toBeGreaterThan(1);
        expect(draws().reduce((a, b) => a + b, 0)).toBe(3000);
    });
});

describe("WebglRenderer shadows", () => {
    it("draws the shadow of a shape under it, moved, in its color, and as opaque as the shape", () => {
        renderer.setFill("#ff0000");
        renderer.setStroke(null);
        renderer.setShadow("rgba(0, 0, 0, 0.5)", 4, 6, 8);
        renderer.circle(10, 10, 5);
        renderer.clearShadow();
        renderer.circle(10, 10, 5);
        renderer.endFrame();
        const [shadow, shape, plain] = instances();
        expect(instances()).toHaveLength(3);
        expect([field(shadow, 4), field(shadow, 5)]).toEqual([16, 18]);
        expect(field(shadow, 16)).toBe(4);
        expect(new Uint32Array((shadow as Float32Array).buffer, (shadow as Float32Array).byteOffset)[14]).toBe(
            packRgba(0, 0, 0, 128),
        );
        expect([field(shape, 4), field(shape, 16)]).toEqual([10, 0]);
        expect(field(plain, 16)).toBe(0);
    });

    it("casts no shadow without color, offset and blur, or for a shape that is not drawn", () => {
        renderer.setShadow("#000", 0, 0, 0);
        renderer.circle(0, 0, 5);
        renderer.setShadow("rgba(0, 0, 0, 0)", 5, 5, 5);
        renderer.circle(0, 0, 5);
        renderer.setShadow("#000", 5, 5, 5);
        renderer.setFill(null);
        renderer.setStroke(null);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(instances()).toHaveLength(2);
    });

    it("keeps the stroke of a shape in its shadow, not its fill when there is none", () => {
        renderer.setFill(null);
        renderer.setStroke("#00ff00");
        renderer.setLineWidth(3);
        renderer.setShadow("#000", 0, 2, 2);
        renderer.circle(10, 10, 5);
        renderer.endFrame();
        const [shadow] = instances();
        const words = new Uint32Array((shadow as Float32Array).buffer, (shadow as Float32Array).byteOffset);
        expect(field(shadow, 12)).toBe(3);
        expect(words[14]).toBe(0);
        expect(words[15]).toBe(packRgba(0, 0, 0, 255));
    });

    it("does not move the shadow with the transform, and restores with the state", () => {
        renderer.setStroke(null);
        renderer.save();
        renderer.setShadow("#000", 0, 5, 0);
        renderer.scale(3, 3);
        renderer.circle(0, 0, 1);
        renderer.restore();
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        const [shadow, shape, plain] = instances();
        expect(instances()).toHaveLength(3);
        expect(field(shadow, 4)).toBe(5);
        expect(field(shape, 4)).toBe(0);
        expect(field(plain, 4)).toBe(0);
    });

    it("casts the shadow of the stroke over the fill, as Canvas2D does", () => {
        renderer.setFill("#ff0000");
        renderer.setStroke("#0000ff");
        renderer.setLineWidth(2);
        renderer.setShadow("#000", 0, 4, 4);
        renderer.circle(10, 10, 5);
        renderer.endFrame();
        const found = instances();
        // the shadow of the fill, the fill, the shadow of the stroke, the stroke
        expect(found.map(instance => instance[12])).toEqual([0, 0, 2, 2]);
        expect(found.map(instance => instance[4])).toEqual([14, 10, 14, 10]);
        const words = (instance: Float32Array): Uint32Array => new Uint32Array(instance.buffer, instance.byteOffset);
        expect(words(found[1] as Float32Array)[15]).toBe(0);
        expect(words(found[3] as Float32Array)[14]).toBe(0);
    });

    it("casts the shadow of triangles under them, in the same batch", () => {
        renderer.setStroke(null);
        renderer.polygon([0, 0, 10, 0, 10, 10, 0, 10]);
        renderer.endFrame();
        const alone = fake.named("drawElements")[0]?.args[1] as number;

        fake = createFakeGl();
        renderer = new WebglRenderer(canvasOf(), fake.gl);
        renderer.setStroke(null);
        renderer.setShadow("#000", 3, 2, 2);
        renderer.polygon([0, 0, 10, 0, 10, 10, 0, 10]);
        renderer.endFrame();
        expect(fake.named("drawElements")).toHaveLength(1);
        expect(fake.named("drawElements")[0]?.args[1]).toBe(alone * 2);
    });

    it("casts the shadow of a stroke made of triangles", () => {
        renderer.setLineWidth(4);
        renderer.setLineDash([4, 4], 0);
        renderer.setShadow("#000", 0, 3, 3);
        renderer.line(0, 0, 40, 0);
        renderer.endFrame();
        expect(fake.named("drawElements")).toHaveLength(1);
        const count = fake.named("drawElements")[0]?.args[1] as number;

        fake = createFakeGl();
        renderer = new WebglRenderer(canvasOf(), fake.gl);
        renderer.setLineWidth(4);
        renderer.setLineDash([4, 4], 0);
        renderer.line(0, 0, 40, 0);
        renderer.endFrame();
        expect(count).toBe((fake.named("drawElements")[0]?.args[1] as number) * 2);
    });

    it("casts the silhouette of an image, not blurred", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        renderer.setShadow("#000", 3, 2, 2);
        renderer.image(canvasOf(4, 4), 0, 0, 10, 10, false);
        renderer.endFrame();
        const [shadow, image] = instances();
        expect(field(shadow, 13) & 7).toBe(InstanceKind.Mask);
        expect(field(image, 13) & 7).toBe(InstanceKind.Image);
        expect(field(shadow, 16)).toBe(0);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });

    it("casts the shadow of a text, blurred in the bitmap", () => {
        renderer.setShadow("#000", 4, 3, 3);
        renderer.text("Hello", 10, 20, false);
        renderer.endFrame();
        const [shadow, text] = instances();
        expect(instances()).toHaveLength(2);
        expect(field(shadow, 13) & 7).toBe(InstanceKind.Mask);
        expect(field(shadow, 16)).toBe(0);
        // the shadow has its own, larger bitmap
        expect(bitmaps()).toBe(2);
        expect(field(shadow, 6)).toBeGreaterThan(field(text, 6) as number);
    });

    it("draws the shadow of a text without a blur from the bitmap of the text", () => {
        renderer.setShadow("#000", 0, 3, 3);
        renderer.text("Hello", 10, 20, false);
        renderer.endFrame();
        expect(bitmaps()).toBe(1);
        expect(instances()).toHaveLength(2);
    });
});

/** The first uniform1iv of the paint kinds that was sent, as `[fill, stroke]`. */
function kinds(): number[][] {
    return fake.named("uniform1iv").map(call => Array.from(call.args[1] as Int32Array));
}

describe("WebglRenderer gradients and patterns", () => {
    const red = new Gradient(
        "linear",
        [0, 0, 100, 0],
        [
            [0, "#ff0000"],
            [1, "#0000ff"],
        ],
    );
    const green = new Gradient(
        "radial",
        [0, 0, 0, 0, 0, 50],
        [
            [0, "#00ff00"],
            [1, "#000000"],
        ],
    );

    it("paints a shape with the gradient slot, and says so to the shader", () => {
        renderer.setFill(red);
        renderer.setStroke(null);
        renderer.circle(10, 10, 20);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(data[13]).toBe(InstanceKind.Circle + FILL_PAINT);
        // the color of the shape is white: the gradient gives the rest
        expect(words[14]).toBe(packRgba(255, 255, 255, 255));
        expect(kinds()).toEqual([[1, 0]]);
        // the ramp is a row of the atlas
        expect(fake.named("texSubImage2D")).toHaveLength(1);
    });

    it("keeps shapes with the same gradient in one batch, and with another one in the next", () => {
        renderer.setStroke(null);
        renderer.setFill(red);
        renderer.circle(0, 0, 5);
        renderer.setFill(
            new Gradient(
                "linear",
                [0, 0, 100, 0],
                [
                    [0, "#ff0000"],
                    [1, "#0000ff"],
                ],
            ),
        );
        renderer.circle(10, 0, 5);
        renderer.setFill(green);
        renderer.circle(20, 0, 5);
        renderer.endFrame();
        // two gradients with the same stops, but another coordinates: only the third one is another paint
        expect(draws()).toEqual([2, 1]);
        // the first two share a row of the atlas
        expect(fake.named("texSubImage2D")).toHaveLength(2);
    });

    it("lets colors join a batch of gradients", () => {
        renderer.setStroke(null);
        renderer.setFill(red);
        renderer.circle(0, 0, 5);
        renderer.setFill("#00ff00");
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
        const data = fake.uploads[0] as Float32Array;
        expect(data[13]).toBe(InstanceKind.Circle + FILL_PAINT);
        expect(data[INSTANCE_FLOATS + 13]).toBe(InstanceKind.Circle);
    });

    it("sends a gradient seen through another transform separately", () => {
        renderer.setStroke(null);
        renderer.setFill(red);
        renderer.circle(0, 0, 5);
        renderer.translate(50, 0);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1]);
    });

    it("paints the stroke of a shape with its own paint", () => {
        renderer.setFill("#fff");
        renderer.setStroke(green);
        renderer.setLineWidth(4);
        renderer.circle(0, 0, 10);
        renderer.endFrame();
        expect((fake.uploads[0] as Float32Array)[13]).toBe(InstanceKind.Circle + STROKE_PAINT);
        expect(kinds()).toEqual([[0, 2]]);
    });

    it("paints polygons, strokes and the stencil with the paint slots", () => {
        renderer.setFill(red);
        renderer.setStroke(green);
        renderer.polygon([0, 0, 10, 0, 10, 10]);
        renderer.path("M0 0 H20 V20 H0 Z M5 5 V15 H15 V5 Z");
        renderer.endFrame();
        // the vertices say which slot paints them: the fill 1, the stroke 2
        const slots = new Set<number>();

        for (const upload of fake.uploads) {
            const words = new Uint32Array(upload.buffer);

            for (let i = 6; i < words.length; i += 7) {
                slots.add(((words[i] as number) >>> 8) & 0xff);
            }
        }

        expect(slots.has(1)).toBe(true);
        expect(slots.has(2)).toBe(true);
        expect(kinds().length).toBeGreaterThan(0);
    });

    it("paints the whole surface with a gradient, whatever the transform", () => {
        renderer.translate(30, 30);
        renderer.background(red);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(data[13]).toBe(InstanceKind.Rect + FILL_PAINT);
        // the inverse of the identity: the gradient is in the space of the surface
        const inverse = Array.from(fake.named("uniform4fv")[0]?.args[1] as Float32Array).slice(0, 4);
        expect(inverse.map(value => value + 0)).toEqual([1, 0, 0, 1]);
    });

    it("repeats a pattern with its own texture", () => {
        renderer.setStroke(null);
        renderer.setFill(new Pattern(canvasOf(8, 8), "repeat-x"));
        renderer.rect(0, 0, 40, 40);
        renderer.endFrame();
        expect(draws()).toEqual([1]);
        expect(kinds()).toEqual([[4, 0]]);
        expect(images()).toHaveLength(1);
    });

    it("draws nothing with a pattern whose image is not ready, or a gradient under a flat transform", () => {
        renderer.setStroke(null);
        renderer.setFill(new Pattern(canvasOf(0, 0)));
        renderer.rect(0, 0, 40, 40);
        renderer.setFill(red);
        renderer.setTransform(1, 0, 1, 0, 0, 0);
        renderer.rect(0, 0, 40, 40);
        renderer.endFrame();
        expect(draws()).toEqual([]);
    });

    it("keeps the paint of a saved state", () => {
        renderer.setStroke(null);
        renderer.setFill(red);
        renderer.save();
        renderer.setFill("#00f");
        renderer.circle(0, 0, 5);
        renderer.restore();
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(data[13]).toBe(InstanceKind.Circle);
        expect(data[INSTANCE_FLOATS + 13]).toBe(InstanceKind.Circle + FILL_PAINT);
    });
});

describe("WebglRenderer surface", () => {
    it("resizes the buffer and the viewport, and passes the size to the shader", () => {
        renderer.resize(400, 300);
        expect(renderer.canvas.width).toBe(400);
        expect(fake.named("viewport").at(-1)?.args).toEqual([0, 0, 400, 300]);
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        const viewport = fake
            .named("uniform2f")
            .filter((call: { args: unknown[] }): boolean => (call.args[0] as { name: string }).name === "uViewport");
        expect(viewport.at(-1)?.args.slice(1)).toEqual([400, 300]);
    });

    it("clears without the clip", () => {
        renderer.clipRect(0, 0, 10, 10);
        renderer.clear();
        expect(fake.named("disable").some(call => call.args[0] === fake.gl.SCISSOR_TEST)).toBe(true);
        expect(fake.named("clear")).toHaveLength(1);
    });

    it("paints the whole surface under the clip, ignoring the opacity", () => {
        renderer.setAlpha(0.2);
        renderer.background("#102030");
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(Array.from(data.subarray(4, 8))).toEqual([100, 50, 100, 50]);
        expect(new Uint32Array(data.buffer)[14]).toBe(packRgba(16, 32, 48, 255));
    });

    it("lets go of its resources and of the context on destroy()", () => {
        renderer.destroy();
        // the program of the instances and the one of the mesh
        expect(fake.named("deleteProgram")).toHaveLength(2);
        expect(fake.named("getExtension").at(-1)?.args).toEqual(["WEBGL_lose_context"]);
    });

    it("measures text with a 2D context and the current font", () => {
        renderer.setFontSize(20);
        renderer.setFontFamily("serif");
        renderer.setFontStyle("bold");
        expect(renderer.measureText("ab").width).toBeGreaterThan(0);
    });
});

describe("WebglRenderer lost context", () => {
    it("skips the frames while the context is lost, then draws and calls onRestore when it is back", () => {
        const onRestore = vi.fn();
        renderer.onRestore = onRestore;
        const lost = new Event("webglcontextlost", { cancelable: true });
        renderer.canvas.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        expect(renderer.beginFrame()).toBe(false);

        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(draws()).toEqual([]);

        const programs = fake.named("createProgram").length;
        renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
        expect(fake.named("createProgram")).toHaveLength(programs + 2);
        expect(onRestore).toHaveBeenCalledTimes(1);
        expect(renderer.beginFrame()).toBe(true);

        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(draws()).toEqual([1]);
    });
});

describe("webgl()", () => {
    function canvasWith(gl: unknown): HTMLCanvasElement {
        const canvas = canvasOf();
        canvas.getContext = ((type: string) => (type === "webgl2" ? gl : null)) as HTMLCanvasElement["getContext"];
        return canvas;
    }

    it("makes a WebGL2 renderer with the options as context attributes", () => {
        const getContext = vi.fn(() => fake.gl);
        const canvas = canvasOf();
        canvas.getContext = getContext as unknown as HTMLCanvasElement["getContext"];
        const made = webgl({ antialias: true, powerPreference: "high-performance" })(canvas);
        expect(made).toBeInstanceOf(WebglRenderer);
        expect(made.kind).toBe("webgl");
        expect(getContext).toHaveBeenCalledWith(
            "webgl2",
            expect.objectContaining({ antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" }),
        );
    });

    it("falls back to Canvas2D with a warning, or throws", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const canvas = canvasWith(null);
        canvas.getContext = ((type: string) => (type === "2d" ? {} : null)) as HTMLCanvasElement["getContext"];
        const made = webgl()(canvas);
        expect(made).toBeInstanceOf(Canvas2dRenderer);
        expect(made.kind).toBe("2d");
        expect(warn).toHaveBeenCalledTimes(1);
        expect(() => webgl({ fallback: "throw" })(canvasWith(null))).toThrow("WebGL2 is not available");
        warn.mockRestore();
    });
});

describe("WebglRenderer shaders", () => {
    const fragment = "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, uSpeed, 1.0); }";

    function water(speed = 1): Shader {
        return shader({ fragment, uniforms: { uSpeed: speed, uTint: [1, 0, 0] }, fallback: "#336699" });
    }

    /** The programs given to `useProgram` just before each draw call. */
    function programsOfDraws(): unknown[] {
        const used: unknown[] = [];
        let current: unknown;

        for (const call of fake.calls) {
            if (call.name === "useProgram") {
                current = call.args[0];
            } else if (call.name === "drawArraysInstanced" || call.name === "drawElements") {
                used.push(current);
            }
        }

        return used;
    }

    it("compiles the two programs of a shader once, with its code in the fragment source", () => {
        const s = water();
        const programs = fake.named("createProgram").length;
        renderer.setStroke(null);
        renderer.setFill(s);
        renderer.circle(0, 0, 5);
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(programs + 2);
        const sources = fake.named("shaderSource").map(call => call.args[1] as string);
        expect(sources.filter(source => source.includes("uSpeed")).length).toBe(2);
    });

    it("paints with white and the shader paint kind, and draws with the program of the shader", () => {
        renderer.setStroke(null);
        renderer.setFill(water());
        renderer.circle(10, 10, 20);
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(data[13]).toBe(InstanceKind.Circle + FILL_PAINT);
        expect(words[14]).toBe(packRgba(255, 255, 255, 255));
        expect(kinds()).toEqual([[5, 0]]);
        const [program] = programsOfDraws();
        const compiled = fake.named("createProgram").map(call => call);
        expect(compiled.length).toBeGreaterThan(2);
        // the default programs are the first two: the program drawn with is another one
        expect(program).not.toBe(fake.named("useProgram")[0]?.args[0]);
    });

    it("sends the uniforms, the time and the size of the canvas", () => {
        renderer.setStroke(null);
        renderer.setFill(water(3));
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        const speed = fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === "uSpeed");
        expect(speed?.args[1]).toBe(3);
        expect(fake.named("uniform3f").some(call => (call.args[0] as { name: string }).name === "uTint")).toBe(true);
        const resolution = fake
            .named("uniform2f")
            .find(call => (call.args[0] as { name: string }).name === "uResolution");
        expect(resolution?.args.slice(1)).toEqual([200, 100]);
        const time = fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === "uTime");
        expect(time?.args[1]).toBeGreaterThanOrEqual(0);
    });

    it("reads the time from its clock at the start of each frame, the real time without one", () => {
        const times = (): unknown[] =>
            fake
                .named("uniform1f")
                .filter(call => (call.args[0] as { name: string }).name === "uTime")
                .map(call => call.args[1]);
        let seconds = 2.5;
        renderer.setClock(() => seconds);
        renderer.setStroke(null);
        renderer.setFill(water());
        renderer.beginFrame();
        seconds = 9;
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(times()).toEqual([2.5]);
        renderer.setClock(null);
        renderer.beginFrame();
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(times()[1]).toBeLessThan(2.5);
    });

    it("keeps shapes with the same values in one batch, and splits on another value or another shader", () => {
        const a = water(1);
        const b = water(1);
        renderer.setStroke(null);
        renderer.setFill(a);
        renderer.circle(0, 0, 5);
        renderer.circle(10, 0, 5);
        // same code, same values, but another object: its own program is not needed to share the batch
        renderer.setFill(b);
        renderer.circle(20, 0, 5);
        renderer.setFill(a);
        a.uniforms.uSpeed = 2;
        renderer.circle(30, 0, 5);
        renderer.circle(40, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([2, 1, 2]);
    });

    it("lets colors join the batch of a shader, drawn with its program", () => {
        renderer.setStroke(null);
        renderer.setFill(water());
        renderer.circle(0, 0, 5);
        renderer.setFill("#00ff00");
        renderer.circle(10, 0, 5);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
    });

    it("draws polygons with the bounding box of the shape", () => {
        renderer.setStroke(null);
        renderer.setFill(water());
        renderer.polygon([10, 20, 50, 20, 30, 60]);
        renderer.endFrame();
        const draw = fake.named("drawElements");
        expect(draw.length).toBeGreaterThan(0);
        const paint = fake.named("uniform4fv").find(call => Array.from(call.args[1] as Float32Array).includes(60));
        expect(paint).toBeDefined();
    });

    it("draws the fallback color, with a single warning, when the code does not compile", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const bad = shader({ fragment: "vec4 paint(vec2 uv, vec2 world) { return nope; }", fallback: "#336699" });
        const sources = new WeakMap<object, string>();
        const gl = new Proxy(fake.gl, {
            get(target: WebGL2RenderingContext, key: string | symbol): unknown {
                if (key === "shaderSource") {
                    return (object: object, source: string): void => {
                        sources.set(object, source);
                    };
                }

                if (key === "getShaderParameter") {
                    return (object: object): boolean => !sources.get(object)?.includes("nope");
                }

                if (key === "getShaderInfoLog") {
                    return (): string => "ERROR: 0:200: 'nope' : undeclared identifier";
                }

                return Reflect.get(target, key) as unknown;
            },
        });
        const broken = new WebglRenderer(canvasOf(), gl);
        broken.setStroke(null);
        broken.setFill(bad);
        broken.circle(0, 0, 5);
        broken.setFill(bad);
        broken.circle(10, 0, 5);
        broken.endFrame();
        const data = fake.uploads.at(-1) as Float32Array;
        const words = new Uint32Array(data.buffer);
        // a flat color: no paint kind, the color of the fallback
        expect(data[13]).toBe(InstanceKind.Circle);
        expect(words[14]).toBe(packRgba(51, 102, 153, 255));
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain("undeclared identifier");
        warn.mockRestore();
    });

    it("forgets the programs when the context is lost, and builds them again", () => {
        const s = water();
        renderer.setStroke(null);
        renderer.setFill(s);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        const before = fake.named("createProgram").length;
        renderer.canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        renderer.canvas.dispatchEvent(new Event("webglcontextrestored"));
        const restored = fake.named("createProgram").length;
        expect(restored).toBe(before + 2);
        renderer.beginFrame();
        renderer.setFill(s);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        expect(fake.named("createProgram")).toHaveLength(restored + 2);
    });
});

describe("WebglRenderer two shaders on a shape", () => {
    it("draws the fill and the stroke one after the other, each with its shader", () => {
        const fragment = "vec4 paint(vec2 uv, vec2 world) { return vec4(uv, 0.0, 1.0); }";
        renderer.setFill(shader({ fragment }));
        renderer.setStroke(shader({ fragment }));
        renderer.setLineWidth(4);
        renderer.circle(0, 0, 20);
        renderer.endFrame();
        expect(draws()).toEqual([1, 1]);
    });
});

describe("WebglRenderer sharp edges", () => {
    it("marks the pictures drawn with sharp edges, until restore() brings the smooth ones back", () => {
        renderer.save();
        renderer.setSharpEdges(true);
        renderer.image(canvasOf(4, 4), 0.3, 0, 10, 10, false);
        renderer.restore();
        renderer.image(canvasOf(4, 4), 0.3, 0, 10, 10, false);
        renderer.endFrame();
        const [sharp, smooth] = instances();
        expect(field(sharp, 13) & SHARP_EDGES).toBe(SHARP_EDGES);
        expect(field(smooth, 13) & SHARP_EDGES).toBe(0);
        expect(field(sharp, 13) & 7).toBe(InstanceKind.Image);
    });
});
