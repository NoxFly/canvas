/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// flowField(grid, targets): from every cell of a NavGrid, the way to the nearest target, found once for all.
// The heat map is the cost to the target (one Dijkstra from it), each arrow points to the cheapest neighbour,
// and flow.sample(x, y, out) blends the arrows around a point: the dots only read it. The target moves by itself
// from one corner to the other, and the field is computed again.
import { createSketch, random } from "@noxfly/canvas";
import { drawFlowField, drawNavGrid, flowField, NavGrid } from "@noxfly/canvas/pathfinding";

const CELL = 24;
const grid = NavGrid.fromRows(
    [
        "........................",
        "........................",
        "...######.......#.......",
        "........#.......#.......",
        "........#....####.......",
        "........#...............",
        "....................#...",
        "..........######....#...",
        "....#...............#...",
        "....#.......#.......#...",
        "....#####...#...........",
        "............#...........",
        "........................",
        "........................",
    ],
    { cellSize: CELL },
);

const TARGETS = [grid.cellToWorld(2, 12), grid.cellToWorld(21, 1)];
const WIDTH = grid.columns * CELL;
const HEIGHT = grid.rows * CELL;
let flow = flowField(grid, [TARGETS[0]]);
let current = 0;
let clock = 0;

const dots = [];

for (let i = 0; i < 90; i++) {
    dots.push({ x: random(-WIDTH / 2, WIDTH / 2), y: random(-HEIGHT / 2, HEIGHT / 2) });
}

const direction = { x: 0, y: 0 };

createSketch({
    background: "#141b24",

    update(dt, s) {
        s.camera.zoom = Math.min(s.width / (WIDTH + 40), s.height / (HEIGHT + 90), 2.5);
        clock += dt;

        if (clock > 4) {
            clock = 0;
            current = 1 - current;
            flow = flowField(grid, [TARGETS[current]]);
        }

        for (const dot of dots) {
            flow.sample(dot.x, dot.y, direction);
            dot.x += direction.x * 70 * dt;
            dot.y += direction.y * 70 * dt;

            // at the target (or stuck): start again anywhere free
            if (direction.x === 0 && direction.y === 0) {
                const column = Math.floor(random(0, grid.columns));
                const row = Math.floor(random(0, grid.rows));

                if (!grid.blocked(column, row)) {
                    const free = grid.cellToWorld(column, row);
                    dot.x = free.x;
                    dot.y = free.y;
                }
            }
        }
    },

    draw(g) {
        drawNavGrid(g, grid, { blocked: "#4d6482", lines: "#ffffff0c" });
        drawFlowField(g, flow, { heat: true, heatColor: "#ef476f", arrows: "#ffffff90" });
        g.noStroke().fill("#ffd166");

        for (const dot of dots) {
            g.circle(dot.x, dot.y, 3);
        }

        g.fill("#d6e6f5").textSize(15).textFont("monospace").textAlign("center", "bottom");
        g.text("flowField(grid, [target])", 0, HEIGHT / 2 + 12);
    },
});
