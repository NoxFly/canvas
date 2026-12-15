/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A flow field: 3D Perlin noise gives an angle at every point of the plane, the time being
// the third input that slowly morphs it. Particles follow the angle under them and leave a short trail.
// Click to reseed the noise.
import { Color, createSketch, noiseSeed, perlin, random, randomInt, TAU } from "@noxfly/canvas";

const COUNT = 900;
const TRAIL = 16; // positions kept per particle
const SPEED = 90; // px per second
const SCALE = 0.006; // noise units per px

const particles = [];
let t = 0;

function spawn(p, s) {
    p.x = random(-s.width / 2, s.width / 2);
    p.y = random(-s.height / 2, s.height / 2);
    p.trail.length = 0;
    p.life = random(3, 8);
    return p;
}

createSketch({
    background: "#0c0f14",

    setup(s) {
        for (let i = 0; i < COUNT; i++) {
            const color = Color.hsl(random(160, 230), 0.7, random(0.5, 0.75), 0.6);
            particles.push(spawn({ trail: [], color }, s));
        }

        // another seed: another field
        s.input.on("click", () => noiseSeed(randomInt(1, 99999)));
    },

    update(dt, s) {
        t += dt * 0.05;

        for (const p of particles) {
            const angle = perlin(p.x * SCALE, p.y * SCALE, t) * TAU * 1.5;

            p.x += Math.cos(angle) * SPEED * dt;
            p.y += Math.sin(angle) * SPEED * dt;
            p.life -= dt;

            p.trail.push(p.x, p.y);

            if (p.trail.length > TRAIL * 2) {
                p.trail.splice(0, 2);
            }

            if (p.life <= 0 || Math.abs(p.x) > s.width / 2 || Math.abs(p.y) > s.height / 2) {
                spawn(p, s);
            }
        }
    },

    draw(g) {
        g.noFill().strokeWeight(1.5).lineCap("round");

        for (const p of particles) {
            if (p.trail.length < 4) {
                continue;
            }

            g.stroke(p.color).polyline(p.trail);
        }
    },
});
