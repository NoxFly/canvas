/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Balls bouncing on the borders of the screen.
import { Color, clamp, createSketch, random, TAU, Vec2 } from "@noxfly/canvas";

const balls = [];

createSketch({
    background: "#111",

    setup(s) {
        for (let i = 0; i < 60; i++) {
            const x = random(-s.width / 2, s.width / 2);
            const y = random(-s.height / 2, s.height / 2);

            balls.push({
                pos: new Vec2(x, y),
                vel: Vec2.fromAngle(random(TAU), random(60, 220)), // px per second
                r: random(4, 14),
                color: Color.hsl(random(180, 220), 0.8, random(0.5, 0.75)),
            });
        }
    },

    update(dt, s) {
        const halfW = s.width / 2;
        const halfH = s.height / 2;

        for (const b of balls) {
            b.pos.add(b.vel.x * dt, b.vel.y * dt);

            // bounce: flip the velocity component and put the ball back inside
            if (Math.abs(b.pos.x) + b.r > halfW) {
                b.vel.x *= -1;
                b.pos.x = clamp(b.pos.x, -halfW + b.r, halfW - b.r);
            }

            if (Math.abs(b.pos.y) + b.r > halfH) {
                b.vel.y *= -1;
                b.pos.y = clamp(b.pos.y, -halfH + b.r, halfH - b.r);
            }
        }
    },

    draw(g) {
        g.noStroke();

        for (const b of balls) {
            g.fill(b.color).circle(b.pos.x, b.pos.y, b.r);
        }
    },
});
