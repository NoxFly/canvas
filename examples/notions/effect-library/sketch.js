/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Effect library: @noxfly/canvas/shaders gives ready-made effects. Each call makes an ordinary effect, given to the WebGL
// renderer like the ones of @noxfly/canvas/webgl: webgl({ effects: [sobel()] }). The same little scene three times, each
// under one effect, its uniforms typed (`dots.uniforms.uSize = 10`). The HUD (the labels) is drawn after the effects.
import { createSketch } from "@noxfly/canvas";
import { gameBoy, halftone, sobel } from "@noxfly/canvas/shaders";
import { webgl } from "@noxfly/canvas/webgl";

const LOOKS = [
    { container: "#a", label: 'sobel({ color: "neon" })', effect: sobel({ color: "neon" }) },
    { container: "#b", label: "halftone()", effect: halftone() },
    { container: "#c", label: "gameBoy()", effect: gameBoy() },
];

/** A house on a hill, a tree, the sun and a kite that floats. */
function landscape(g, time) {
    g.noStroke();
    g.fill(
        g.linearGradient(0, 160, 0, -40, [
            [0, "#3f8fd8"],
            [1, "#ffd9a0"],
        ]),
    ).rect(-400, -40, 800, 400);
    g.fill("#fff1b8").circle(90, 100, 26);
    g.fill("#7cb86a").ellipse(-90, -40, 170, 60).ellipse(110, -50, 160, 50);
    g.fill("#3d7a3a").rect(-400, -400, 800, 360);
    // the house
    g.fill("#f2e6d0").rect(-70, -40, 80, 56);
    g.fill("#c0392b").triangle(-80, 16, 20, 16, -30, 58);
    g.fill("#5a3a22").rect(-38, -40, 16, 30);
    g.fill("#7fc8f8").rect(-62, -14, 18, 16).rect(-10, -14, 18, 16);
    // the tree
    g.fill("#6b4423").rect(64, -40, 10, 40);
    g.fill("#2d6a3e").circle(69, 12, 24).circle(54, -2, 16).circle(84, -2, 16);
    // the kite
    const x = -120 + Math.sin(time * 0.8) * 14;
    const y = 95 + Math.cos(time * 1.1) * 8;
    g.stroke("#f5f5f5")
        .strokeWeight(1)
        .line(x, y - 18, -150, -40)
        .noStroke();
    g.fill("#ffb703").polygon([x, y + 16, x + 11, y, x, y - 18, x - 11, y]);
}

for (const look of LOOKS) {
    createSketch({
        container: look.container,
        renderer: webgl({ effects: [look.effect] }),
        background: "#10141c",

        update(_dt, s) {
            s.camera.zoom = Math.min(s.width / 300, s.height / 250);
            s.camera.y = 30;
        },

        draw(g, _alpha, _camera, s) {
            landscape(g, s.time);
        },

        drawHud(g) {
            g.noStroke().fill("rgba(10, 14, 21, 0.8)").rect(8, 8, 196, 26, 6);
            g.fill("#e6edf3").textSize(13).textFont("monospace").textAlign("left", "middle").text(look.label, 16, 21);
        },
    });
}
