/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A double pendulum: two masses on rigid rods, integrated from the equations of motion
// (Lagrangian mechanics) with small fixed sub-steps. Chaotic: a tiny change in the start
// gives a completely different path. Two pendulums start 0.001 rad apart. Click to restart.
import { Color, createSketch, random } from "@noxfly/canvas";

const L1 = 150;
const L2 = 150;
const M1 = 10;
const M2 = 10;
const G = 9.81 * 100; // px per second²
const SUBSTEP = 1 / 600; // seconds
const TRAIL = 600;
const PIVOT_Y = 100; // the pivot, above the center

let pendulums = [];

function create(a1, a2, color) {
    return { a1, a2, w1: 0, w2: 0, trail: [], color };
}

function restart() {
    const a1 = random(Math.PI * 0.5, Math.PI * 0.9);
    const a2 = random(Math.PI * 0.5, Math.PI);
    const blue = create(a1, a2, Color.hex("#4fc3f7"));
    const orange = create(a1 + 0.001, a2, Color.hex("#ffb74d"));
    pendulums = [blue, orange];
}

// angular accelerations, angles from the downward vertical
function accelerate(p) {
    const { a1, a2, w1, w2 } = p;
    const { sin, cos } = Math;
    const d = a1 - a2;
    const den = 2 * M1 + M2 - M2 * cos(2 * d);

    const alpha1 =
        (-G * (2 * M1 + M2) * sin(a1)
            - M2 * G * sin(a1 - 2 * a2)
            - 2 * sin(d) * M2 * (w2 * w2 * L2 + w1 * w1 * L1 * cos(d)))
        / (L1 * den);
    const alpha2 =
        (2 * sin(d) * (w1 * w1 * L1 * (M1 + M2) + G * (M1 + M2) * cos(a1) + w2 * w2 * L2 * M2 * cos(d))) / (L2 * den);

    return [alpha1, alpha2];
}

// both masses, relative to the pivot (Y up: hanging down is -y)
function tip(p) {
    const x1 = L1 * Math.sin(p.a1);
    const y1 = -L1 * Math.cos(p.a1);
    const x2 = x1 + L2 * Math.sin(p.a2);
    const y2 = y1 - L2 * Math.cos(p.a2);
    return [x1, y1, x2, y2];
}

createSketch({
    background: "#0d0d0d",

    setup(s) {
        restart();
        s.input.on("click", restart);
    },

    update(dt) {
        const steps = Math.round(dt / SUBSTEP);

        for (const p of pendulums) {
            // semi-implicit Euler: velocity first, then position
            for (let i = 0; i < steps; i++) {
                const [alpha1, alpha2] = accelerate(p);
                p.w1 += alpha1 * SUBSTEP;
                p.w2 += alpha2 * SUBSTEP;
                p.a1 += p.w1 * SUBSTEP;
                p.a2 += p.w2 * SUBSTEP;
            }

            const [, , x2, y2] = tip(p);
            p.trail.push(x2, y2 + PIVOT_Y);

            if (p.trail.length > TRAIL * 2) {
                p.trail.splice(0, 2);
            }
        }
    },

    draw(g) {
        for (const p of pendulums) {
            g.noFill().strokeWeight(1).stroke(p.color.withAlpha(0.5));

            if (p.trail.length >= 4) {
                g.polyline(p.trail);
            }

            const [x1, y1, x2, y2] = tip(p);

            g.push().translate(0, PIVOT_Y);
            g.stroke("#aaa").strokeWeight(2).line(0, 0, x1, y1).line(x1, y1, x2, y2);
            g.noStroke().fill("#eee").circle(0, 0, 4);
            g.fill(p.color).circle(x1, y1, 9).circle(x2, y2, 9);
            g.pop();
        }
    },

    drawHud(g, s) {
        g.noStroke().fill("#888").textSize(14).textFont("monospace").textAlign("center", "alphabetic");
        g.text("two pendulums, 0.001 rad apart · click to restart", s.width / 2, s.height - 24);
    },
});
