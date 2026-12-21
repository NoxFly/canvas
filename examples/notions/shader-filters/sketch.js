/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Effects as filters: an effect of @noxfly/canvas/shaders (or one made with effect()) is a filter too. filter() puts it
// on one object, here the house, not on the whole screen: the sky and the hill stay as they are. It is GLSL: WebGL2
// runs it in the layer of the house; Canvas2D draws the house as it is, with one warning, unless asFilter() gives the
// effect a Canvas2D form (a ctx.filter string here). Open it with WebGL2 to see the three effects.
import "@noxfly/canvas/global";
import { gameBoy, halftone, sobel } from "@noxfly/canvas/shaders";

/** [label, filter], from the left. */
const PANELS = [
    ["filter(halftone())", halftone({ size: 5 })],
    ['filter(sobel({ color: "neon" }))', sobel({ color: "neon" })],
    [
        "filter(asFilter(gameBoy(), { canvas2d }))",
        asFilter(gameBoy(), { canvas2d: { css: () => "sepia(1) hue-rotate(40deg)" } }),
    ],
];

let sky = null;

/** A house with its roof, its door and its windows. */
function house() {
    noStroke().fill("#f2e6d0").rect(-50, -34, 100, 64);
    fill("#c0392b").triangle(-62, 30, 62, 30, 0, 80);
    fill("#5a3a22").rect(-12, -34, 24, 36);
    fill("#7fc8f8").rect(-40, -6, 20, 20).rect(20, -6, 20, 20);
}

window.setup = () => {
    createCanvas(null, null, { background: "#10141c" });
    sky = linearGradient(0, -60, 0, 110, [
        [0, "#ffd9a0"],
        [1, "#3f8fd8"],
    ]);
};

window.draw = () => {
    const cellWidth = Math.min(width / 3, 320);

    PANELS.forEach(([name, look], i) => {
        const x = (i - 1) * cellWidth;
        push().translate(x, 0).noStroke();
        fill(sky).rect(-140, -60, 280, 170, 8);
        fill("#3d7a3a").rect(-140, -60, 280, 30, 8);
        filter(look);
        house();
        pop();

        noStroke().fill("#c3c9d4").textFont("monospace").textSize(12).textAlign("center", "middle");
        text(name, x, -100);
    });
};
