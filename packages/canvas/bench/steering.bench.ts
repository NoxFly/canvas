/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { Crowd, flock, separation, stayWithin, wander } from "@noxfly/canvas/steering";
import { test } from "vitest";
import { measure } from "./measure";

const BOUNDS = { x: -500, y: -500, width: 1000, height: 1000 };

/** `count` agents scattered over 1000 × 1000 (seeded), moving. */
function scatter(count: number, behaviors: () => Parameters<Crowd["add"]>[0]): Crowd {
    const random = new Random(2026);
    const crowd = new Crowd();

    for (let i = 0; i < count; i++) {
        crowd.add({
            x: random.float(-500, 500),
            y: random.float(-500, 500),
            vx: random.float(-60, 60),
            vy: random.float(-60, 60),
            maxSpeed: 80,
            maxForce: 200,
            ...behaviors(),
        });
    }

    return crowd;
}

/** One step of 2 000 agents that keep apart: the reference of the design (< 4 ms). */
test("crowd-2000-separation", async ({ bench }) => {
    const crowd = scatter(2000, () => ({ behaviors: [separation({ radius: 20 }), wander(), stayWithin(BOUNDS)] }));

    await measure(bench, "crowd-2000-separation", () => {
        crowd.update(1 / 60);
    });
});

/** One step of 2 000 boids: separation, alignment and cohesion over one search of the neighbors. */
test("crowd-2000-flock", async ({ bench }) => {
    const crowd = scatter(2000, () => ({ behaviors: [flock({ radius: 40 }), stayWithin(BOUNDS)] }));

    await measure(bench, "crowd-2000-flock", () => {
        crowd.update(1 / 60);
    });
});
