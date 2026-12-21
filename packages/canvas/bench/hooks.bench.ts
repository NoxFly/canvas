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
import { ContactHooks, type ContactModifier, createWorld } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;

/**
 * 2 000 balls in a box crossed by 200 one-way platforms, half of the balls flagged for `preSolve`: the one-way
 * decision of each pair and a call of the game per flagged contact.
 */
test("hooks", async ({ bench }) => {
    const world = createWorld({ capacity: 4096 });
    const random = new Random(7);
    const physics = createPhysics(world, {
        gravity: { x: 0, y: -980 },
        bounds: { x: -400, y: -300, width: 800, height: 600 },
        sleep: false,
    });
    let calls = 0;

    physics.hooks.preSolve = (contact: ContactModifier): void => {
        calls++;
        contact.friction *= 0.5;
    };

    for (let i = 0; i < 200; i++) {
        const x = -360 + (i % 10) * 80;
        const y = -260 + Math.floor(i / 10) * 27;
        const shape = { type: "rect" as const, width: 50, height: 4 };
        world.spawn({ x, y, shape, body: "static", collider: { oneWay: true } });
    }

    for (let i = 0; i < 2000; i++) {
        const x = random.float(-390, 390);
        const y = random.float(-290, 290);
        const radius = random.float(3, 6);
        const hooks = i % 2 === 0 ? ContactHooks.Modify : 0;
        world.spawn({ x, y, shape: { type: "circle", radius }, body: { restitution: 0.2 }, collider: { hooks } });
    }

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "hooks", () => {
        world.step(DT);
    });

    if (calls === 0) {
        throw new Error("hooks bench: preSolve was never called");
    }
});
