/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld, type Entity, type World } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/** A chain of `links` boxes on revolute joints, hung from the world at (x, y), held out to the right: it swings. */
function chain(world: World, x: number, y: number, links: number): void {
    let previous: Entity | null = null;

    for (let i = 0; i < links; i++) {
        const link = world.spawn({
            x: x + 5 + i * 10,
            y,
            shape: { type: "rect", width: 10, height: 3 },
            body: "dynamic",
        });
        world.spawn({ joint: { type: "revolute", a: previous, b: link, anchor: { x: x + i * 10, y } } });
        previous = link;
    }
}

/** A bridge of `planks` on revolute joints between two banks, from x, with a crate on every other plank. */
function bridge(world: World, x: number, y: number, planks: number): void {
    let previous: Entity | null = null;

    for (let i = 0; i < planks; i++) {
        const plank = world.spawn({
            x: x + 10 + i * 20,
            y,
            shape: { type: "rect", width: 19, height: 4 },
            body: "dynamic",
        });
        world.spawn({ joint: { type: "revolute", a: previous, b: plank, anchor: { x: x + i * 20, y } } });
        previous = plank;

        if (i % 2 === 0) {
            world.spawn({
                x: x + 10 + i * 20,
                y: y + 12,
                shape: { type: "rect", width: 12, height: 12 },
                body: "dynamic",
            });
        }
    }

    world.spawn({ joint: { type: "revolute", b: previous as Entity, anchor: { x: x + planks * 20, y } } });
}

/**
 * 20 chains of 25 links that swing, 10 bridges of 20 planks carrying crates, and 200 springs (distance joints) that
 * bounce: 910 joints, awake (no sleep), in the soft step with the contacts.
 */
test("joints", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });
    createPhysics(world, { gravity: { x: 0, y: -980 }, sleep: false });

    for (let i = 0; i < 20; i++) {
        chain(world, -1000 + i * 100, 400, 25);
    }

    for (let i = 0; i < 10; i++) {
        bridge(world, -1000 + i * 420, 0, 20);
    }

    for (let i = 0; i < 200; i++) {
        const x = -1000 + i * 10;
        const weight = world.spawn({ x, y: -150, shape: { type: "circle", radius: 4 }, body: "dynamic" });
        const spring = { hertz: 2, damping: 0.1 };
        world.spawn({ joint: { type: "distance", b: weight, anchorA: { x, y: -100 }, length: 40, spring } });
    }

    for (let i = 0; i < 30; i++) {
        world.step(DT);
    }

    await measure(bench, "joints", () => {
        world.step(DT);
    });
});
