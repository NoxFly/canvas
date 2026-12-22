/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import { MESH_SLOW_TRIANGLES, meshTriangles } from "../../src/render/mesh";
import { MESH_COLORED, MESH_TEXTURED } from "../../src/webgl/shaders";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createGraphics, record } from "../helpers/env";
import { createFakeGl, type FakeGl } from "../webgl/fake-gl";
import "../helpers/env";

function canvasOf(width = 200, height = 100): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/** A 2x1 quad as two triangles, uvs over the whole image. */
const QUAD = {
    vertices: [0, 0, 10, 0, 10, 10, 0, 10],
    uvs: [0, 1, 1, 1, 1, 0, 0, 0],
    indices: [0, 1, 2, 0, 2, 3],
};

describe("meshTriangles", () => {
    it("counts the triangles of the indices, or of the vertices taken three by three", () => {
        expect(meshTriangles(QUAD, true)).toBe(2);
        expect(meshTriangles({ vertices: [0, 0, 1, 0, 0, 1, 5, 5, 6, 5, 5, 6] }, false)).toBe(2);
    });

    it("refuses what is not enough", () => {
        expect(() => meshTriangles({ vertices: QUAD.vertices }, true)).toThrow("uvs");
        expect(() => meshTriangles({ vertices: QUAD.vertices, colors: [255] }, false)).toThrow("colors");
        expect(() => meshTriangles({ vertices: QUAD.vertices, indices: [0, 1, 9] }, false)).toThrow("index 9");
    });
});

describe("Canvas2D mesh", () => {
    it("fills the triangles as one path, each turned the same way", () => {
        const g = createGraphics(100, 100);
        const log = record(() => g.fill("red").mesh({ vertices: [0, 0, 10, 0, 10, 10, 0, 0, 10, 10, 0, 10] }));
        // the second triangle goes the other way round: it is swapped
        expect(log.filter(entry => entry[0] === "moveTo")).toHaveLength(2);
        expect(log.filter(entry => entry[0] === "fill")).toHaveLength(1);
    });

    it("shades each triangle with the average of its colors", () => {
        const g = createGraphics(100, 100);
        const log = record(() =>
            g.mesh({
                vertices: [0, 0, 10, 0, 0, 10],
                colors: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255],
            }),
        );
        expect(log).toContainEqual(["fillStyle=", "rgba(85, 85, 85, 1)"]);
        expect(log.filter(entry => entry[0] === "fill")).toHaveLength(1);
    });

    it("draws the image through one clipped affine map for each triangle", () => {
        const g = createGraphics(100, 100);
        const image = Object.assign(document.createElement("canvas"), { width: 20, height: 10 });
        const log = record(() => g.mesh({ ...QUAD, image }));
        expect(log.filter(entry => entry[0] === "clip")).toHaveLength(2);
        expect(log.filter(entry => entry[0] === "drawImage")).toHaveLength(2);
        // the first triangle: uv (0, 1) -> (0, 0), (1, 1) -> (10, 0), (1, 0) -> (10, 10) on a 20x10 picture
        const transform = log.find(entry => entry[0] === "transform") as unknown[];
        expect(transform.slice(1).map(value => Number(value) + 0)).toEqual([0.5, 0, 0, -1, 0, 10]);
    });

    it("warns once above the size where it is slow", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const g = createGraphics(100, 100);
        const vertices = new Float32Array((MESH_SLOW_TRIANGLES + 1) * 6);
        g.mesh({ vertices });
        g.mesh({ vertices });
        expect(warn.mock.calls.filter(call => String(call[0]).includes("slow"))).toHaveLength(1);
        warn.mockRestore();
    });
});

describe("WebGL mesh", () => {
    let fake: FakeGl;
    let renderer: WebglRenderer;

    function image(): HTMLCanvasElement {
        return Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
    }

    /** The slots (the high byte of the last word) of the vertices sent first. */
    function slots(): number[] {
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        const out: number[] = [];

        for (let i = 0; i < data.length / 7; i++) {
            out.push((words[i * 7 + 6] as number) >>> 8);
        }

        return out;
    }

    beforeEach(() => {
        fake = createFakeGl();
        renderer = new WebglRenderer(canvasOf(), fake.gl);
    });

    it("sends a textured mesh as indexed triangles with the uvs where the edge goes", () => {
        renderer.mesh(QUAD, image());
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(fake.named("drawElements")[0]?.args[1]).toBe(6);
        expect(slots()).toEqual([MESH_TEXTURED, MESH_TEXTURED, MESH_TEXTURED, MESH_TEXTURED]);
        // vertex 1: x, y, then u, v
        expect(Array.from(data.subarray(7, 11))).toEqual([10, 0, 1, 1]);
    });

    it("sends the colors of the vertices, faded by the opacity", () => {
        renderer.setAlpha(0.5);
        renderer.mesh({ vertices: [0, 0, 10, 0, 0, 10], colors: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255] });
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        expect(slots()).toEqual([MESH_COLORED, MESH_COLORED, MESH_COLORED]);
        expect(words[5]).toBe(0x800000ff);
    });

    it("takes the fill of the state when it has no image and no colors", () => {
        renderer.setFill("#ff0000");
        renderer.mesh({ vertices: [0, 0, 10, 0, 0, 10] });
        renderer.endFrame();
        expect(slots()).toEqual([0, 0, 0]);
        expect(fake.named("drawElements")[0]?.args[1]).toBe(3);
    });

    it("keeps the meshes of one picture in one call, and sends the others apart", () => {
        const first = image();
        renderer.mesh(QUAD, first);
        renderer.mesh(QUAD, first);
        renderer.endFrame();
        expect(fake.named("drawElements").map(call => call.args[1])).toEqual([12]);

        renderer.mesh(QUAD, first);
        renderer.mesh(QUAD, image());
        renderer.endFrame();
        expect(fake.named("drawElements").map(call => call.args[1])).toEqual([12, 6, 6]);
    });

    it("stays in the order of drawing between instances and meshes", () => {
        renderer.rect(0, 0, 5, 5);
        renderer.mesh(QUAD, image());
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        const order = fake.calls
            .filter(call => call.name === "drawArraysInstanced" || call.name === "drawElements")
            .map(call => call.name);
        expect(order).toEqual(["drawArraysInstanced", "drawElements", "drawArraysInstanced"]);
    });

    it("draws nothing for a mesh without a triangle or an invisible one", () => {
        renderer.mesh({ vertices: [0, 0, 1, 1] });
        renderer.setAlpha(0);
        renderer.mesh(QUAD, image());
        renderer.endFrame();
        expect(fake.named("drawElements")).toHaveLength(0);
    });
});

describe("Canvas2dRenderer", () => {
    it("is a renderer with a mesh", () => {
        expect(typeof Canvas2dRenderer.prototype.mesh).toBe("function");
    });
});
