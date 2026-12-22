/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Camera } from "../../src/index";
import type { Graphics } from "../../src/render/graphics";
import { Billboard, createScene, type Scene } from "../../src/scene/index";
import type { Sketch } from "../../src/sketch/sketch";
import { createGraphics, fakeCtx, record } from "../helpers/env";

const WIDTH = 200;
const HEIGHT = 100;

function camera(options: ConstructorParameters<typeof Camera>[0] = {}): Camera {
    const view = new Camera(options);
    view.setScreen(WIDTH, HEIGHT);
    return view;
}

/** What the billboard pass of the scene does to a fake sketch with these cameras. */
function draw(scene: Scene, cameras: Camera[]): ReturnType<typeof record> {
    (fakeCtx as Record<string, unknown>).globalAlpha = 1;
    const sketch = { cameras, ticker: { alpha: 1 }, width: WIDTH, height: HEIGHT } as unknown as Sketch;
    const g = createGraphics(WIDTH, HEIGHT);
    return record(() => scene.drawHud(g, sketch));
}

const calls = (log: ReturnType<typeof record>, name: string): unknown[][] =>
    log.filter(([n]) => n === name).map(([, ...args]) => args);

function heroScene(): Scene {
    const scene = createScene();
    scene.actor("hero", { x: 10, y: 20, shape: { type: "circle", radius: 4 } });
    return scene;
}

describe("billboards", () => {
    it("draws at the screen position of the target, with the offset in pixels (Y down)", () => {
        const scene = heroScene();
        const hero = scene.find("hero");
        const seen: number[] = [];

        if (!hero) {
            throw new Error("no hero");
        }

        scene.billboard(hero, {
            offset: { x: 3, y: -28 },
            draw: (g: Graphics): void => {
                seen.push(g.stackDepth);
            },
        });
        const log = draw(scene, [camera({ zoom: 2 })]);
        // the world point (10, 20) is at (120, 10) on a 200 x 100 screen at zoom 2, Y up
        expect(calls(log, "translate")).toEqual([
            [120, 10],
            [3, -28],
        ]);
        expect(calls(log, "scale")).toEqual([]);
        expect(calls(log, "rotate")).toEqual([]);
        expect(seen).toHaveLength(1);
    });

    it("hangs from an anchor of the target and follows it", () => {
        const scene = heroScene();
        const hero = scene.actor("knight", { x: 0, y: 0 });
        scene.billboard(hero, { anchor: { x: 0, y: 10 }, draw: () => undefined });
        hero.x = 4;
        scene.world.step(1 / 60);
        scene.world.step(1 / 60);
        const log = draw(scene, [camera()]);
        expect(calls(log, "translate")[0]).toEqual([104, 40]);
    });

    it("scales with the zoom only when asked, offset included", () => {
        const scene = heroScene();
        const hero = scene.find("hero");

        if (!hero) {
            throw new Error("no hero");
        }

        scene.billboard(hero, { ignoreZoom: false, offset: { x: 0, y: -5 }, draw: () => undefined });
        const log = draw(scene, [camera({ zoom: 3 })]);
        expect(calls(log, "scale")).toEqual([[3, 3]]);
        const order = log.map(([n]) => n).filter(n => n === "scale" || n === "translate");
        expect(order).toEqual(["translate", "scale", "translate"]);
    });

    it("turns with the camera and the target only when asked", () => {
        const scene = heroScene();
        const hero = scene.find("hero");

        if (!hero) {
            throw new Error("no hero");
        }

        hero.rotation = 0.5;
        scene.billboard(hero, { ignoreRotation: false, draw: () => undefined });
        const upright = scene.billboard(hero, { draw: () => undefined });
        const log = draw(scene, [camera({ rotation: 0.2 })]);
        // a world angle appears mirrored on the Y-down screen, plus the camera's turn
        expect(calls(log, "rotate")).toHaveLength(1);
        expect(calls(log, "rotate")[0]?.[0]).toBeCloseTo(0.2 - 0.5);
        expect(upright.alive).toBe(true);
    });

    it("skips what is out of the view, hidden, or on a hidden target", () => {
        const scene = heroScene();
        const hero = scene.find("hero");

        if (!hero) {
            throw new Error("no hero");
        }

        let drawn = 0;
        const board = scene.billboard(hero, {
            reach: 20,
            draw: () => {
                drawn++;
            },
        });
        draw(scene, [camera()]);
        expect(drawn).toBe(1);
        draw(scene, [camera({ x: 500 })]);
        expect(drawn).toBe(1);
        board.get(Billboard).visible = 0;
        draw(scene, [camera()]);
        expect(drawn).toBe(1);
        board.get(Billboard).visible = 1;
        hero.visible = false;
        draw(scene, [camera()]);
        expect(drawn).toBe(1);
        hero.visible = true;
        draw(scene, [camera()]);
        expect(drawn).toBe(2);
    });

    it("orders by layer, and draws once per camera, clipped to its viewport", () => {
        const scene = heroScene();
        const hero = scene.find("hero");

        if (!hero) {
            throw new Error("no hero");
        }

        const order: string[] = [];
        scene.billboard(hero, { layer: 2, draw: () => order.push("top") });
        scene.billboard(hero, { layer: -1, draw: () => order.push("back") });
        scene.billboard(hero, { draw: () => order.push("middle") });
        const left = camera({ viewport: { x: 0, y: 0, width: 0.5, height: 1 } });
        const right = camera({ viewport: { x: 0.5, y: 0, width: 0.5, height: 1 } });
        const log = draw(scene, [left, right]);
        expect(order).toEqual(["back", "middle", "top", "back", "middle", "top"]);
        expect(calls(log, "rect")).toEqual([
            [0, 0, 100, 100],
            [100, 0, 100, 100],
        ]);
        expect(calls(log, "clip")).toHaveLength(2);
    });

    it("does not leak its state when a billboard throws", () => {
        const scene = heroScene();
        const hero = scene.find("hero");

        if (!hero) {
            throw new Error("no hero");
        }

        const g = createGraphics(WIDTH, HEIGHT);
        const sketch = { cameras: [camera()], ticker: { alpha: 1 }, width: WIDTH, height: HEIGHT } as unknown as Sketch;
        scene.billboard(hero, {
            draw: (inner: Graphics): void => {
                inner.push();
                throw new Error("boom");
            },
        });
        const before = g.stackDepth;
        expect(() => scene.drawHud(g, sketch)).toThrow("boom");
        expect(g.stackDepth).toBe(before);
    });

    it("is destroyed with its target and with the scene", () => {
        const scene = heroScene();
        const hero = scene.find("hero");
        const plain = scene.world.spawn({ x: 0, y: 0 });

        if (!hero) {
            throw new Error("no hero");
        }

        const tag = scene.billboard(hero, { draw: () => undefined });
        const other = scene.billboard(plain, { draw: () => undefined });
        hero.destroy();
        expect(tag.alive).toBe(false);
        expect(other.alive).toBe(true);
        scene.dispose();
        expect(other.alive).toBe(false);
    });

    it("costs nothing in a scene that has none", () => {
        const scene = heroScene();
        expect(draw(scene, [camera()])).toHaveLength(0);
    });
});
