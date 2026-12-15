/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Conway's Game of Life. A live cell survives with 2 or 3 live neighbours,
// a dead cell is born with exactly 3. The grid wraps around (a torus).
// Click or drag to draw, space to pause, R to randomize, C to clear.
import { Color, createSketch, random } from "@noxfly/canvas";

const CELL = 8;
const STEP = 1 / 15; // seconds per generation

let cols = 0;
let rows = 0;
let cells = new Uint8Array(0);
let next = new Uint8Array(0);
let age = new Uint16Array(0); // generations alive, for the color
let paused = false;
let elapsed = 0;
let generation = 0;

// the grid lives in screen pixels: one cell = CELL px from the top left
function allocate(width, height) {
    cols = Math.ceil(width / CELL);
    rows = Math.ceil(height / CELL);
    cells = new Uint8Array(cols * rows);
    next = new Uint8Array(cols * rows);
    age = new Uint16Array(cols * rows);
}

function randomize() {
    for (let i = 0; i < cells.length; i++) {
        cells[i] = random() < 0.25 ? 1 : 0;
    }

    age.fill(0);
    generation = 0;
}

function step() {
    for (let y = 0; y < rows; y++) {
        const up = ((y - 1 + rows) % rows) * cols;
        const row = y * cols;
        const down = ((y + 1) % rows) * cols;

        for (let x = 0; x < cols; x++) {
            const l = (x - 1 + cols) % cols;
            const r = (x + 1) % cols;
            const n =
                cells[up + l]
                + cells[up + x]
                + cells[up + r]
                + cells[row + l]
                + cells[row + r]
                + cells[down + l]
                + cells[down + x]
                + cells[down + r];
            const alive = cells[row + x];

            next[row + x] = n === 3 || (alive && n === 2) ? 1 : 0;
        }
    }

    [cells, next] = [next, cells];

    for (let i = 0; i < cells.length; i++) {
        age[i] = cells[i] ? Math.min(age[i] + 1, 60) : 0;
    }

    generation++;
}

function paint(px, py) {
    const x = Math.floor(px / CELL);
    const y = Math.floor(py / CELL);

    if (x >= 0 && x < cols && y >= 0 && y < rows) {
        cells[y * cols + x] = 1;
    }
}

// young cells are bright, old ones settle to blue
const palette = Array.from({ length: 61 }, (_, a) => {
    const hue = 60 + a * 3;
    const lightness = 0.7 - a * 0.004;
    return Color.hsl(hue, 0.8, lightness);
});

createSketch({
    background: "#0b0b0b",

    setup(s) {
        allocate(s.width, s.height);
        randomize();
    },

    resize(width, height) {
        allocate(width, height);
        randomize();
    },

    update(dt, s) {
        const { input } = s;

        if (input.pointer.down) {
            paint(input.pointer.x, input.pointer.y);
        }

        if (input.justPressed("Space")) {
            paused = !paused;
        }

        if (input.justPressed("r")) {
            randomize();
        }

        if (input.justPressed("c")) {
            cells.fill(0);
            generation = 0;
        }

        if (paused) {
            return;
        }

        elapsed += dt;

        while (elapsed >= STEP) {
            step();
            elapsed -= STEP;
        }
    },

    drawHud(g) {
        g.noStroke();

        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const i = y * cols + x;

                if (!cells[i]) {
                    continue;
                }

                g.fill(palette[age[i]]).rect(x * CELL, y * CELL, CELL - 1, CELL - 1);
            }
        }

        g.fill("#0b0b0bcc").rect(0, 0, 470, 40);
        g.fill("#ddd").textSize(14).textFont("monospace").textAlign("left", "alphabetic");
        const pausedLabel = paused ? " (paused)" : "";
        g.text(`generation ${generation}${pausedLabel} · drag: draw · space · R · C`, 12, 26);
    },
});
