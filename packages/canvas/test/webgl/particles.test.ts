/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { beforeEach, describe, expect, it } from "vitest";
import type { ParticleRun, ParticleShape } from "../../src/render/renderer";
import { INSTANCE_FLOATS, InstanceKind, MAX_INSTANCES, packRgba } from "../../src/webgl/instance-batch";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

let fake: FakeGl;
let renderer: WebglRenderer;

function runOf(count: number, shape: ParticleShape = "circle", softness = 0): ParticleRun {
    const run = {
        count,
        xs: new Float32Array(count),
        ys: new Float32Array(count),
        cos: new Float32Array(count).fill(1),
        sin: new Float32Array(count),
        sizes: new Float32Array(count).fill(4),
        stretches: new Float32Array(count).fill(20),
        colors: new Uint32Array(count).fill(packRgba(255, 0, 0, 255)),
        shape,
        softness,
    };

    for (let i = 0; i < count; i++) {
        run.xs[i] = i;
        run.ys[i] = 2 * i;
    }

    return run;
}

function draws(): number[] {
    return fake.named("drawArraysInstanced").map(call => call.args[3] as number);
}

beforeEach(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    fake = createFakeGl();
    renderer = new WebglRenderer(canvas, fake.gl);
});

describe("WebglRenderer.particles", () => {
    it("adds one instance per particle to the batch of the other shapes, in order", () => {
        renderer.setFill("#00ff00");
        renderer.circle(0, 0, 1);
        renderer.particles(runOf(3));
        renderer.circle(0, 0, 1);
        renderer.endFrame();
        expect(draws()).toEqual([5]);
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        const o = INSTANCE_FLOATS * 2;
        // the matrix, the center in device pixels, the radius, the kind, the color
        expect(Array.from(data.subarray(o, o + 8))).toEqual([1, 0, 0, 1, 1, 2, 2, 2]);
        expect(data[o + 13]).toBe(InstanceKind.Circle);
        expect(words[o + 14]).toBe(packRgba(255, 0, 0, 255));
        expect(data[o + 16]).toBe(0);
    });

    it("places the particles with the transform, and fades them with the opacity", () => {
        renderer.setTransform(2, 0, 0, -2, 100, 50);
        renderer.setAlpha(0.5);
        renderer.particles(runOf(2));
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        const o = INSTANCE_FLOATS;
        expect(Array.from(data.subarray(o, o + 6))).toEqual([2, 0, 0, -2, 102, 46]);
        expect(words[o + 14]).toBe(packRgba(255, 0, 0, 128));
    });

    it("turns squares and sparks by their angle; a spark is a capsule as long as its stretch", () => {
        const squares = runOf(1, "square");
        squares.cos[0] = 0;
        squares.sin[0] = 1;
        renderer.particles(squares);
        renderer.particles(runOf(1, "spark"));
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(data[0]).toBeCloseTo(0, 6);
        expect(data[1]).toBeCloseTo(1, 6);
        expect(data[2]).toBeCloseTo(-1, 6);
        expect(data[13]).toBe(InstanceKind.Rect);
        const o = INSTANCE_FLOATS;
        expect(data[o + 13]).toBe(InstanceKind.Capsule);
        // half length 10 - radius 2 = 8 of segment, plus the radius
        expect(data[o + 6]).toBe(10);
        expect(data[o + 7]).toBe(2);
        expect(data[o + 8]).toBe(8);
    });

    it("draws a soft particle smaller, with a blurred edge in device pixels", () => {
        renderer.setTransform(2, 0, 0, 2, 0, 0);
        renderer.particles(runOf(1, "circle", 1));
        renderer.endFrame();
        const data = fake.uploads[0] as Float32Array;
        expect(data[6]).toBe(1);
        expect(data[16]).toBeCloseTo(0.6 * 2 * 2, 5);
    });

    it("sends a batch each time it is full", () => {
        renderer.particles(runOf(MAX_INSTANCES + 10));
        renderer.endFrame();
        expect(draws()).toEqual([MAX_INSTANCES, 10]);
    });

    it("follows the blend mode of the state", () => {
        renderer.circle(0, 0, 1);
        renderer.setBlendMode("lighter");
        renderer.particles(runOf(2));
        renderer.endFrame();
        expect(draws()).toEqual([1, 2]);
    });

    it("draws a sprite as an image instance per particle: frame, aspect, tint, and Y up", () => {
        const image = document.createElement("canvas");
        image.width = 64;
        image.height = 32;
        const run = {
            ...runOf(2, "sprite"),
            image,
            rects: new Float32Array([0, 0, 32, 16, 32, 16, 16, 16]),
            frames: new Uint16Array([0, 1]),
            upright: true,
        };
        renderer.particles(run);
        renderer.endFrame();
        expect(draws()).toEqual([2]);
        const data = fake.uploads[0] as Float32Array;
        const words = new Uint32Array(data.buffer);
        // the first frame is twice as wide as high: half size 2 × 1; its picture is upside down for Y up
        expect(data[13]).toBe(InstanceKind.Image);
        expect(Array.from(data.subarray(4, 12))).toEqual([0, 0, 2, 1, 0, 0.5, 0.5, 0]);
        expect(words[14]).toBe(packRgba(255, 0, 0, 255));
        const o = INSTANCE_FLOATS;
        expect(Array.from(data.subarray(o + 6, o + 12))).toEqual([2, 2, 0.5, 1, 0.75, 0.5]);
    });

    it("draws nothing for a sprite run whose picture is not ready", () => {
        const image = document.createElement("canvas");
        image.width = 0;
        image.height = 0;
        renderer.particles({ ...runOf(1, "sprite"), image, rects: new Float32Array(4), frames: new Uint16Array(1) });
        renderer.endFrame();
        expect(draws()).toEqual([]);
    });
});
