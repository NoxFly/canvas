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
import { createWorld, type Entity } from "@noxfly/canvas/world";
import { test } from "vitest";
import { measure } from "./measure";

const DT = 1 / 60;
const COLUMNS = 100;
const ROWS = 100;
const SPACING = 16;
const BALLS = 500;

/**
 * 10 000 static pegs (circles and turned boxes) and 500 balls raining through them, put back on top once below: the
 * broadphase of a few moving bodies in a large static level (`sleep: false`, the balls stay awake).
 */
test("static-field", async ({ bench }) => {
    const world = createWorld({ capacity: 16384 });
    const random = new Random(5);
    createPhysics(world, { gravity: { x: 0, y: -980 }, sleep: false });
    const left = (-COLUMNS * SPACING) / 2;
    const bottom = (-ROWS * SPACING) / 2;

    for (let row = 0; row < ROWS; row++) {
        for (let column = 0; column < COLUMNS; column++) {
            const shift = row % 2 === 0 ? 0 : SPACING / 2;
            const x = left + column * SPACING + shift;
            const y = bottom + row * SPACING;

            if ((row + column) % 3 === 0) {
                const rotation = random.float(0, Math.PI);
                world.spawn({ x, y, rotation, shape: { type: "rect", width: 5, height: 3 }, body: "static" });
            } else {
                world.spawn({ x, y, shape: { type: "circle", radius: 2 }, body: "static" });
            }
        }
    }

    const balls: Entity[] = [];
    const top = -bottom;

    for (let i = 0; i < BALLS; i++) {
        const x = random.float(left, -left);
        const y = random.float(bottom, top);
        balls.push(world.spawn({ x, y, shape: { type: "circle", radius: 3 }, body: { restitution: 0.3 } }));
    }

    // a ball that fell out of the field starts again from the top
    world.addSystem(() => {
        for (const ball of balls) {
            if (ball.y < bottom - 40) {
                ball.teleport(random.float(left, -left), top + 20);
                ball.vx = 0;
                ball.vy = 0;
            }
        }
    });

    for (let i = 0; i < 120; i++) {
        world.step(DT);
    }

    await measure(bench, "static-field", () => {
        world.step(DT);
    });
});
