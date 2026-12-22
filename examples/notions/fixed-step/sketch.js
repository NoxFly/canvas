/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// update(dt) runs at a fixed step, here a coarse one, while draw() runs at the display rate.
// Drawing the state of the last step stutters (orange); interpolating between the previous
// and the current state with alpha is smooth (blue). Grey dots: the state at each step.
// Up / Down: change the step.
import { createSketch } from "@noxfly/canvas";

const STEPS = [1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 60];
const SPEED = 300; // px per second
const HALF = 250;

let stepIndex = 2;
let x = -HALF;
let previous = x;
let velocity = SPEED;
const trail = [];

function lerp(a, b, t) {
    return a + (b - a) * t;
}

const sketch = createSketch({
    background: "#111",
    fixedStep: STEPS[stepIndex],

    update(dt) {
        previous = x;
        x += velocity * dt;

        if (x > HALF || x < -HALF) {
            velocity = -velocity;
            x = Math.max(-HALF, Math.min(HALF, x));
        }

        trail.push(x);

        if (trail.length > 40) {
            trail.shift();
        }
    },

    draw(g, alpha) {
        g.noStroke().textSize(14).textFont("monospace").textAlign("left");

        g.fill("#555");

        for (const t of trail) {
            g.circle(t, 0, 3);
        }

        g.fill("#ffb74d").circle(x, 60, 14);
        g.fill("#888").text("state of the last step", -HALF, 90);

        const smoothX = lerp(previous, x, alpha);
        g.fill("#4fc3f7").circle(smoothX, -60, 14);
        g.fill("#888").text("lerp(previous, current, alpha)", -HALF, -30);

        g.fill("#ddd").text(`alpha ${alpha.toFixed(2)}`, -HALF, -120);
    },

    drawHud(g, s) {
        g.fill("#ddd").textSize(14).textFont("monospace").textAlign("left", "top");
        const stepMs = s.fixedStep * 1000;
        const updatesPerSecond = 1 / s.fixedStep;
        const status =
            `fixed step ${stepMs.toFixed(0)} ms (${updatesPerSecond.toFixed(0)} updates/s) · `
            + `${s.fps.toFixed(0)} fps\nUp / Down: change the step`;
        g.text(status, 12, 12);
    },
});

addEventListener("keydown", e => {
    if (e.code === "ArrowUp") {
        stepIndex = Math.min(stepIndex + 1, STEPS.length - 1);
    } else if (e.code === "ArrowDown") {
        stepIndex = Math.max(stepIndex - 1, 0);
    } else {
        return;
    }

    sketch.fixedStep = STEPS[stepIndex];
});
