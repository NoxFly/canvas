/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A particle fountain: each particle has a velocity, gravity pulls it down,
// and it fades from yellow to red as it ages. Hold the mouse button to emit from the pointer. F3: stats.
import { Color, createSketch, debugPlugin, easeInQuad, random, randomGaussian, Vec2 } from "@noxfly/canvas";

const GRAVITY = 500; // px per second²
const RATE = 400; // particles per second
const LIFE = 2.2; // seconds

const young = Color.hex("#fff176");
const old = Color.hex("#e53935").withAlpha(0);
const particles = [];
let toEmit = 0;

function emit(x, y) {
    const upwards = Math.PI / 2 + randomGaussian(0, 0.25);

    particles.push({
        pos: new Vec2(x, y),
        vel: Vec2.fromAngle(upwards, random(250, 450)),
        age: 0,
        size: random(2, 4),
        color: new Color(),
    });
}

createSketch({
    background: "#0b0b0b",
    plugins: [debugPlugin({ visible: false })],

    update(dt, s) {
        const { pointer } = s.input;
        const source = pointer.down ? pointer.world : { x: 0, y: -s.height / 2 + 20 };

        toEmit += RATE * dt;

        for (; toEmit >= 1; toEmit--) {
            emit(source.x, source.y);
        }

        for (const p of particles) {
            p.age += dt;
            p.vel.y -= GRAVITY * dt;
            p.pos.add(p.vel.x * dt, p.vel.y * dt);
            const ageRatio = Math.min(p.age / LIFE, 1);
            p.color.copy(young).lerp(old, easeInQuad(ageRatio));
        }

        // remove the dead ones, in place
        let alive = 0;

        for (const p of particles) {
            if (p.age < LIFE) {
                particles[alive++] = p;
            }
        }

        particles.length = alive;
    },

    draw(g) {
        g.noStroke().blendMode("lighter");

        for (const p of particles) {
            g.fill(p.color).circle(p.pos.x, p.pos.y, p.size);
        }
    },

    drawHud(g) {
        g.fill("#888").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${particles.length} particles · hold the mouse button to emit`, 16, 16);
    },
});
