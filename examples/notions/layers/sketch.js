/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Layers: layer(options, draw) draws a group apart, then puts it down as a whole, with its opacity, its blend mode and
// its filters. Top row, each drawing on its own; bottom row, the same drawings as a group. At 50 %, two circles of a
// group do not show through each other; multiplied as a group, they cover each other, then darken the backdrop
// together; a group casts one shadow, where each shape casts its own on the others. bounds keeps the layer to the
// badge (and what its filters spread).
import "@noxfly/canvas/global";

const groupShadow = dropShadow({ x: 6, y: -6, blur: 8, color: "#000c" });
const BADGE = { x: -70, y: -45, width: 140, height: 90 };

let backdrop = null;

/** Two circles and a bar that overlap. */
function badge() {
    noStroke().fill("#ff4fa0").circle(-22, 6, 34);
    fill("#3ec1d3").circle(22, -6, 34);
    fill("#ffd166").rect(-50, -36, 100, 14, 7);
}

/** [label, what is drawn], row by row from the top. */
const PANELS = [
    [
        "alpha(0.5)",
        () => {
            alpha(0.5);
            badge();
        },
    ],
    [
        'blendMode("multiply")',
        () => {
            blendMode("multiply");
            badge();
        },
    ],
    [
        'shadow("#000c", 8, 6, -6)',
        () => {
            shadow("#000c", 8, 6, -6);
            badge();
        },
    ],
    ["layer({ alpha: 0.5 }, …)", () => layer({ alpha: 0.5 }, badge)],
    ['layer({ blend: "multiply" }, …)', () => layer({ blend: "multiply" }, badge)],
    ["layer({ filter: dropShadow(), bounds }, …)", () => layer({ filter: groupShadow, bounds: BADGE }, badge)],
];

window.setup = () => {
    createCanvas(null, null, { background: "#15181d" });
    backdrop = linearGradient(-80, 0, 80, 0, [
        [0, "#1d2440"],
        [0.5, "#e76f51"],
        [1, "#f4f1de"],
    ]);
};

window.draw = () => {
    const cellWidth = Math.min(width / 3, 280);
    const cellHeight = Math.min(height / 2, 220);

    PANELS.forEach(([name, draw], i) => {
        const x = ((i % 3) - 1) * cellWidth;
        const y = (0.5 - Math.floor(i / 3)) * cellHeight;
        push().translate(x, y).noStroke();
        fill(backdrop).rect(-80, -55, 160, 110, 8);
        draw();
        pop();

        noStroke().fill("#c3c9d4").textFont("monospace").textSize(12).textAlign("center", "middle");
        text(name, x, y + 72);
    });
};
