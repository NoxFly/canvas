/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/** 10 piles of 20 boxes on a floor: the solver on a stiff load (awake: `sleep.bench.ts` measures them asleep). */
test("stack", async ({ bench }) => {
    const world = createWorld();
    createPhysics(world, { gravity: { x: 0, y: -980 }, sleep: false });
    world.spawn({ y: -10, shape: { type: "rect", width: 2000, height: 20 }, body: "static" });

    for (let pile = 0; pile < 10; pile++) {
        for (let level = 0; level < 20; level++) {
            const x = -450 + pile * 100;
            const y = 10 + level * 20;
            world.spawn({ x, y, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        }
    }

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "stack", () => {
        world.step(DT);
    });
});
