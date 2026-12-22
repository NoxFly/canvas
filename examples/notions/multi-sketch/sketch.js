/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Four independent sketches on one page: each has its own canvas, loop, size, pixel ratio,
// axes and drawing state. Each one follows its container (ResizeObserver). Click one to pause it.
import { createSketch } from "@noxfly/canvas";

/** The same scene for every sketch: a spinning square and a dot orbiting the axes' crossing at (ox, oy). */
function scene(label, color, ox = 0, oy = 0) {
    let angle = 0;
    return {
        update(dt) {
            angle += dt;
        },
        draw(g) {
            g.translate(ox, oy);
            g.stroke("#333").strokeWeight(1).line(-1000, 0, 1000, 0).line(0, -1000, 0, 1000);
            const x = Math.cos(angle) * 80;
            const y = Math.sin(angle) * 80;
            g.noStroke().fill(color).circle(x, y, 10);
            g.push().translate(40, 40).rotate(angle).fill("#eee").rect(-15, -15, 30, 30).pop();
            g.fill("#888").textSize(12).text("(+40, +40)", 60, 40);
        },
        drawHud(g, s) {
            const state = s.running ? "running" : "paused";
            const status =
                `${label}\n${s.width.toFixed(0)} × ${s.height.toFixed(0)} px · ratio ${s.pixelRatio}\n`
                + `${s.fps.toFixed(0)} fps · ${state}`;
            g.fill("#ddd").textSize(13).textFont("monospace").textAlign("left", "top");
            g.text(status, 10, 10);
        },
    };
}

const sketches = [
    createSketch({ container: "#a", background: "#15202b", ...scene("Y-up, origin at the center", "#4fc3f7") }),
    createSketch({
        container: "#b",
        background: "#1f1a24",
        yUp: false,
        origin: "top-left",
        ...scene("Y-down, origin top-left: scene at (250, 200)", "#ce93d8", 250, 200),
    }),
    createSketch({ container: "#c", background: "#1b2418", frameRate: 10, ...scene("frameRate: 10", "#a5d6a7") }),
    createSketch({ container: "#d", background: "#2a2016", pixelRatio: 0.25, ...scene("pixelRatio: 0.25", "#ffb74d") }),
];

for (const sketch of sketches) {
    sketch.canvas.addEventListener("click", () => {
        if (sketch.running) {
            sketch.pause().redraw();
        } else {
            sketch.resume();
        }
    });
}
