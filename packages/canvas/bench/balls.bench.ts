/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { createPhysics } from "@noxfly/canvas/physics";
import { createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/** 2 000 balls fallen in a box: broadphase, resting contacts, warm starting (awake: `sleep.bench.ts` measures them asleep). */
test("balls", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });
    const random = new Random(7);
    const bounds = { x: -400, y: -300, width: 800, height: 600 };
    createPhysics(world, { gravity: { x: 0, y: -980 }, bounds, sleep: false });

    for (let i = 0; i < 2000; i++) {
        const x = random.float(-390, 390);
        const y = random.float(-290, 290);
        const radius = random.float(3, 6);
        world.spawn({ x, y, shape: { type: "circle", radius }, body: { restitution: 0.2 } });
    }

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "balls", () => {
        world.step(DT);
    });
});
