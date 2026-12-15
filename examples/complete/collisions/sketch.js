/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Elastic collisions between 2000 balls under gravity. Testing every pair would take 2 million
// tests a step: a SpatialHash, rebuilt every sub-step, only tests the balls of the nearby cells.
// Each contact pushes the balls apart and exchanges momentum along the normal (circleCircle()).
// Hold the mouse to push the balls away · Space: shake.
import { Color, circleCircle, createSketch, random, SpatialHash, TAU, Vec2 } from "@noxfly/canvas";

const COUNT = 2000;
const MAX_R = 6;
const GRAVITY = 400; // px per second², towards -y (the world Y goes up)
const RESTITUTION = 0.9;
const STEPS = 3; // sub-steps per update: steadier stacks

const balls = [];
const near = [];
let tests = 0;
let ms = 0;

function step(dt, s) {
    const halfW = s.width / 2;
    const halfH = s.height / 2;
    const mouse = s.input.isDown("Mouse0") ? s.input.pointer.world : null;

    for (const b of balls) {
        b.vel.y -= GRAVITY * dt;

        if (mouse) {
            const dx = b.pos.x - mouse.x;
            const dy = b.pos.y - mouse.y;
            const dSq = dx * dx + dy * dy;

            if (dSq < 120 * 120 && dSq > 1) {
                const pushX = (dx / dSq) * 40000 * dt;
                const pushY = (dy / dSq) * 40000 * dt;
                b.vel.add(pushX, pushY);
            }
        }

        b.pos.add(b.vel.x * dt, b.vel.y * dt);

        // walls
        if (b.pos.x < -halfW + b.r) {
            [b.pos.x, b.vel.x] = [-halfW + b.r, Math.abs(b.vel.x) * RESTITUTION];
        }

        if (b.pos.x > halfW - b.r) {
            [b.pos.x, b.vel.x] = [halfW - b.r, -Math.abs(b.vel.x) * RESTITUTION];
        }

        if (b.pos.y < -halfH + b.r) {
            [b.pos.y, b.vel.y] = [-halfH + b.r, Math.abs(b.vel.y) * RESTITUTION];
        }

        if (b.pos.y > halfH - b.r) {
            [b.pos.y, b.vel.y] = [halfH - b.r, -Math.abs(b.vel.y) * RESTITUTION];
        }
    }

    const hash = new SpatialHash(MAX_R * 2);

    for (const b of balls) {
        hash.insert(b.pos.x, b.pos.y, b);
    }

    for (const a of balls) {
        near.length = 0;
        hash.queryRadius(a.pos.x, a.pos.y, a.r + MAX_R, near);

        for (const b of near) {
            if (b === a || b.pos.x < a.pos.x || (b.pos.x === a.pos.x && b.pos.y <= a.pos.y)) {
                continue; // each pair once
            }

            tests++;
            const contact = circleCircle(a.pos, a.r, b.pos, b.r);

            if (!contact) {
                continue;
            }

            const { normal: n, depth } = contact;
            const total = a.mass + b.mass;

            // push apart, the lighter ball moves more
            const aShare = b.mass / total;
            const bShare = a.mass / total;
            a.pos.add(-n.x * depth * aShare, -n.y * depth * aShare);
            b.pos.add(n.x * depth * bShare, n.y * depth * bShare);

            // impulse along the normal, only when they move towards each other
            const closing = (b.vel.x - a.vel.x) * n.x + (b.vel.y - a.vel.y) * n.y;

            if (closing >= 0) {
                continue;
            }

            const j = (-(1 + RESTITUTION) * closing) / (1 / a.mass + 1 / b.mass);
            a.vel.add((-j * n.x) / a.mass, (-j * n.y) / a.mass);
            b.vel.add((j * n.x) / b.mass, (j * n.y) / b.mass);
        }
    }
}

createSketch({
    background: "#0e141b",

    setup(s) {
        for (let i = 0; i < COUNT; i++) {
            const r = random(2.5, MAX_R);
            const x = random(-s.width / 2, s.width / 2);
            const y = random(-s.height / 2, s.height / 2);

            balls.push({
                pos: new Vec2(x, y),
                vel: Vec2.fromAngle(random(TAU), random(0, 100)),
                r,
                mass: r * r,
                color: Color.hsl(random(15, 55), 0.85, random(0.5, 0.7)),
            });
        }
    },

    update(dt, s) {
        // shake: a random kick, upwards
        if (s.input.justPressed("Space")) {
            for (const b of balls) {
                b.vel.add(random(-300, 300), random(200, 600));
            }
        }

        const t0 = performance.now();
        tests = 0;

        for (let i = 0; i < STEPS; i++) {
            step(dt / STEPS, s);
        }

        ms += (performance.now() - t0 - ms) * 0.1;
    },

    draw(g) {
        g.noStroke();

        for (const b of balls) {
            g.fill(b.color).circle(b.pos.x, b.pos.y, b.r);
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#000a").rect(0, 0, s.width, 40);
        g.fill("#ccc").textSize(14).textFont("monospace").textAlign("left", "middle");
        const testsPerStep = Math.floor(tests / STEPS);
        const allPairs = (COUNT * (COUNT - 1)) / 2;
        const status =
            `${COUNT} balls · ${testsPerStep} pair tests per step instead of ${allPairs} · `
            + `${ms.toFixed(1)} ms · hold the mouse · space: shake`;
        g.text(status, 16, 20);
    },
});
