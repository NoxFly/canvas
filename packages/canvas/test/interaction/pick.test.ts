/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { describe, expect, it } from "vitest";
import { Interactive, interaction, pick, pickAll } from "../../src/interaction/index";
import { createScene } from "../../src/scene/index";
import { createWorld } from "../../src/world/index";

const square = { type: "rect", width: 20, height: 20 } as const;

describe("pick", () => {
    it("tests circles, rectangles and polygons where they stand", () => {
        const world = createWorld();
        const ball = world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 10 } });
        const box = world.spawn({ x: 50, y: 0, shape: { type: "rect", width: 20, height: 10 } });
        const triangle = world.spawn({
            x: 100,
            y: 0,
            shape: {
                type: "polygon",
                points: [
                    { x: -10, y: -10 },
                    { x: 10, y: -10 },
                    { x: 0, y: 10 },
                ],
            },
        });
        expect(pick(world, 6, 6)).toBe(ball);
        expect(pick(world, 8, 8)).toBeNull();
        expect(pick(world, 59, 4)).toBe(box);
        expect(pick(world, 59, 6)).toBeNull();
        expect(pick(world, 100, 5)).toBe(triangle);
        expect(pick(world, 108, 5)).toBeNull();
    });

    it("follows the rotation, the scale and the pivot", () => {
        const world = createWorld();
        const bar = world.spawn({ x: 0, y: 0, rotation: Math.PI / 2, shape: { type: "rect", width: 40, height: 4 } });
        const big = world.spawn({ x: 100, y: 0, scale: 3, shape: { type: "circle", radius: 5 } });
        // a turned bar is tall, not wide
        expect(pick(world, 0, 15)).toBe(bar);
        expect(pick(world, 15, 0)).toBeNull();
        expect(pick(world, 112, 0)).toBe(big);
        expect(pick(world, 117, 0)).toBeNull();
        expect(pick(world, 100, 0, { interactive: true })).toBeNull();
    });

    it("orders by layer, as drawn, and returns everything under a point topmost first", () => {
        const world = createWorld();
        const back = world.spawn({ shape: square, layer: -1 });
        const front = world.spawn({ shape: square, layer: 2 });
        const middle = world.spawn({ shape: square });
        expect(pick(world, 0, 0)).toBe(front);
        expect(pickAll(world, 0, 0)).toEqual([front, middle, back]);
        front.visible = false;
        expect(pick(world, 0, 0)).toBe(middle);
        middle.destroy();
        expect(pickAll(world, 0, 0)).toEqual([back]);
    });

    it("picks the part of an actor before the actor, and the actor layer before the layer of the parts", () => {
        const scene = createScene();
        const circle = { type: "circle", radius: 8 } as const;
        const hero = scene.actor("hero", {
            x: 0,
            y: 0,
            parts: { body: { shape: square }, head: { shape: circle, y: 0, layer: 1 } },
        });
        const other = scene.actor("other", { x: 0, y: 0, layer: 5, shape: square });
        expect(pick(scene.world, 0, 0)).toBe(other);
        other.destroy();
        expect(pick(scene.world, 0, 0)).toBe(hero.part("head"));
        expect(pick(scene.world, 9, 0)).toBe(hero.part("body"));
        expect(pick(scene.world, 0, 12)).toBeNull();
    });

    it("tests in the space of a part, with its pivot and the turn of its parent", () => {
        const scene = createScene();
        const arm = { type: "rect", width: 4, height: 20 } as const;
        const hero = scene.actor("hero", {
            x: 0,
            y: 0,
            rotation: Math.PI / 2,
            parts: { arm: { shape: arm, x: 0, y: 0, pivot: { x: 0, y: 10 } } },
        });
        // the arm hangs from its pivot (down in its own space) and the actor turned a quarter: it lies along x
        const part = hero.part("arm");
        expect(pick(scene.world, part.x + 8, part.y)).not.toBeNull();
        expect(pick(scene.world, part.x, part.y + 8)).toBeNull();
    });

    it("uses a collider when there is no shape, and the hit area over everything", () => {
        const world = createWorld();
        const wall = world.spawn({ x: 0, y: 0, body: "static", collider: { type: "box", width: 20, height: 10 } });
        expect(pick(world, 9, 4)).toBe(wall);
        expect(pick(world, 9, 6)).toBeNull();
        const marker = world.spawn({ x: 50, y: 0 });
        const ix = interaction(world);
        ix.interactive(marker, { hit: { type: "circle", radius: 6 } });
        expect(pick(world, 54, 0)).toBe(marker);
        expect(pick(world, 58, 0)).toBeNull();
    });

    it("lets the priority win over the layers, and ignores what is not interactive on request", () => {
        const world = createWorld();
        const ix = interaction(world);
        const low = world.spawn({ shape: square, layer: 9 });
        const high = ix.interactive(world.spawn({ shape: square, layer: 0 }), { priority: 3 });
        expect(pick(world, 0, 0)).toBe(high);
        expect(pickAll(world, 0, 0, { interactive: true })).toEqual([high]);
        expect(high.has(Interactive)).toBe(true);
        expect(low.has(Interactive)).toBe(false);
    });
});
