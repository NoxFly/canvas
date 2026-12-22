/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type CameraControlsOptions, cameraControls } from "../../src/controls/index";
import { Camera, domPlatform, Input, Rect } from "../../src/index";
import type { Sketch } from "../../src/sketch/sketch";

let canvas: HTMLCanvasElement;
let camera: Camera;
let input: Input;
let sketch: Sketch;
/** Time of the next pointer event, ms. */
let now = 0;

const STEP = 1 / 60;

/** The canvas sits at (10, 20) of the page, 200 x 100, the world origin in its middle (Y up). */
function pointer(type: string, x: number, y: number, init: PointerEventInit = {}): void {
    const event = new PointerEvent(type, {
        clientX: x + 10,
        clientY: y + 20,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        bubbles: true,
        ...init,
    });
    Object.defineProperty(event, "timeStamp", { value: now });
    canvas.dispatchEvent(event);
}

/** Presses at the first point, moves through the others (16 ms apart), releases at the last one. */
function drag(points: [number, number][], init: PointerEventInit = {}): void {
    const [first] = points;
    const last = points[points.length - 1];

    if (!first || !last) {
        return;
    }

    pointer("pointerdown", ...first, { buttons: 1, ...init });

    for (const point of points.slice(1)) {
        now += 16;
        pointer("pointermove", ...point, { buttons: 1, ...init });
    }

    pointer("pointerup", ...last, init);
}

function wheel(x: number, y: number, deltaY: number): void {
    const event = new WheelEvent("wheel", { deltaY, bubbles: true });
    // happy-dom's WheelEvent ignores the mouse fields of its init
    Object.defineProperties(event, { clientX: { value: x + 10 }, clientY: { value: y + 20 } });
    canvas.dispatchEvent(event);
}

function install(options: CameraControlsOptions = {}): ReturnType<typeof cameraControls> {
    const controls = cameraControls(options);
    controls.install(sketch);
    return controls;
}

function steps(controls: ReturnType<typeof cameraControls>, count: number): void {
    for (let i = 0; i < count; i++) {
        controls.beforeUpdate(STEP, sketch);
    }
}

beforeEach(() => {
    now = 0;
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    canvas.getBoundingClientRect = (): DOMRect => ({ left: 10, top: 20, width: 200, height: 100 }) as DOMRect;
    canvas.setPointerCapture = (): void => {};
    camera = new Camera().setScreen(200, 100, true, "center");
    input = new Input({ platform: domPlatform({ canvas }), camera, cameraAt: () => camera });
    sketch = { canvas, input, camera, cameras: [camera], yUp: true } as unknown as Sketch;
});

afterEach(() => {
    input.destroy();
    canvas.remove();
});

describe("cameraControls: pan", () => {
    it("keeps the grabbed world point under the pointer", () => {
        install({ pan: { inertia: 0 } });
        drag([
            [100, 50],
            [130, 50],
            [150, 30],
        ]);
        expect(camera.position.toArray()).toEqual([-50, -20]);
        expect(camera.screenToWorld(150, 30).toArray()).toEqual([0, 0]);
    });

    it("pans whatever the zoom and rotation, and stops the follow", () => {
        install({ pan: { inertia: 0 } });
        camera.zoom = 2;
        camera.rotation = Math.PI / 2;
        camera.follow({ x: 0, y: 0 });
        const grabbed = camera.screenToWorld(60, 40).clone();
        drag([
            [60, 40],
            [90, 70],
        ]);
        const under = camera.screenToWorld(90, 70);
        expect(under.x).toBeCloseTo(grabbed.x);
        expect(under.y).toBeCloseTo(grabbed.y);
        expect(camera.target).toBeNull();
    });

    it("never pans with a pointer claimed by another plugin", () => {
        install({ pan: { inertia: 0 } });

        input.on("pointerdown", e => {
            input.claim(e.pointerId, "selection");
        });

        drag([
            [100, 50],
            [150, 50],
        ]);
        expect(camera.position.toArray()).toEqual([0, 0]);
    });

    it("pans with the buttons asked only", () => {
        install({ pan: { buttons: [1], inertia: 0 } });
        drag([
            [100, 50],
            [150, 50],
        ]);
        expect(camera.position.toArray()).toEqual([0, 0]);
        drag(
            [
                [100, 50],
                [150, 50],
            ],
            { button: 1, buttons: 4 },
        );
        expect(camera.position.toArray()).toEqual([-50, 0]);
    });

    it("glides after the release, slower and slower, but not after a pause", () => {
        const controls = install();
        drag([
            [100, 50],
            [110, 50],
            [120, 50],
            [130, 50],
        ]);
        const released = camera.x;
        steps(controls, 1);
        const first = released - camera.x;
        // 10 px each 16 ms: 625 px/s, to the left for the camera
        expect(first).toBeCloseTo(625 * STEP, 0);
        steps(controls, 1);
        expect(released - first - camera.x).toBeLessThan(first);
        steps(controls, 120);
        const stopped = camera.x;
        steps(controls, 1);
        expect(camera.x).toBe(stopped);

        pointer("pointerdown", 100, 50, { buttons: 1 });
        now += 16;
        pointer("pointermove", 120, 50, { buttons: 1 });
        now += 200;
        pointer("pointerup", 120, 50);
        const still = camera.x;
        steps(controls, 5);
        expect(camera.x).toBe(still);
    });

    it("stops the glide on the bounds", () => {
        const controls = install();
        // the camera may go from -50 to 50
        camera.bounds = new Rect(-150, -50, 300, 100);
        camera.x = -25;
        drag([
            [100, 50],
            [110, 50],
            [120, 50],
        ]);
        camera.update(0);
        expect(camera.x).toBe(-45);
        steps(controls, 1);
        // what the frame does: the bounds push the camera back
        camera.update(0);
        const edge = camera.x;
        expect(edge).toBeCloseTo(-50);
        // the glide stopped there: the next steps leave the camera alone
        steps(controls, 2);
        expect(camera.x).toBe(edge);
    });
});

describe("cameraControls: zoom", () => {
    it("zooms around the pointer at once without smoothing, within min and max", () => {
        install({ zoom: { smooth: 0, max: 2 } });
        const before = camera.screenToWorld(150, 20).clone();
        wheel(150, 20, -100);
        expect(camera.zoom).toBeCloseTo(Math.exp(0.2));
        const after = camera.screenToWorld(150, 20);
        expect(after.x).toBeCloseTo(before.x);
        expect(after.y).toBeCloseTo(before.y);
        wheel(150, 20, -2000);
        expect(camera.zoom).toBe(2);
    });

    it("eases the wheel zoom over the steps, the point under the pointer staying there", () => {
        const controls = install();
        const before = camera.screenToWorld(40, 70).clone();
        wheel(40, 70, 100);
        wheel(40, 70, 100);
        expect(camera.zoom).toBe(1);
        steps(controls, 1);
        expect(camera.zoom).toBeLessThan(1);
        expect(camera.zoom).toBeGreaterThan(Math.exp(-0.4));
        steps(controls, 60);
        expect(camera.zoom).toBeCloseTo(Math.exp(-0.4), 3);
        const after = camera.screenToWorld(40, 70);
        expect(after.x).toBeCloseTo(before.x);
        expect(after.y).toBeCloseTo(before.y);
    });

    it("gives way to a zoom set by someone else", () => {
        const controls = install();
        wheel(100, 50, -100);
        steps(controls, 1);
        camera.zoom = 3;
        steps(controls, 30);
        expect(camera.zoom).toBe(3);
    });
});

describe("cameraControls: fingers, rotation, keys", () => {
    function finger(type: string, id: number, x: number, y: number): void {
        pointer(type, x, y, { pointerId: id, pointerType: "touch", isPrimary: id === 1, buttons: 1 });
    }

    it("pinches: the world points under the fingers stay under them", () => {
        install({ rotate: true });
        const a = camera.screenToWorld(80, 50).clone();
        const b = camera.screenToWorld(120, 50).clone();
        finger("pointerdown", 1, 80, 50);
        finger("pointerdown", 2, 120, 50);
        // the fingers part, turn and slide together
        finger("pointermove", 1, 60, 60);
        finger("pointermove", 2, 140, 20);
        const underA = camera.screenToWorld(60, 60);
        expect(underA.x).toBeCloseTo(a.x);
        expect(underA.y).toBeCloseTo(a.y);
        const underB = camera.screenToWorld(140, 20);
        expect(underB.x).toBeCloseTo(b.x);
        expect(underB.y).toBeCloseTo(b.y);
        expect(camera.zoom).toBeGreaterThan(1);
        expect(camera.rotation).not.toBe(0);
    });

    it("does not glide with what a pinch moved", () => {
        const controls = install();
        finger("pointerdown", 1, 80, 50);
        now += 16;
        finger("pointermove", 1, 90, 50);
        now += 16;
        finger("pointermove", 1, 100, 50);
        finger("pointerdown", 2, 160, 50);
        now += 16;
        finger("pointermove", 2, 190, 50);
        finger("pointerup", 2, 190, 50);
        finger("pointerup", 1, 100, 50);
        const released = camera.position.clone();
        steps(controls, 10);
        expect(camera.position.toArray()).toEqual(released.toArray());
    });

    it("rotates with a right drag around the press point", () => {
        install({ rotate: true });
        const pivot = camera.screenToWorld(60, 40).clone();
        drag(
            [
                [60, 40],
                [160, 40],
            ],
            { button: 2, buttons: 2 },
        );
        // dragged right: the scene turns clockwise on screen, the camera anticlockwise
        expect(camera.rotation).toBeCloseTo(1);
        const under = camera.screenToWorld(60, 40);
        expect(under.x).toBeCloseTo(pivot.x);
        expect(under.y).toBeCloseTo(pivot.y);
    });

    it("pans with the arrows and zooms with + and -, when asked", () => {
        const controls = install({ keys: true, zoom: { smooth: 0 } });
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight", key: "ArrowRight" }));
        steps(controls, 30);
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight", key: "ArrowRight" }));
        expect(camera.x).toBeCloseTo(300);
        expect(camera.y).toBeCloseTo(0);
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Equal", key: "+", shiftKey: true }));
        steps(controls, 60);
        expect(camera.zoom).toBeCloseTo(Math.exp(1.5));
        expect(camera.x).toBeCloseTo(300);
    });

    it("leaves the cameras it is not given, and everything once disabled", () => {
        const controls = install({ pan: { inertia: 0 }, cameras: [] });
        drag([
            [100, 50],
            [150, 50],
        ]);
        wheel(100, 50, -100);
        steps(controls, 30);
        expect(camera.position.toArray()).toEqual([0, 0]);
        expect(camera.zoom).toBe(1);
        controls.cameras = null;
        controls.enabled = false;
        drag([
            [100, 50],
            [150, 50],
        ]);
        expect(camera.position.toArray()).toEqual([0, 0]);
    });
});
