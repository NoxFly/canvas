/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Camera, Rect } from "../../src/index";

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

describe("Camera.fit", () => {
    /** Screen box of a world rect seen by the camera (exact for any rotation). */
    function onScreen(camera: Camera, x: number, y: number, width: number, height: number): Rect {
        const corners = [
            camera.worldToScreen(x, y),
            camera.worldToScreen(x + width, y),
            camera.worldToScreen(x, y + height),
            camera.worldToScreen(x + width, y + height),
        ];
        return Rect.fromPoints(corners);
    }

    it("zooms so that the area fills the viewport, centered on it", async () => {
        const camera = screen(new Camera());
        await camera.fit({ x: 100, y: 100, width: 400, height: 100 });
        expect(camera.zoom).toBeCloseTo(2);
        expect(camera.position.toArray()).toEqual([300, 150]);
        const box = onScreen(camera, 100, 100, 400, 100);
        expect([box.x, box.y, box.width, box.height].map(v => Math.round(v))).toEqual([0, 200, 800, 200]);
    });

    it("keeps a padding, and fits a rotated view", async () => {
        const camera = screen(new Camera({ rotation: Math.PI / 2 }));
        await camera.fit({ x: 0, y: 0, width: 100, height: 400 }, { padding: 50 });
        // turned a quarter, the 400 tall area lies along the 800 wide screen, minus 2 × 50
        expect(camera.zoom).toBeCloseTo(1.75);
        const box = onScreen(camera, 0, 0, 100, 400);
        expect(box.x).toBeCloseTo(50);
        expect(box.maxX).toBeCloseTo(750);
        expect(box.y + box.height / 2).toBeCloseTo(300);
    });

    it("centers the area whatever the anchor and axis", async () => {
        for (const [yUp, anchor] of [
            [false, "top-left"],
            [true, "bottom-left"],
        ] as const) {
            const camera = screen(new Camera(), yUp, anchor);
            await camera.fit({ x: -50, y: -50, width: 100, height: 100 });
            const box = onScreen(camera, -50, -50, 100, 100);
            expect(box.x + box.width / 2).toBeCloseTo(400);
            expect(box.y + box.height / 2).toBeCloseTo(300);
            expect(box.height).toBeCloseTo(600);
        }
    });

    it("animates with a tween, and keeps the zoom of an empty area", async () => {
        const camera = screen(new Camera({ zoom: 3 }));
        let done = false;
        const fitting = camera.fit({ x: 0, y: 0, width: 800, height: 600 }, { tween: { duration: 1 } });
        void fitting.then(() => {
            done = true;
        });
        camera.update(0.5);
        expect(camera.zoom).toBeCloseTo(2);
        camera.update(0.5);
        await fitting;
        expect(done).toBe(true);
        expect(camera.zoom).toBeCloseTo(1);
        await camera.fit({ x: 10, y: 20, width: 0, height: 0 });
        expect(camera.zoom).toBeCloseTo(1);
        expect(camera.position.toArray()).toEqual([10, 20]);
    });
});

describe("Camera.follow with a deadzone", () => {
    it("moves only once the target leaves the zone, by what sticks out", () => {
        const camera = screen(new Camera({ zoom: 2 }));
        const target = { x: 0, y: 0 };
        camera.follow(target, { deadzone: { width: 200, height: 100 } });
        // 40 world units = 80 screen pixels to the right: inside the 100 px half-width
        target.x = 40;
        camera.update(1 / 60);
        expect(camera.position.toArray()).toEqual([0, 0]);
        // 70 units = 140 px: 40 px out, 20 units
        target.x = 70;
        target.y = -40;
        camera.update(1 / 60);
        expect(camera.position.x).toBeCloseTo(20);
        expect(camera.position.y).toBeCloseTo(-15);
        expect(camera.worldToScreen(70, -40).x).toBeCloseTo(500);
    });

    it("measures the zone on screen when the camera is turned", () => {
        const camera = screen(new Camera({ rotation: Math.PI / 2 }));
        const target = { x: 0, y: 80 };
        camera.follow(target, { deadzone: { width: 200, height: 100 } });
        // turned a quarter, the world Y runs along the screen X: 80 px is inside the 100 px half-width
        camera.update(1 / 60);
        expect(camera.position.y).toBeCloseTo(0);
        target.y = 130;
        camera.update(1 / 60);
        expect(camera.position.y).toBeCloseTo(30);
        expect(camera.position.x).toBeCloseTo(0);
    });
});
