/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Camera } from "../../src/index";

function screen(camera: Camera, yUp = true, anchor: "center" | "top-left" | "bottom-left" = "center"): Camera {
    return camera.setScreen(800, 600, yUp, anchor);
}

describe("Camera", () => {
    it("puts its position at the center of the viewport, Y up", () => {
        const camera = screen(new Camera({ x: 10, y: 20 }));
        expect(camera.worldToScreen(10, 20).toArray()).toEqual([400, 300]);
        expect(camera.worldToScreen(11, 21).toArray()).toEqual([401, 299]);
        expect(camera.screenToWorld(400, 300).toArray()).toEqual([10, 20]);
    });

    it("follows the anchor and the axis of the sketch", () => {
        const camera = new Camera();
        expect(screen(camera, false, "top-left").worldToScreen(5, 5).toArray()).toEqual([5, 5]);
        expect(screen(camera, true, "bottom-left").worldToScreen(5, 5).toArray()).toEqual([5, 595]);
    });

    it("zooms and rotates around its position, anticlockwise in a Y-up world", () => {
        const camera = screen(new Camera({ zoom: 2, rotation: Math.PI / 2 }));
        // the camera turned a quarter anticlockwise: the world +x axis now points down the screen
        const p = camera.worldToScreen(10, 0);
        expect(p.x).toBeCloseTo(400);
        expect(p.y).toBeCloseTo(320);
        const back = camera.screenToWorld(p.x, p.y);
        expect(back.x).toBeCloseTo(10);
        expect(back.y).toBeCloseTo(0);
    });

    it("maps its normalized viewport to canvas pixels", () => {
        const camera = screen(new Camera({ viewport: { x: 0.5, y: 0, width: 0.5, height: 0.5 } }));
        expect(camera.screenViewport()).toMatchObject({ x: 400, y: 0, width: 400, height: 300 });
        expect(camera.worldToScreen(0, 0).toArray()).toEqual([600, 150]);
        expect(camera.containsScreen(600, 100)).toBe(true);
        expect(camera.containsScreen(300, 100)).toBe(false);
        expect(camera.containsScreen(600, 300)).toBe(false);
    });

    it("gives the visible world area", () => {
        const camera = screen(new Camera({ x: 100, zoom: 2 }));
        expect(camera.visibleBounds()).toMatchObject({ x: -100, y: -150, width: 400, height: 300 });
    });

    it("follows a target, rigidly or smoothly", () => {
        const target = { x: 100, y: 50 };
        const camera = screen(new Camera()).follow(target, { offset: { x: 0, y: 10 } });
        camera.update(1 / 60);
        expect(camera.position.toArray()).toEqual([100, 60]);

        target.x = 200;
        camera.follow(target, { smoothing: 0.5 });
        camera.update(0.5);
        // 0.5 s at a smoothing of 0.5 covers 1 - e^-1 of the 100 units to the target
        const smoothedX = 100 + 100 * (1 - Math.exp(-1));
        expect(camera.x).toBeCloseTo(smoothedX);
        expect(camera.target).toBe(target);
        camera.follow(null);
        camera.update(1);
        expect(camera.x).toBeCloseTo(smoothedX);
    });

    it("animates moves, zooms and rotations, and resolves at the end", async () => {
        const camera = screen(new Camera());
        const easing = (t: number): number => t;
        let done = false;
        const move = camera.moveTo(100, -50, { duration: 1, easing }).then(() => {
            done = true;
        });
        const zoom = camera.zoomTo(3, { duration: 2, easing });
        camera.update(0.5);
        expect(camera.position.toArray()).toEqual([50, -25]);
        expect(camera.zoom).toBe(1.5);
        expect(camera.animating).toBe(true);
        camera.update(0.5);
        await move;
        expect(done).toBe(true);
        camera.update(1);
        await zoom;
        expect([camera.x, camera.y, camera.zoom, camera.animating]).toEqual([100, -50, 3, false]);
    });

    it("lets an animated move win over the follow, and resolves a replaced animation", async () => {
        const camera = screen(new Camera()).follow({ x: 500, y: 500 });
        const first = camera.rotateTo(1, { duration: 1 });
        const second = camera.rotateTo(2, { duration: 1 });
        await first;
        void camera.moveTo(10, 10, { duration: 1 });
        camera.update(0.5);
        expect(camera.x).toBeLessThan(10);
        camera.stop();
        await second;
        expect(camera.animating).toBe(false);
    });

    it("shakes, then settles back", () => {
        const camera = screen(new Camera()).shake(10, 0.5);
        camera.update(0.1);
        expect(camera.shaking).toBe(true);
        const p = camera.worldToScreen(0, 0);
        expect(Math.abs(p.x - 400)).toBeLessThanOrEqual(8);
        camera.update(0.5);
        expect(camera.shaking).toBe(false);
        expect(camera.worldToScreen(0, 0).toArray()).toEqual([400, 300]);
    });

    it("keeps the visible area inside its bounds", () => {
        const camera = screen(new Camera({ bounds: { x: 0, y: 0, width: 2000, height: 1000 } }));
        camera.update(0);
        expect(camera.position.toArray()).toEqual([400, 300]);
        camera.position.set(1900, 900);
        camera.update(0);
        expect(camera.position.toArray()).toEqual([1600, 700]);
        camera.zoom = 0.5; // the visible area (1600 × 1200) is taller than the bounds: centered
        camera.update(0);
        expect(camera.position.toArray()).toEqual([1200, 500]);
    });
});
