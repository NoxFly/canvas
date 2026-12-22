/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/** A world without bodies must not pay for the physics: 10 000 moving entities, one step. */
test("world-flat", async ({ bench }) => {
    const world = createWorld({ capacity: 16384 });

    for (let i = 0; i < 10_000; i++) {
        const e = world.create(Transform, Velocity);
        world.set(e, Velocity, { x: (i % 7) - 3, y: (i % 5) - 2 });
    }

    await measure(bench, "world-flat", () => {
        world.step(DT);
    });
});
