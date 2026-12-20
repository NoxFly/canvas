/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Steering behaviors: an Agent moves by a force its behaviors compute at every step.
// One target follows a Lissajous curve; four agents react to it, one behavior each: seek drives
// at it and overshoots, flee runs away when it comes close, arrive slows down to stop on it,
// wander ignores it and walks at random. Each one also stays within its panel (stayWithin).
// The blue line is the velocity, the red one the steering force, the yellow circle the wander.
import { createSketch } from "@noxfly/canvas";
import { Agent, arrive, drawSteering, flee, seek, stayWithin, wander } from "@noxfly/canvas/steering";

const WIDTH = 300;
const HEIGHT = 210;
const GAP = 40;
const PANEL = { x: -WIDTH / 2, y: -HEIGHT / 2, width: WIDTH, height: HEIGHT };
const target = { x: 0, y: 0 };
// a title, a behavior, the radius it reacts within (drawn around the target)
const CALLS = [
    ["seek(target)", seek(target), 0],
    ["flee(target, { panicDistance: 90 })", flee(target, { panicDistance: 90 }), 90],
    ["arrive(target, { slowRadius: 90 })", arrive(target, { slowRadius: 90 }), 90],
    ["wander()", wander(), -1],
];

const panels = CALLS.map(([title, behavior, ring], i) => ({
    title,
    ring,
    x: ((i % 2) - 0.5) * (WIDTH + GAP),
    y: (0.5 - Math.floor(i / 2)) * (HEIGHT + GAP + 30),
    agent: new Agent({
        x: -60,
        y: -40,
        maxSpeed: 140,
        maxForce: 380,
        radius: 7,
        behaviors: [behavior, stayWithin(PANEL, { margin: 45, weight: 2 })],
    }),
}));

let time = 0;

createSketch({
    background: "#141b24",

    update(dt, s) {
        time += dt;
        target.x = Math.sin(time * 0.7) * WIDTH * 0.36;
        target.y = Math.sin(time * 1.1 + 0.6) * HEIGHT * 0.34;

        for (const panel of panels) {
            panel.agent.update(dt);
        }

        s.camera.zoom = Math.min(s.width / (2 * WIDTH + GAP + 80), s.height / (2 * HEIGHT + GAP + 150), 2.5);
    },

    draw(g) {
        for (const panel of panels) {
            const { agent } = panel;
            g.push().translate(panel.x, panel.y);
            g.noStroke().fill("#1c2633").rect(PANEL.x, PANEL.y, PANEL.width, PANEL.height, 6);

            if (panel.ring > 0) {
                g.noFill().stroke("#ef476f40").strokeWeight(1.5).circle(target.x, target.y, panel.ring).noStroke();
            }

            if (panel.ring >= 0) {
                g.fill("#ef476f").circle(target.x, target.y, 6);
            }

            drawSteering(g, agent, { body: null, width: 2 });
            g.push().translate(agent.position.x, agent.position.y).rotate(agent.rotation);
            g.fill("#06d6a0").triangle(11, 0, -7, 6, -7, -6);
            g.pop();
            g.fill("#d6e6f5").textSize(15).textFont("monospace").textAlign("center", "bottom");
            g.text(panel.title, 0, HEIGHT / 2 + 24);
            g.pop();
        }
    },
});
