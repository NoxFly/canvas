/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Particles: an emitter is a description made of data (how many, how often, how long, how fast, size and color
// over the life). createParticles() is the plugin that moves the emitters at each step and draws them in one go.
// Three emitters, each labelled by what sets it apart.
import { createSketch } from "@noxfly/canvas";
import { createParticles } from "@noxfly/canvas/particles";

const particles = createParticles();

// a steady stream: 120 particles per second, pulled down by gravity
particles.add(
    {
        max: 400,
        rate: 120,
        life: [1.6, 2],
        speed: [210, 250],
        spread: 0.4,
        gravity: { x: 0, y: -300 },
        size: { from: 7, to: 2 },
        color: ["#d8f6ff", "#4fa8ff", "#2b4cff00"],
    },
    { x: -260, y: -110 },
);

// nothing on its own (rate: 0): burst(80) every 2 seconds, in update
const pop = particles.add(
    {
        max: 300,
        rate: 0,
        life: [0.7, 1.3],
        speed: [40, 170],
        spread: Math.PI * 2,
        drag: 2,
        size: { from: 8, to: 0 },
        color: ["#ffffff", "#ff9ad5", "#9b5cff"],
    },
    { x: 0, y: 10 },
);

// additive blending and a gradient over the life: soft particles that add up into a flame
particles.add(
    {
        max: 500,
        rate: 110,
        life: [0.6, 1],
        speed: [60, 110],
        spread: 0.5,
        zone: { type: "line", length: 40 },
        size: { from: 40, to: 6, easing: "inQuad" },
        softness: 1,
        color: ["#ffd88a", "#ff8a2a", "#c8381a", "#40080000"],
        alpha: 0.22,
        blend: "add",
        forces: [{ type: "turbulence", strength: 160, scale: 50, speed: 2 }],
    },
    { x: 260, y: -90 },
);

const labels = ["rate: 120", "burst(80) every 2 s", 'blend: "add" + gradient'];
let next = 0;

createSketch({
    background: "#10141c",
    plugins: [particles],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 820, s.height / 360, 2);

        if (s.time >= next) {
            pop.burst(80);
            next += 2;
        }
    },

    draw(g) {
        g.textSize(15).textAlign("center", "top").fill("#d6e6f5");

        labels.forEach((label, i) => {
            g.text(label, (i - 1) * 260, 150);
        });
    },
});
