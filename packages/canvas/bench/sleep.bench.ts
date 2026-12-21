/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { createPhysics, type Physics } from "@noxfly/canvas/physics";
import { createWorld, type World } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;
/** Most steps given to the scenes to fall asleep (an engine without sleep never does). */
const MOST = 1200;

/** Steps `world` until its `count` bodies sleep, or `MOST` steps. */
function settle(world: World, physics: Physics, count: number): void {
    for (let i = 0; i < MOST && physics.stats.sleeping < count; i++) {
        world.step(DT);
    }
}

/**
 * The scenes of `balls` and `stack` once at rest, asleep: 2 000 balls in a box, 10 piles of 20 boxes. What sleeping
 * bodies still cost: their records for the awake ones to meet, their pairs kept, their islands.
 */
test("sleep", async ({ bench }) => {
    const balls = createWorld({ capacity: 4096 });
    const random = new Random(7);
    const bounds = { x: -400, y: -300, width: 800, height: 600 };
    const ballPhysics = createPhysics(balls, { gravity: { x: 0, y: -980 }, bounds });

    for (let i = 0; i < 2000; i++) {
        const x = random.float(-390, 390);
        const y = random.float(-290, 290);
        const radius = random.float(3, 6);
        balls.spawn({ x, y, shape: { type: "circle", radius }, body: { restitution: 0.2 } });
    }

    const stack = createWorld();
    const stackPhysics = createPhysics(stack, { gravity: { x: 0, y: -980 } });
    stack.spawn({ y: -10, shape: { type: "rect", width: 2000, height: 20 }, body: "static" });

    for (let pile = 0; pile < 10; pile++) {
        for (let level = 0; level < 20; level++) {
            const x = -450 + pile * 100;
            const y = 10 + level * 20;
            stack.spawn({ x, y, shape: { type: "rect", width: 20, height: 20 }, body: "dynamic" });
        }
    }

    settle(balls, ballPhysics, 2000);
    settle(stack, stackPhysics, 200);

    await measure(bench, "sleep", () => {
        balls.step(DT);
        stack.step(DT);
    });
});
