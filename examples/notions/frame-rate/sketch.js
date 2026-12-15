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

const wrap = d => (((d % 600) + 600) % 600) - 300;

const reset = () => {
    start = null;
    byUpdate = 0;
    byFrame = 0;
};

const sketch = createSketch({
    background: "#111",
    frameRate: 60,

    update(dt) {
        byUpdate += SPEED * dt;
        updates++;
    },

    draw(g) {
        start ??= performance.now();
        const byClock = (SPEED * (performance.now() - start)) / 1000;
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
        g.fill(Math.abs(drift) > 20 ? "#e57373" : "#81c784");
        g.text(
            `drift of update(dt): ${drift.toFixed(1)} px (×${(byUpdate / Math.max(byClock, 1)).toFixed(3)})`,
            -300,
            -150,
        );
        g.fill("#ddd");
        g.text(
            `frameRate ${sketch.frameRate} → ${sketch.fps.toFixed(0)} fps, ${updatesPerFrame} update() per draw(), `
                + (sketch.fixedStep === null ? "variable step" : "fixed step 1/60 s"),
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
