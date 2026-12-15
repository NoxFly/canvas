/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The basic shapes, each one in its cell. fill() and stroke() set the paint and turn filling /
// stroking on; noFill() and noStroke() turn them off. Every method returns the Graphics, so calls
// chain: noStroke().fill('#4fc3f7').rect(…). The world is Y-up: rect(x, y, w, h) spans from its
// bottom-left corner (x, y) up to (x + w, y + h), and arc() angles are radians, anticlockwise.
import "@noxfly/canvas/global";

const CELL = 170;
const COLUMNS = 5;

const demos = [
    ["line()", () => stroke("#4fc3f7").strokeWeight(3).line(-50, 30, 50, -30)],
    ["rect()", () => noStroke().fill("#4fc3f7").rect(-50, -35, 100, 70)],
    ["rect(…, radius)", () => fill("#81c784").stroke("#eee").strokeWeight(2).rect(-50, -35, 100, 70, 16)],
    ["circle()", () => noFill().stroke("#ffb74d").strokeWeight(4).circle(0, 0, 40)],
    [
        "ellipse()",
        () =>
            noStroke()
                .fill("#4dd0e1")
                .ellipse(0, 0, 55, 30, 0.4 * sin(time)),
    ],
    // 'open' (default), 'chord' or 'pie': how the arc is closed
    [
        "arc(…, 'pie')",
        () =>
            noStroke()
                .fill("#e57373")
                .arc(0, 0, 45, 0.25 * PI, 1.75 * PI, "pie"),
    ],
    // polyline: open, stroked only
    [
        "polyline()",
        () =>
            noFill()
                .stroke("#ffb74d")
                .strokeWeight(4)
                .lineJoin("round")
                .polyline([-50, -25, -25, 25, 0, -25, 25, 25, 50, -25]),
    ],
    // polygon: closed, filled and stroked
    ["polygon()", () => fill("#ba68c8").stroke("#eee").strokeWeight(2).polygon([0, 40, 45, -35, -45, -35])],
    [
        "lineDash()",
        () =>
            noFill()
                .stroke("#eee")
                .strokeWeight(2)
                .lineDash([8, 6], -time * 20)
                .rect(-50, -35, 100, 70),
    ],
    [
        "strokeWeight()",
        () => {
            stroke("#4dd0e1");

            for (let i = 1; i <= 6; i++) {
                const y = 42 - i * 12;
                strokeWeight(i).line(-50, y, 50, y);
            }
        },
    ],
];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.draw = () => {
    demos.forEach(([name, demo], i) => {
        const x = ((i % COLUMNS) - (COLUMNS - 1) / 2) * CELL;
        const y = (0.5 - floor(i / COLUMNS)) * CELL; // first row on top

        // push() / pop() keep each demo's style and transform to itself
        push().translate(x, y);
        demo();
        pop();

        noStroke().fill("#888").textFont("monospace").textSize(14).textAlign("center");
        text(name, x, y - 75);
    });
};
