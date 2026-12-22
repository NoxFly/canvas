/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Color } from "../../src/core/color/color";
import { Graphics } from "../../src/render/graphics";
import type { GlyphField, GlyphRun } from "../../src/render/renderer";
import { BitmapFont, parseBmfont, textBlock } from "../../src/text/index";
import {
    INSTANCE_FLOATS,
    InstanceKind,
    NO_NORMAL,
    NORMAL_SHIFT,
    packRgba,
    UNIT_SHIFT,
} from "../../src/webgl/instance-batch";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { TEXT_FONT } from "../text/bmfont-files";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

let fake: FakeGl;
let renderer: WebglRenderer;

function canvasOf(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** Two glyphs of 4 × 8 cut from two pages of 32 × 16. */
function runOf(pages: HTMLCanvasElement[], color: Color | null = null): GlyphRun {
    return {
        count: 2,
        pages,
        pageOf: [0, 1],
        boxes: [10, 20, 4, 8, 16, 20, 4, 8],
        crops: [8, 4, 4, 8, 16, 0, 4, 8],
        color,
    };
}

/** The instance `index` of the first batch sent: its matrix, half size, texture rectangle, kind, unit, normal, color. */
function instance(index: number, upload = 0): Record<string, unknown> {
    const data = fake.uploads[upload] as Float32Array;
    const words = new Uint32Array(data.buffer);
    const o = index * INSTANCE_FLOATS;
    const packed = data[o + 13] as number;
    return {
        matrix: Array.from(data.subarray(o, o + 6)),
        half: Array.from(data.subarray(o + 6, o + 8)),
        uv: Array.from(data.subarray(o + 8, o + 12)),
        kind: packed & 7,
        unit: (packed >> UNIT_SHIFT) & 7,
        normal: packed >> NORMAL_SHIFT,
        color: words[o + 14],
    };
}

beforeEach(() => {
    fake = createFakeGl();
    renderer = new WebglRenderer(canvasOf(200, 100), fake.gl);
});

describe("WebglRenderer.glyphs", () => {
    it("adds one image instance per glyph, its page on a texture unit, its part of the page as uv", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setFill("#00ff00");
        renderer.glyphs(runOf(pages));
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
        expect(instance(0)).toEqual({
            matrix: [1, 0, 0, 1, 12, 24],
            half: [2, 4],
            uv: [0.25, 0.25, 0.375, 0.75],
            kind: InstanceKind.Image,
            unit: 0,
            normal: 0,
            color: packRgba(0, 255, 0, 255),
        });
        expect(instance(1)).toMatchObject({ matrix: [1, 0, 0, 1, 18, 24], uv: [0.5, 0, 0.625, 0.5], unit: 1 });
    });

    it("takes the color of the run, faded by the opacity, and draws nothing without a fill", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setAlpha(0.5);
        renderer.glyphs(runOf(pages, new Color(1, 0, 0)));
        renderer.setFill(null);
        renderer.glyphs(runOf(pages));
        renderer.endFrame();
        expect(fake.uploads[0]?.length).toBe(2 * INSTANCE_FLOATS);
        expect(instance(0).color).toBe(packRgba(255, 0, 0, 128));
    });

    it("draws the shadows of the whole run first, without a normal", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setShadow("#000000", 0, 2, 3);
        renderer.glyphs(runOf(pages));
        renderer.endFrame();
        const kinds = [0, 1, 2, 3].map((index: number): unknown => instance(index).kind);
        expect(kinds).toEqual([InstanceKind.Mask, InstanceKind.Mask, InstanceKind.Image, InstanceKind.Image]);
        expect(instance(0)).toMatchObject({ matrix: [1, 0, 0, 1, 14, 27], normal: NO_NORMAL });
    });

    it("samples the pages with the smoothing of the state", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setSmoothing(false);
        renderer.glyphs(runOf(pages));
        renderer.endFrame();
        const gl = fake.gl;
        const filters = fake
            .named("texParameteri")
            .filter((call): boolean => call.args[1] === gl.TEXTURE_MAG_FILTER)
            .map((call): unknown => call.args[2]);
        // the two pages, after the textures of the renderer itself
        expect(filters.slice(-2)).toEqual([gl.NEAREST, gl.NEAREST]);
    });

    it("draws a text block in a bitmap font in the batch of the shapes, on whole device pixels", () => {
        const font = new BitmapFont(parseBmfont(TEXT_FONT), [canvasOf(64, 16), canvasOf(64, 16)]);
        const g = new Graphics(renderer, 200, 100);
        renderer.setTransform(1.5, 0, 0, 1.5, 0.3, 0);
        renderer.setFill("#ffffff");
        renderer.rect(0, 0, 4, 4);
        g.text(textBlock("Va", { font, size: 10 }), 0, 0);
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
        const glyph = instance(2);
        const [, , , , centerX] = glyph.matrix as number[];
        const [halfWidth] = glyph.half as number[];
        // the edges of "a" in device pixels
        expect((centerX as number) - (halfWidth as number) * 1.5).toBeCloseTo(11, 4);
        expect((centerX as number) + (halfWidth as number) * 1.5).toBeCloseTo(17, 4);
    });
});

describe("WebglRenderer.glyphs of distance fields", () => {
    const msdf: GlyphField = { channels: 3, range: 4, dilate: 1.5 };

    /** The stroke width (the dilation of a field) and the blur of the instance `index` of the first batch. */
    function extras(index: number): [number, number] {
        const data = fake.uploads[0] as Float32Array;
        const o = index * INSTANCE_FLOATS;
        return [data[o + 12] as number, data[o + 16] as number];
    }

    it("adds one Field instance per glyph, with its dilation, and sends the range of its unit", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setFill("#ffffff");
        renderer.glyphs({ ...runOf(pages), field: msdf });
        renderer.endFrame();
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
        expect(instance(0)).toMatchObject({ kind: InstanceKind.Field, unit: 0, normal: 0 });
        expect(instance(1)).toMatchObject({ kind: InstanceKind.Field, unit: 1 });
        expect(extras(0)).toEqual([1.5, 0]);
        const ranges = fake.named("uniform1fv").find((call): boolean => {
            const location = call.args[0] as { name: string } | null;
            return location?.name === "uFieldRange";
        });
        expect(Array.from(ranges?.args[1] as Float32Array).slice(0, 2)).toEqual([4, 4]);
    });

    it("gives one channel a negative range, and sends no range for a batch without fields", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setFill("#ffffff");
        renderer.rect(0, 0, 4, 4);
        renderer.endFrame();
        expect(fake.named("uniform1fv")).toHaveLength(0);
        renderer.glyphs({ ...runOf(pages), field: { channels: 1, range: 16, dilate: 0 } });
        renderer.endFrame();
        const ranges = fake.named("uniform1fv").at(-1)?.args[1] as Float32Array;
        expect(Array.from(ranges).slice(0, 2)).toEqual([-16, -16]);
    });

    it("sends the pages as they are, read smoothly whatever the smoothing", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        const gl = fake.gl;
        renderer.setSmoothing(false);
        renderer.setFill("#ffffff");
        renderer.glyphs({ ...runOf(pages), field: msdf });
        renderer.endFrame();
        const premultiply = fake
            .named("pixelStorei")
            .filter((call): boolean => call.args[0] === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
            .map((call): unknown => call.args[1]);
        expect(premultiply.slice(-2)).toEqual([false, false]);
        const conversions = fake
            .named("pixelStorei")
            .filter((call): boolean => call.args[0] === gl.UNPACK_COLORSPACE_CONVERSION_WEBGL)
            .map((call): unknown => call.args[1]);
        expect(conversions).toContain(gl.NONE);
        const filters = fake
            .named("texParameteri")
            .filter((call): boolean => call.args[1] === gl.TEXTURE_MAG_FILTER)
            .map((call): unknown => call.args[2]);
        expect(filters.slice(-2)).toEqual([gl.LINEAR, gl.LINEAR]);
    });

    it("blurs the shadows of a field by the blur of the state, without a normal", () => {
        const pages = [canvasOf(32, 16), canvasOf(32, 16)];
        renderer.setFill("#ffffff");
        renderer.setShadow("#000000", 3, 2, 2);
        renderer.glyphs({ ...runOf(pages), field: msdf });
        renderer.endFrame();
        expect(instance(0)).toMatchObject({ kind: InstanceKind.Field, normal: NO_NORMAL });
        expect(extras(0)).toEqual([1.5, 3]);
        expect(instance(2)).toMatchObject({ kind: InstanceKind.Field, normal: 0 });
        expect(extras(2)).toEqual([1.5, 0]);
    });

    it("builds the shader of the instances with the branch of the fields", () => {
        renderer.rect(0, 0, 4, 4);
        renderer.endFrame();
        const sources = fake.named("shaderSource").map((call): string => call.args[1] as string);
        const fragment = sources.find((source: string): boolean => source.includes("vec4 fieldColor(")) ?? "";
        expect(fragment).toContain("uniform float uFieldRange[8];");
        expect(fragment).toContain("if (vKind == 7) {");
        // the field goes through the common end of the shader: the color and the normal of the instances
        const branch = fragment.slice(fragment.indexOf("if (vKind == 7) {"));
        expect(branch.indexOf("outColor = colorFilter(color);")).toBeGreaterThan(0);
        expect(branch.slice(0, branch.indexOf("outColor = colorFilter(color);"))).not.toContain("return");
    });
});
