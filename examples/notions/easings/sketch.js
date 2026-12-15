/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Easings map a progress t in [0, 1] to an eased progress (0 at t = 0, 1 at t = 1;
// back and elastic overshoot in between). easings is the table of all of them by name.
// Move the mouse across the page: its x sets t for every curve. Elsewhere, t runs by itself.
// The grid takes the number of columns that gives the largest cells for the window.
import "@noxfly/canvas/global";

const names = Object.keys(easings);
const DURATION = 2; // seconds per run

// the column count that makes the cells largest, whatever the shape of the window
function layout() {
    let best = { cols: 1, rows: names.length, cell: 0 };

    for (let cols = 1; cols <= names.length; cols++) {
        const rows = ceil(names.length / cols);
        const cellWidth = width / cols;
        const cellHeight = (height - 40) / rows;
        const cell = min(cellWidth, cellHeight);

        if (cell > best.cell) {
            best = { cols, rows, cell };
        }
    }

    return best;
}

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

function progress() {
    if (mouseIsOver) {
        return clamp(mouseScreenX / width, 0, 1);
    }

    // t goes 0 → 1, then pauses for half a run
    const elapsed = (time % (DURATION * 1.5)) / DURATION;
    return clamp(elapsed, 0, 1);
}

window.draw = () => {
    const { cols, rows, cell } = layout();
    const t = progress();
    // graph size: the rest of the cell leaves room for the overshoots (back and elastic go about
    // 0.37 out of [0, 1]) and for the name
    const s = cell * 0.42;
    const dot = max(2, cell * 0.025);
    const labelSize = max(10, cell * 0.075);
    const curveWeight = max(1.5, cell * 0.012);

    textFont("monospace").textSize(labelSize).textAlign("center", "top");

    names.forEach((name, i) => {
        const ease = easings[name];
        // Y goes up: the first row is at the top; the grid is centered above the 40 px of the HUD
        const cx = ((i % cols) - (cols - 1) / 2) * cell;
        const cy = ((rows - 1) / 2 - floor(i / cols)) * cell + 20;

        push().translate(cx - s / 2, cy - s / 2);

        // the unit box, t on it, and the curve: with Y up, the graph is drawn as on paper
        const tx = t * s;
        noFill().stroke("#333").strokeWeight(1).rect(0, 0, s, s);
        stroke("#2a3a44").line(tx, -0.37 * s, tx, 1.37 * s);
        const points = [];

        for (let k = 0; k <= 80; k++) {
            const along = k / 80;
            points.push(along * s, ease(along) * s);
        }

        stroke("#4fc3f7").strokeWeight(curveWeight).polyline(points);

        // the point on the curve, and its value on the right edge
        const v = ease(t);
        noStroke()
            .fill("#ffb74d")
            .circle(t * s, v * s, dot);
        fill("#81c784").circle(s + dot * 3, v * s, dot);
        pop();

        fill("#888").text(name, cx, cy - 0.4 * cell);
    });
};

window.drawHud = () => {
    const size = max(14, layout().cell * 0.06);
    noStroke().fill("#ddd").textFont("monospace").textSize(size).textAlign("center", "bottom");
    const t = progress().toFixed(2);
    const label = mouseIsOver ? `t = ${t} (mouse x)` : `t = ${t} · move the mouse to set t`;
    text(label, width / 2, height - 12);
};
