/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A particle fountain: one emitter of @noxfly/canvas/particles, described as data. Each particle gets a speed in a
// cone, gravity pulls it down, and its color fades from yellow to red over its life. The emitter follows the
// pointer while the mouse button is held: the particles born during a step are spread along its way. F3: stats.
import { createSketch, debugPlugin } from "@noxfly/canvas";
import { createParticles } from "@noxfly/canvas/particles";

const particles = createParticles();

const fountain = particles.add({
    max: 2000,
    rate: 400,
    life: [1.8, 2.2],
    speed: [250, 450],
    spread: 0.5,
    gravity: { x: 0, y: -500 },
    size: [4, 8],
    color: {
        keys: [
            [0, "#fff176"],
            [0.6, "#ff7043"],
            [1, "#e5393500"],
        ],
    },
    blend: "add",
});

let held = false;

createSketch({
    background: "#0b0b0b",
    plugins: [particles, debugPlugin({ visible: false })],

    update(_dt, s) {
        const { pointer } = s.input;
        const source = pointer.down ? pointer.world : { x: 0, y: -s.height / 2 + 20 };

        if (pointer.down === held) {
            fountain.moveTo(source.x, source.y);
        } else {
            // pressed or released: a jump, not a sweep
            fountain.x = source.x;
            fountain.y = source.y;
            held = pointer.down;
        }
    },

    drawHud(g) {
        g.fill("#888").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${fountain.count} particles · hold the mouse button to emit`, 16, 16);
    },
});
