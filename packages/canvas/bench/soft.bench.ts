/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { createChain, createCloth, createPhysics, createRope } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/**
 * 10 cloths of 20 × 20 points draped over a static box each, 40 ropes of 20 points carrying a ball, and 10 chains of
 * 15 links: 4 800 points, all awake, against the bodies around them.
 */
test("soft", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });
    createPhysics(world, { gravity: { x: 0, y: -980 }, sleep: false });

    for (let i = 0; i < 10; i++) {
        const x = -1000 + i * 220;
        world.spawn({ x, y: 0, shape: { type: "rect", width: 100, height: 40 }, body: "static" });
        createCloth(world, { x, y: 120, columns: 20, rows: 20, spacing: 8, pin: "none" });
    }

    for (let i = 0; i < 40; i++) {
        const x = -1000 + i * 50;
        const ball = world.spawn({
            x: x + 60,
            y: -300,
            shape: { type: "circle", radius: 8 },
            body: "dynamic",
        });
        createRope(world, { from: { x, y: -200 }, to: ball, segments: 19, length: 140 });
    }

    for (let i = 0; i < 10; i++) {
        const x = -1000 + i * 200;
        createChain(world, { from: { x, y: -500 }, to: { x: x + 150, y: -500 }, links: 15, length: 200 });
    }

    for (let i = 0; i < 30; i++) {
        world.step(DT);
    }

    await measure(bench, "soft", () => {
        world.step(DT);
    });
});
