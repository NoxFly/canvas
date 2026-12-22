/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The frame-rate cap only changes how often draw() runs: update(dt) runs at a fixed step,
// so motion follows the real clock at any cap. The blue ball (update) must stay on the white
// one (real time); the orange ball moves a fixed amount per drawn frame and slows down.
// Keys 1 / 2 / 3 / 4: 60 / 30 / 15 / 5 fps, V: fixed or variable step.
import { createSketch } from "@noxfly/canvas";

const SPEED = 120; // px per second
const CAPS = { Digit1: 60, Digit2: 30, Digit3: 15, Digit4: 5 };

let start = null; // set by the first frame
let byUpdate = 0; // distance integrated in update(dt)
let byFrame = 0; // distance stepped in draw()
let updates = 0; // update() calls since the last draw()
let updatesPerFrame = 0;

// the balls loop over the 600 px between the two lines
function wrap(d) {
    const along = ((d % 600) + 600) % 600;
    return along - 300;
}

function reset() {
    start = null;
    byUpdate = 0;
    byFrame = 0;
}

const sketch = createSketch({
    background: "#111",
    frameRate: 60,

    update(dt) {
        byUpdate += SPEED * dt;
        updates++;
    },

    draw(g) {
        start ??= performance.now();
        const elapsedMs = performance.now() - start;
        const byClock = (SPEED * elapsedMs) / 1000;
        byFrame += SPEED / 60;
        updatesPerFrame = updates;
        updates = 0;

        g.stroke("#333").strokeWeight(1).line(-300, -120, -300, 120).line(300, -120, 300, 120);
        g.noStroke().textSize(14).textFont("monospace");

        const ball = (distance, y, color, label) => {
            g.fill(color).circle(wrap(distance), y, 12);
            g.fill("#888").text(label, -300, y + 22);
        };

        ball(byClock, 70, "#eee", "reference: speed × real time");
        ball(byUpdate, 0, "#4fc3f7", "update(dt): speed × dt");
        ball(byFrame, -70, "#ffb74d", "draw(): fixed distance per frame");

        const drift = byUpdate - byClock;
        const driftColor = Math.abs(drift) > 20 ? "#e57373" : "#81c784";
        const ratio = byUpdate / Math.max(byClock, 1);
        g.fill(driftColor);
        g.text(`drift of update(dt): ${drift.toFixed(1)} px (×${ratio.toFixed(3)})`, -300, -150);

        const stepMode = sketch.fixedStep === null ? "variable step" : "fixed step 1/60 s";
        g.fill("#ddd");
        g.text(
            `frameRate ${sketch.frameRate} → ${sketch.fps.toFixed(0)} fps, ${updatesPerFrame} update() per draw(), ${stepMode}`,
            -300,
            -175,
        );
        g.fill("#888").text("keys 1 / 2 / 3 / 4: 60 / 30 / 15 / 5 fps, V: fixed / variable step", -300, -200);
    },
});

// the sketch pauses while the page is hidden, the reference clock does not: restart the race
document.addEventListener("visibilitychange", reset);

addEventListener("keydown", e => {
    if (e.code in CAPS) {
        sketch.frameRate = CAPS[e.code];
    } else if (e.key.toLowerCase() === "v") {
        sketch.fixedStep = sketch.fixedStep === null ? 1 / 60 : null;
    } else {
        return;
    }

    reset();
});
