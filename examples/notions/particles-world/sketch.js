/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Particles in a World: particles.attach(entity, config) gives an entity an emitter that follows it and is drawn at
// its layer among the other entities. Two dots turn on an arm. On the left, space: "world": the particles stay where
// they are born, a trail. On the right, space: "local": they move with the dot, a halo.
import { createSketch } from "@noxfly/canvas";
import { createParticles, defineEmitter } from "@noxfly/canvas/particles";
import { createWorld } from "@noxfly/canvas/world";

const world = createWorld();
const particles = createParticles({ world });

defineEmitter("trail", {
    max: 600,
    rate: 120,
    life: [1.2, 1.8],
    speed: [3, 12],
    spread: Math.PI * 2,
    size: { from: 11, to: 0 },
    softness: 0.8,
    color: ["#e6f8ff", "#6fb6ff", "#4a3cff00"],
    alpha: 0.6,
    blend: "add",
    layer: -1,
});

defineEmitter("halo", {
    max: 400,
    rate: 140,
    life: [0.9, 1.3],
    space: "local",
    zone: { type: "circle", radius: 20, edge: true },
    radial: true,
    speed: [12, 26],
    size: { from: 9, to: 0 },
    softness: 0.8,
    color: ["#fff6c2", "#ffb347", "#ff5a1f00"],
    alpha: 0.7,
    blend: "add",
    layer: -1,
});

// an arm that turns (angularVelocity, its circle drawn), and a dot at its end: a child, so it turns with it
function spinner(x, color, emitter) {
    const arm = world.spawn({
        x,
        angularVelocity: 1.5,
        shape: { type: "circle", radius: 95 },
        fill: null,
        stroke: "#2a3442",
    });
    const dot = world.spawn({ parent: arm, x: 95, shape: { type: "circle", radius: 9 }, fill: color });
    particles.attach(dot, emitter);
}

spinner(-210, "#bfe6ff", "trail");
spinner(210, "#ffe3a3", "halo");

createSketch({
    background: "#10141c",
    // the emitters of the World move with its steps and are drawn with its entities: no other plugin
    plugins: [world],

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 760, s.height / 400, 2);
    },

    draw(g) {
        g.textSize(15).textAlign("center", "top").fill("#d6e6f5");
        g.text('space: "world"', -210, 150).text('space: "local"', 210, 150);
    },
});
