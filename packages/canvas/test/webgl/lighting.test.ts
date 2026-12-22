/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it, vi } from "vitest";
import { Canvas2dRenderer } from "../../src/render/canvas2d-renderer";
import type { Graphics } from "../../src/render/graphics";
import { Camera } from "../../src/sketch/camera";
import type { Sketch } from "../../src/sketch/sketch";
import { type Lighting, lighting } from "../../src/webgl/lighting";
import { WebglRenderer } from "../../src/webgl/webgl-renderer";
import { createWorld } from "../../src/world/world";
import { createFakeGl, type FakeGl } from "./fake-gl";
import "../helpers/env";

interface Setup {
    fake: FakeGl;
    renderer: WebglRenderer;
    lights: Lighting;
    camera: Camera;
    /** Runs what a sketch does around a frame: the plugin prepares, the world is drawn, the frame ends. */
    frame(): void;
}

function setup(options: Parameters<typeof lighting>[0] = {}): Setup {
    const fake = createFakeGl();
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const renderer = new WebglRenderer(canvas, fake.gl);
    const lights = lighting(options);
    const camera = new Camera();
    camera.setScreen(200, 100, true, "center");
    const sketch = { renderer, pixelRatio: 1, camera } as unknown as Sketch;
    lights.install(sketch);

    return {
        fake,
        renderer,
        lights,
        camera,
        frame(): void {
            renderer.beginFrame();
            lights.beforeDraw({} as Graphics, camera, sketch);
            renderer.circle(0, 0, 5);
            renderer.endFrame();
        },
    };
}

describe("lighting() with several cameras", () => {
    it("places the lights for the main camera, not for the ones drawn after it", () => {
        const { fake, lights, camera, renderer } = setup();
        lights.add({ x: 10, y: 0, radius: 50 });
        const inset = new Camera({ zoom: 4 });
        inset.setScreen(200, 100, true, "center");
        const sketch = { renderer, pixelRatio: 1, camera } as unknown as Sketch;
        renderer.beginFrame();
        lights.beforeDraw({} as Graphics, camera, sketch);
        lights.beforeDraw({} as Graphics, inset, sketch);
        renderer.circle(0, 0, 5);
        renderer.endFrame();
        // the light is at x = 100 + 10 pixels from the left, at the zoom of the main camera
        expect(sent(fake, "uLights")[0]).toBeCloseTo(110, 5);
    });
});

/** The values of an array of vec4 sent by the last frame, from its first call. */
function sent(fake: FakeGl, name: string): number[] {
    const index = ["uLights", "uBoxes", "uSegments", "uPolygons"].indexOf(name);
    const calls = fake.named("uniform4fv");
    return Array.from(calls[index]?.args[1] as Float32Array);
}

describe("lighting()", () => {
    it("is a plugin that runs as an effect of the renderer, before the others", () => {
        const { fake, lights, frame } = setup();
        expect(lights.name).toBe("lighting");
        frame();
        // the pass of the lighting, on the canvas
        expect(fake.named("drawArrays")).toHaveLength(1);
        expect(fake.named("drawArraysInstanced")).toHaveLength(1);
    });

    it("draws the picture as it is when it is off", () => {
        const { fake, lights, frame } = setup();
        lights.enabled = false;
        frame();
        expect(fake.named("drawArrays")).toHaveLength(0);
    });

    it("warns once and does nothing without the WebGL renderer", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const canvas = document.createElement("canvas");
        const sketch = { renderer: new Canvas2dRenderer(canvas), pixelRatio: 1 } as unknown as Sketch;
        expect(lighting().install(sketch)).toBeUndefined();
        expect(warn.mock.calls.some(call => String(call[0]).includes("needs the WebGL renderer"))).toBe(true);
        warn.mockRestore();
    });

    it("lets go of the effect when it is removed", () => {
        const fake = createFakeGl();
        const canvas = document.createElement("canvas");
        const renderer = new WebglRenderer(canvas, fake.gl);
        const lights = lighting();
        const remove = lights.install({ renderer, pixelRatio: 1 } as unknown as Sketch);
        remove?.();
        renderer.beginFrame();
        renderer.endFrame();
        expect(fake.named("drawArrays")).toHaveLength(0);
    });

    it("puts a light on the canvas in device pixels, from the bottom-left corner", () => {
        const { fake, lights, frame } = setup();
        lights.add({ x: 0, y: 0, radius: 50, color: "#ff0000", intensity: 2 });
        lights.add({ x: 20, y: 10, radius: 30 });
        frame();
        const data = sent(fake, "uLights");
        // the middle of a 200 × 100 canvas
        expect(data.slice(0, 4)).toEqual([100, 50, 50, 2]);
        expect(data.slice(4, 8)).toEqual([1, 0, 0, 1]);
        // omnidirectional: the cosine of the cone is below -1
        expect(data[11]).toBe(-2);
        // no height: it ignores the normals
        expect(data.slice(12, 16)).toEqual([-1, 0, 32, 0]);
        // 20 to the right, 10 up in the world: Y goes up on the canvas too
        expect(data.slice(16, 20)).toEqual([120, 60, 30, 1]);
    });

    it("follows the camera: its position, its zoom and the size of the light", () => {
        const { fake, lights, camera, frame } = setup();
        camera.position.set(10, 0);
        camera.zoom = 2;
        lights.add({ x: 10, y: 0, radius: 40 });
        frame();
        const data = sent(fake, "uLights");
        expect(data.slice(0, 3)).toEqual([100, 50, 80]);
    });

    it("makes a cone of a light with a spread: its direction and the cosines of its edges", () => {
        const { fake, lights, frame } = setup();
        lights.add({ x: 0, y: 0, radius: 50, angle: Math.PI / 2, spread: Math.PI / 4, softness: 0 });
        frame();
        const data = sent(fake, "uLights");
        expect(data[8]).toBeCloseTo(0, 5);
        // up in the world is up on the canvas, where Y goes up
        expect(data[9]).toBeCloseTo(1, 5);
        expect(data[10]).toBeCloseTo(Math.cos(Math.PI / 4), 5);
        expect(data[11]).toBeCloseTo(Math.cos(Math.PI / 4), 5);
    });

    it("skips the lights that are off, and warns once about the ones over the limit", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { fake, lights, frame } = setup({ maxLights: 2 });
        const off = lights.add({ x: 5, y: 0, radius: 20 });
        off.enabled = false;

        for (let i = 0; i < 4; i++) {
            lights.add({ x: i * 10, y: 0, radius: 20 });
        }

        frame();
        const count = fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === "uLightCount");
        expect(count?.args[1]).toBe(2);
        expect(sent(fake, "uLights")[0]).toBe(100);
        expect(warn.mock.calls.filter(call => String(call[0]).includes("lights are used"))).toHaveLength(1);
        warn.mockRestore();
    });

    it("sends the boxes and the segments of the occluders, and the ones of the colliders of a world", () => {
        const { fake, lights, frame } = setup();
        lights.add({ x: 0, y: 0, radius: 300 });
        lights.boxes = [-10, -5, 10, 5];
        lights.segments = [0, 0, 20, 0];
        const world = createWorld();
        world.spawn({ x: 40, y: 0, shape: { type: "rect", width: 20, height: 20 }, body: "static" });
        // a body that moves is not an occluder, unless asked
        world.spawn({ x: -40, y: 0, shape: { type: "rect", width: 20, height: 20 } });
        lights.occludeWorld(world);
        frame();
        const boxes = sent(fake, "uBoxes");
        expect(boxes.slice(0, 4)).toEqual([90, 45, 110, 55]);
        expect(boxes.slice(4, 8)).toEqual([130, 40, 150, 60]);
        // the box that moves is not there
        expect(boxes.slice(8, 12)).toEqual([0, 0, 0, 0]);
        expect(sent(fake, "uSegments").slice(0, 4)).toEqual([100, 50, 120, 50]);
        const count = (name: string): unknown =>
            fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === name)?.args[1];
        expect(count("uBoxCount")).toBe(2);
        // one run of one loose segment
        expect(count("uPolygonCount")).toBe(1);
        expect(sent(fake, "uPolygons").slice(0, 2)).toEqual([0, -1]);
    });

    it("turns the boxes into segments when the camera is turned, and the circles into polygons", () => {
        const { fake, lights, camera, frame } = setup();
        camera.rotation = 0.3;
        lights.boxes = [-10, -5, 10, 5];
        frame();
        const count = (name: string): unknown =>
            fake.named("uniform1f").find(call => (call.args[0] as { name: string }).name === name)?.args[1];
        expect(count("uBoxCount")).toBe(0);
        // the four sides of the diamond, around an inside of its own
        expect(count("uPolygonCount")).toBe(1);
        expect(sent(fake, "uPolygons").slice(0, 2)).toEqual([0, 4]);

        const world = createWorld();
        world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 10 }, body: "static" });
        const next = setup();
        next.lights.add({ x: 50, y: 0, radius: 100 });
        next.lights.occludeWorld(world, { circleSides: 6 });
        next.frame();
        expect(sent(next.fake, "uPolygons").slice(0, 2)).toEqual([0, 6]);
        // the hexagon goes around the circle: its corners are farther than the radius
        const segments = sent(next.fake, "uSegments");
        expect(Math.hypot((segments[0] as number) - 100, (segments[1] as number) - 50)).toBeCloseTo(
            10 / Math.cos(Math.PI / 6),
            5,
        );
    });

    it("shades with every shape of collider: polygons, capsules, segments, and the parts of a compound body", () => {
        const { fake, lights, frame } = setup();
        lights.add({ x: 0, y: 0, radius: 300 });
        const world = createWorld();
        const triangle = [
            { x: -10, y: -10 },
            { x: 10, y: -10 },
            { x: 0, y: 10 },
        ];
        world.spawn({ collider: { type: "polygon", points: triangle }, body: "static" });
        world.spawn({ x: 50, collider: { type: "capsule", radius: 5, height: 30 }, body: "static" });
        world.spawn({ collider: { type: "segment", a: { x: -60, y: -20 }, b: { x: -40, y: -20 } }, body: "static" });
        const root = world.spawn({ y: -40, body: "static" });
        world.spawn({ parent: root, x: 20, collider: { type: "box", width: 10, height: 10 } });
        lights.occludeWorld(world);
        frame();
        // the triangle by its 3 sides, the capsule by 12 (5 per end, 2 sides) around an inside, the segment alone
        expect(sent(fake, "uPolygons").slice(0, 6)).toEqual([0, 3, 3, 12, 15, -1]);
        // the part of the static body is a box where its parent puts it
        expect(sent(fake, "uBoxes").slice(0, 4)).toEqual([115, 5, 125, 15]);
        const segments = sent(fake, "uSegments");

        // every corner around the capsule is out of it: its core goes from (150, 40) to (150, 60) on the canvas
        for (let k = 3; k < 15; k++) {
            const x = segments[k * 4] as number;
            const y = segments[k * 4 + 1] as number;
            const along = Math.min(Math.max(y, 40), 60);
            const distance = Math.hypot(x - 150, y - along);
            expect(distance).toBeGreaterThan(5 - 1e-4);
            expect(distance).toBeLessThan(5 / Math.cos(Math.PI / 10) + 1e-4);
        }
    });

    it("has lights that can be removed and cleared", () => {
        const { lights } = setup();
        const a = lights.add({ x: 0, y: 0, radius: 1 });
        lights.add({ x: 0, y: 0, radius: 1 });
        lights.remove(a);
        expect(lights.lights).toHaveLength(1);
        lights.clear();
        expect(lights.lights).toHaveLength(0);
    });
});
