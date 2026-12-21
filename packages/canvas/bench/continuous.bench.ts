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

/**
 * The worst case of the continuous collision detection: 500 small balls and 100 thin sticks that spin, all fast
 * (1500 to 4000 units/s, no gravity), bouncing in a box of thin walls crossed by thin bars, kicked again every second:
 * every body is swept at every step, dozens moved back.
 */
test("continuous", async ({ bench }) => {
    const world = createWorld({ capacity: 2048 });
    const random = new Random(11);
    createPhysics(world, { gravity: { x: 0, y: 0 }, sleep: false });

    const wall = (x: number, y: number, width: number, height: number): void => {
        world.spawn({ x, y, collider: { type: "box", width, height }, body: "static" });
    };

    wall(0, -300, 800, 4);
    wall(0, 300, 800, 4);
    wall(-400, 0, 4, 600);
    wall(400, 0, 4, 600);

    for (let i = -2; i <= 2; i++) {
        wall(i * 144, 0, 4, 300);
    }

    const bodies: Entity[] = [];

    // on a grid, apart: 30 by 20, a stick every 6
    for (let i = 0; i < 600; i++) {
        const x = -360 + (i % 30) * 24 + 12;
        const y = -260 + Math.floor(i / 30) * 26;
        const body = { restitution: 0.9, friction: 0 };
        const collider =
            i % 6 === 0
                ? { type: "box" as const, width: 20, height: 2 }
                : { type: "circle" as const, radius: random.float(2, 4) };
        bodies.push(world.spawn({ x, y, body, collider }));
    }

    const kick = (): void => {
        for (let i = 0; i < bodies.length; i++) {
            const e = bodies[i] as Entity;
            const angle = random.float(0, Math.PI * 2);
            const speed = random.float(1500, 4000);
            e.vx = Math.cos(angle) * speed;
            e.vy = Math.sin(angle) * speed;
            e.angularVelocity = i % 6 === 0 ? random.float(-40, 40) : 0;
        }
    };

    kick();
    let steps = 0;

    await measure(bench, "continuous", () => {
        world.step(DT);
        steps++;

        if (steps % 60 === 0) {
            kick();
        }
    });
});
