/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Camera } from "../../src/index";
import {
    ActorHelper,
    AxesHelper,
    ColliderHelper,
    createScene,
    GridHelper,
    Helper,
    type Scene,
} from "../../src/scene/index";
import { createGraphics, fakeCtx, record } from "../helpers/env";

function camera(zoom: number): Camera {
    const view = new Camera({ zoom });
    view.setScreen(200, 100);
    return view;
}

function draw(scene: Scene, view: Camera): ReturnType<typeof record> {
    (fakeCtx as Record<string, unknown>).globalAlpha = 1;
    return record(() => scene.helpers.draw(createGraphics(), view, scene));
}

const widths = (log: ReturnType<typeof record>): number[] =>
    log.filter(([n]) => n === "lineWidth=").map(([, w]) => w as number);

/** What was drawn: the strokes, the arcs, the rectangles, without the writes of the state. */
const drawn = (log: ReturnType<typeof record>): string[] =>
    log.map(([n]) => n).filter(n => ["lineTo", "arc", "rect", "stroke", "fill"].includes(n));

describe("helpers", () => {
    it("adds, hides and removes helpers, and drops them with the scene", () => {
        const scene = createScene();
        const grid = scene.helpers.add(new GridHelper());
        expect(scene.helpers.add(grid)).toBe(grid);
        expect(scene.helpers.list).toEqual([grid]);
        expect(drawn(draw(scene, camera(1))).length).toBeGreaterThan(0);
        grid.visible = false;
        expect(drawn(draw(scene, camera(1)))).toHaveLength(0);
        grid.visible = true;
        scene.helpers.remove(grid);
        expect(drawn(draw(scene, camera(1)))).toHaveLength(0);
        scene.helpers.add(new AxesHelper());
        scene.dispose();
        expect(scene.helpers.list).toHaveLength(0);
    });

    it("keeps its lines as thick on the screen at any zoom", () => {
        const scene = createScene();
        scene.helpers.add(new GridHelper());
        scene.helpers.add(new AxesHelper());
        const at1 = widths(draw(scene, camera(1)));
        const at4 = widths(draw(scene, camera(4)));
        expect(at1.length).toBeGreaterThan(0);
        expect(at1).toContain(2);
        expect(at4).toContain(0.5);
        expect(at4).toContain(0.25);
        expect(at4).not.toContain(2);
    });

    it("spaces the grid lines wider while they would be too close", () => {
        const scene = createScene();
        const grid = scene.helpers.add(new GridHelper({ step: 4, axes: false, major: 0 }));
        // step 4 over 800 × 400 units would be 300 lines: the step doubles until the lines are 8 pixels apart
        const lines = draw(scene, camera(0.25)).filter(([n]) => n === "lineTo").length;
        expect(lines).toBeGreaterThan(0);
        expect(lines).toBeLessThan(80);
        expect(grid.step).toBe(4);
    });

    it("draws the colliders of the world: boxes and circles", () => {
        const scene = createScene({ gravity: { x: 0, y: 0 } });
        scene.world.spawn({ x: 10, y: 5, body: "static", collider: { type: "box", width: 20, height: 10 } });
        scene.world.spawn({ body: "dynamic", collider: { type: "circle", radius: 6 } });
        scene.world.spawn({ x: 30, body: "dynamic", collider: { type: "circle", radius: 6, sensor: true } });
        scene.helpers.add(new ColliderHelper());
        const names = draw(scene, camera(1)).map(([n]) => n);
        expect(names).toContain("rect");
        expect(names.filter(n => n === "arc")).toHaveLength(2);
    });

    it("shows what an actor is made of", () => {
        const scene = createScene();
        const hero = scene.actor("hero", {
            parts: {
                body: { shape: { type: "rect", width: 10, height: 20 } },
                arm: { x: 6, pivot: { x: 0, y: 4 }, shape: { type: "rect", width: 4, height: 10 } },
            },
        });
        const helper = scene.helpers.add(new ActorHelper(hero));
        const all = draw(scene, camera(1)).map(([n]) => n);
        expect(all).toContain("rect");
        expect(all).toContain("arc");
        helper.bounds = false;
        helper.pivots = false;
        helper.hierarchy = false;
        helper.axes = false;
        expect(drawn(draw(scene, camera(1)))).toHaveLength(0);
        hero.destroy();
        helper.axes = true;
        expect(drawn(draw(scene, camera(1)))).toHaveLength(0);
    });

    it("can be extended by a helper of our own", () => {
        const scene = createScene();
        let seen: Camera | null = null;

        class Mark extends Helper {
            public draw(g: ReturnType<typeof createGraphics>, view: Camera): void {
                seen = view;
                g.circle(0, 0, 1);
            }
        }

        scene.helpers.add(new Mark());
        const view = camera(2);
        draw(scene, view);
        expect(seen).toBe(view);
    });
});
