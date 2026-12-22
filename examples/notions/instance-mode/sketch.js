/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Instance mode: createSketch() owns a canvas, its loop and its drawing state; nothing is global.
// The world is Y-up with the origin at the center; drawHud() draws in screen pixels, Y down.
// update(dt) runs at a fixed step (1/60 s); draw(g, alpha) renders. Click to pause / resume.
import { createSketch } from "@noxfly/canvas";

let angle = 0;

const sketch = createSketch({
    background: "#111",

    setup(s) {
        s.graphics.textFont("monospace");
    },

    update(dt) {
        angle += dt; // radians per second
    },

    draw(g) {
        // axes: +x to the right, +y up
        g.stroke("#444").strokeWeight(1);
        g.line(-1000, 0, 1000, 0).line(0, -1000, 0, 1000);
        g.noStroke().fill("#888").textSize(14);
        g.text("+x", 210, 8).text("+y", 8, 210);
        g.triangle(200, 0, 190, 5, 190, -5).triangle(0, 200, 5, 190, -5, 190);

        // a positive angle turns anticlockwise
        const x = Math.cos(angle) * 150;
        const y = Math.sin(angle) * 150;
        g.fill("#4fc3f7").circle(x, y, 16);

        g.push().rotate(angle).fill("#ffb74d").rect(-30, -30, 60, 60, 8).pop();

        g.fill("#eee").textAlign("center").textSize(18).text("text stays upright", 0, -110);
    },

    drawHud(g, s) {
        const hint = s.running ? "click to pause" : "paused: click to resume";
        const status =
            `${s.width} × ${s.height} px · ratio ${s.pixelRatio}\n`
            + `${s.fps.toFixed(0)} fps · time ${s.time.toFixed(2)} s · frame ${s.frameCount}\n`
            + hint;
        g.fill("#ddd").textSize(14).textAlign("left", "top");
        g.text(status, 12, 12);
    },
});

sketch.canvas.addEventListener("click", () => {
    if (sketch.running) {
        sketch.pause().redraw();
    } else {
        sketch.resume();
    }
});
