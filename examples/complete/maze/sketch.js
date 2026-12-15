/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Maze generation by randomized depth-first search (recursive backtracker, with a stack):
// from the current cell, carve into a random unvisited neighbour; at a dead end, backtrack.
// A seeded Random makes each maze reproducible. Click for a new maze.
import { Color, createSketch, Path, Random, randomInt } from "@noxfly/canvas";

const CELL = 24;
const STEPS_PER_UPDATE = 4;

// walls of a cell, as bits; rows are counted from the top, so north is the previous row
const N = 1;
const E = 2;
const S = 4;
const W = 8;
const DIRS = [
    [N, 0, -1, S],
    [E, 1, 0, W],
    [S, 0, 1, N],
    [W, -1, 0, E],
];

let cols;
let rows;
let walls; // bits of the remaining walls, per cell
let visited;
let stack;
let seed = 1;
let rng;

function start(s) {
    cols = Math.floor((s.width - 40) / CELL);
    rows = Math.floor((s.height - 80) / CELL);
    walls = new Uint8Array(cols * rows).fill(N | E | S | W);
    visited = new Uint8Array(cols * rows);
    rng = new Random(seed);
    stack = [0];
    visited[0] = 1;
}

function step() {
    const current = stack[stack.length - 1];
    const cx = current % cols;
    const cy = Math.floor(current / cols);

    const options = DIRS.filter(([, dx, dy]) => {
        const x = cx + dx;
        const y = cy + dy;
        const inside = x >= 0 && x < cols && y >= 0 && y < rows;
        return inside && !visited[y * cols + x];
    });

    if (options.length === 0) {
        stack.pop(); // dead end: backtrack
        return;
    }

    const [wall, dx, dy, opposite] = rng.pick(options);
    const next = (cy + dy) * cols + cx + dx;

    walls[current] &= ~wall;
    walls[next] &= ~opposite;
    visited[next] = 1;
    stack.push(next);
}

createSketch({
    background: "#101010",

    setup(s) {
        start(s);

        s.input.on("click", () => {
            seed = randomInt(1, 99999);
            start(s);
        });
    },

    resize(_w, _h, s) {
        start(s);
    },

    update() {
        for (let i = 0; i < STEPS_PER_UPDATE && stack.length > 0; i++) {
            step();
        }
    },

    draw(g) {
        // the world is Y-up: row 0 is at the top, each row CELL lower than the previous one
        const left = (-cols * CELL) / 2;
        const top = (rows * CELL) / 2 - 20;
        const cellX = i => left + (i % cols) * CELL;
        const cellY = i => top - Math.floor(i / cols) * CELL; // top edge of the cell

        // visited cells, and the current path in the stack
        g.noStroke().fill("#1d2b3a");

        for (let i = 0; i < visited.length; i++) {
            if (visited[i]) {
                g.rect(cellX(i), cellY(i) - CELL, CELL, CELL);
            }
        }

        stack.forEach((i, k) => {
            const hue = 20 + (k / stack.length) * 40;
            const x = cellX(i) + 6;
            const y = cellY(i) - CELL + 6;
            g.fill(Color.hsl(hue, 0.8, 0.45));
            g.rect(x, y, CELL - 12, CELL - 12);
        });

        // walls, in a single path
        const path = new Path();

        for (let i = 0; i < walls.length; i++) {
            const x = cellX(i);
            const y = cellY(i);
            const w = walls[i];

            if (w & N) {
                path.moveTo(x, y).lineTo(x + CELL, y);
            }

            if (w & W) {
                path.moveTo(x, y).lineTo(x, y - CELL);
            }

            // south and east only on the border: inner ones are the neighbours' north and west
            if (w & S && Math.floor(i / cols) === rows - 1) {
                path.moveTo(x, y - CELL).lineTo(x + CELL, y - CELL);
            }

            if (w & E && i % cols === cols - 1) {
                path.moveTo(x + CELL, y).lineTo(x + CELL, y - CELL);
            }
        }

        g.noFill().stroke("#cfd8dc").strokeWeight(2).lineCap("round").path(path);

        const done = stack.length === 0;
        g.noStroke().fill("#888").textSize(14).textFont("monospace").textAlign("center");
        const progress = done ? "done" : `stack depth ${stack.length}`;
        g.text(`seed ${seed} · ${progress} · click: new maze`, 0, top + 16);
    },
});
