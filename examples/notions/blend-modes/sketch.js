/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Blend modes: blendMode() says how what is drawn next mixes with what is under it, until pop(). Each panel draws
// the same two circles over the same gradient, in one mode. "normal" and "add" are the short names of "source-over"
// and "lighter". The first seven cost nothing more on WebGL2: the GPU blends them as it draws. The ten others read
// the colors of the backdrop (overlay to luminosity): on WebGL2, what is drawn in them goes into a layer, put down
// through a copy of what is under it (one layer for the drawings that follow one another in the same mode).
import "@noxfly/canvas/global";

const MODES = [
    "normal",
    "add",
    "multiply",
    "screen",
    "darken",
    "lighten",
    "exclusion",
    "overlay",
    "hard-light",
    "soft-light",
    "color-dodge",
    "color-burn",
    "difference",
    "hue",
    "saturation",
    "color",
    "luminosity",
];
const COLUMNS = 6;
const ROWS = 3;

let backdrop = null;

window.setup = () => {
    createCanvas(null, null, { background: "#15181d" });
    // in the space of a panel: the gradient is shared by all of them
    backdrop = linearGradient(-80, 0, 80, 0, [
        [0, "#1d2440"],
        [0.5, "#e76f51"],
        [1, "#f4f1de"],
    ]);
};

window.draw = () => {
    const cellWidth = Math.min(width / COLUMNS, 200);
    const cellHeight = Math.min(height / ROWS, 170);

    MODES.forEach((mode, i) => {
        const row = Math.floor(i / COLUMNS);
        // the last row is shorter: centered under the others
        const count = Math.min(COLUMNS, MODES.length - row * COLUMNS);
        const x = (i % COLUMNS) * cellWidth - ((count - 1) * cellWidth) / 2;
        const y = ((ROWS - 1) / 2 - row) * cellHeight;
        push().translate(x, y).noStroke();
        fill(backdrop).rect(-75, -45, 150, 90, 8);
        blendMode(mode);
        fill("#ff4fa0").circle(-18, 6, 30);
        fill("#3ec1d3").circle(18, -6, 30);
        pop();

        noStroke().fill("#8b93a1").textFont("monospace").textSize(12).textAlign("center", "middle");
        text(`blendMode("${mode}")`, x, y - 60);
    });
};
