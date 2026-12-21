/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Blend modes: blendMode() says how what is drawn next mixes with what is under it, until pop(). Each panel draws
// the same two circles over the same gradient, in one mode. "normal" and "add" are the short names of "source-over"
// and "lighter". These modes cost nothing more on WebGL2 either: the GPU blends them as it draws.
import "@noxfly/canvas/global";

const MODES = ["normal", "add", "multiply", "screen", "darken", "lighten", "exclusion"];
const COLUMNS = 4;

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
    const cellWidth = Math.min(width / COLUMNS, 240);
    const cellHeight = Math.min(height / 2, 200);

    MODES.forEach((mode, i) => {
        const row = Math.floor(i / COLUMNS);
        // the second row is shorter: centered under the first one
        const count = Math.min(COLUMNS, MODES.length - row * COLUMNS);
        const x = (i % COLUMNS) * cellWidth - ((count - 1) * cellWidth) / 2;
        const y = (0.5 - row) * cellHeight;
        push().translate(x, y).noStroke();
        fill(backdrop).rect(-80, -50, 160, 100, 8);
        blendMode(mode);
        fill("#ff4fa0").circle(-20, 6, 34);
        fill("#3ec1d3").circle(20, -6, 34);
        pop();

        noStroke().fill("#8b93a1").textFont("monospace").textSize(13).textAlign("center", "middle");
        text(`blendMode("${mode}")`, x, y - 68);
    });
};
