/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A fractal tree: each branch draws two shorter branches at its tip, rotated left and right,
// down to a given depth. The transform stack (push / pop) holds the position of every branch.
// The mouse X sets the branch angle, the mouse Y the length ratio; the wind sways it.
import { Color, createSketch, remap, toRadians } from "@noxfly/canvas";

const DEPTH = 11;

// thicker and browner near the trunk, thin and green at the leaves
const colors = Array.from({ length: DEPTH + 1 }, (_, depth) => {
    const k = depth / DEPTH;
    const hue = 30 + (1 - k) * 90;
    const lightness = 0.25 + (1 - k) * 0.35;
    return Color.hsl(hue, 0.5, lightness);
});

let spread = 25; // degrees
let ratio = 0.72;

// Y up: a branch grows along +y, a positive rotation turns it to the left
function branch(g, length, depth, t) {
    const k = depth / DEPTH;
    const weight = Math.max(1, depth * 1.2);
    g.stroke(colors[depth]).strokeWeight(weight).line(0, 0, 0, length);

    if (depth === 0) {
        return;
    }

    g.translate(0, length);

    // the wind: a slow sway, stronger on thin branches
    const sway = 4 * Math.sin(t * 1.3 + depth) * (1 - k);

    g.push().rotate(toRadians(spread + sway));
    branch(g, length * ratio, depth - 1, t);
    g.pop();

    g.push().rotate(toRadians(-spread + sway));
    branch(g, length * ratio, depth - 1, t);
    g.pop();
}

createSketch({
    background: "#0f1410",

    update(_dt, s) {
        const { x, y } = s.input.pointer;

        if (x > 0) {
            spread = remap(x, 0, s.width, 5, 60);
            ratio = remap(y, 0, s.height, 0.8, 0.55);
        }
    },

    draw(g, _alpha, _camera, s) {
        // the trunk starts at the bottom of the screen
        g.lineCap("round").push();
        g.translate(0, -s.height / 2 + 20);
        branch(g, s.height * 0.22, DEPTH, s.time);
        g.pop();
    },

    drawHud(g) {
        g.noStroke().fill("#888").textSize(14).textFont("monospace").textAlign("left", "alphabetic");
        const branches = 2 ** (DEPTH + 1) - 1;
        const status = `angle ${spread.toFixed(1)}° · ratio ${ratio.toFixed(2)} · ${branches} branches · move the mouse`;
        g.text(status, 16, 28);
    },
});
