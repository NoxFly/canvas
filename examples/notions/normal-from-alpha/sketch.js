/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Normal maps made from a picture: no drawing of normals by hand. normalFromHeight(image) reads the luminance as a
// height (bright is high: the star stands out, the dark groove sinks); normalFromAlpha(image, { bevel }) rounds the
// outline of the picture, bevel pixels wide, plus a little of its luminance. Left: the picture alone, flat under the
// same light. The lights need the WebGL renderer: with Canvas2D the three shields are drawn as they are.
import { createSketch } from "@noxfly/canvas";
import { lighting, normalFromAlpha, normalFromHeight, normalMap } from "@noxfly/canvas/webgl";

const SIZE = 160;
const PANELS = [
    { x: -250, label: "image" },
    { x: 0, label: "normalFromHeight(image)" },
    { x: 250, label: "normalFromAlpha(image, { bevel: 10 })" },
];

/** A star of `points` branches round (x, y), on a 2D context. */
function star(c, x, y, outer, inner, points) {
    c.beginPath();

    for (let i = 0; i < points * 2; i++) {
        const radius = i % 2 === 0 ? outer : inner;
        const angle = (i * Math.PI) / points - Math.PI / 2;
        c.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    }

    c.closePath();
}

/** The picture: a blue shield, an engraved groove along its edge and a golden star, on a transparent ground. */
function shield() {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const c = canvas.getContext("2d");
    const outline = new Path2D("M80 8 L148 30 C148 100 120 136 80 154 C40 136 12 100 12 30 Z");
    const shade = c.createLinearGradient(0, 0, SIZE, SIZE);
    shade.addColorStop(0, "#4f86c6");
    shade.addColorStop(1, "#2f5f9c");
    c.fillStyle = shade;
    c.fill(outline);

    // the groove: the outline again, smaller, in a darker blue
    c.save();
    c.translate(80, 82);
    c.scale(0.8, 0.8);
    c.translate(-80, -82);
    c.lineWidth = 7;
    c.strokeStyle = "#1d3c66";
    c.stroke(outline);
    c.restore();

    star(c, 80, 76, 36, 15, 5);
    c.fillStyle = "#f4cf5d";
    c.fill();
    return canvas;
}

// three copies of the picture: a normal map belongs to its image
const flat = shield();
const fromHeight = shield();
const fromAlpha = shield();
normalMap(fromHeight, normalFromHeight(fromHeight, { strength: 3 }));
normalMap(fromAlpha, normalFromAlpha(fromAlpha, { bevel: 10 }));

const lights = lighting({ ambient: "#2a2f45" });
const lamps = PANELS.map(() =>
    lights.add({ x: 0, y: 0, radius: 380, color: "#ffe9c4", height: 60, specular: 0.5, shininess: 20 }),
);
let time = 0;

createSketch({
    background: "#1c2133",
    plugins: [lights],

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 820, s.height / 360, 2);

        // each light turns round its shield, above it
        lamps.forEach((lamp, i) => {
            lamp.x = PANELS[i].x + Math.cos(time * 0.8) * 110;
            lamp.y = Math.sin(time * 0.8) * 110;
        });
    },

    draw(g) {
        const half = SIZE / 2;
        g.image(flat, PANELS[0].x - half, -half);
        g.image(fromHeight, PANELS[1].x - half, -half);
        g.image(fromAlpha, PANELS[2].x - half, -half);
        g.noStroke().fill("#fff6dc");

        for (const lamp of lamps) {
            g.circle(lamp.x, lamp.y, 5);
        }
    },

    // the labels are not lit: drawn over the picture, on the screen
    drawHud(g, s) {
        g.noStroke().fill("#d6e6f5").textSize(15).textAlign("center", "bottom");

        for (const panel of PANELS) {
            const at = s.camera.worldToScreen(panel.x, 130);
            g.text(panel.label, at.x, at.y);
        }

        if (s.renderer.kind !== "webgl") {
            const at = s.camera.worldToScreen(0, -140);
            g.fill("#8892a8")
                .textSize(13)
                .textAlign("center", "top")
                .text("Canvas2D: no lights (WebGL2 only)", at.x, at.y);
        }
    },
});
