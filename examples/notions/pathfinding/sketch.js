/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// findPath(grid, from, to, options): the cheapest path on a grid of costs, by A*.
// One NavGrid, written as rows of text ("#" a wall, "4" a cell that costs 4), searched three ways:
// four neighbours, eight neighbours (never through the corner of a wall), and smoothed (straight lines
// where nothing is in the way). The goal turns around the center by itself.
import { createSketch } from "@noxfly/canvas";
import { drawNavGrid, drawPath, findPath, NavGrid } from "@noxfly/canvas/pathfinding";

const CELL = 18;
const grid = NavGrid.fromRows(
    [
        ".............",
        ".............",
        "..####.......",
        "..#.....444..",
        "..#.....444..",
        "..#..###.....",
        ".....#.......",
        ".....###.....",
        "..44.........",
        "..44.....#...",
        ".........#...",
        "......####...",
        ".............",
    ],
    { cellSize: CELL },
);

const PANEL = grid.columns * CELL;
const CENTERS = [-PANEL - 30, 0, PANEL + 30];
const CALLS = [{ diagonal: false }, { diagonal: true }, { smooth: true }];
const TITLES = ["{ diagonal: false }", "{ diagonal: true }", "{ smooth: true }"];
const from = grid.cellToWorld(0, 0);
let time = 0;

createSketch({
    background: "#141b24",

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / (3 * PANEL + 140), s.height / (PANEL + 120), 2.5);
    },

    draw(g) {
        const angle = time * 0.4;
        const to = { x: Math.cos(angle) * 3 * CELL, y: Math.sin(angle) * 3 * CELL };

        CENTERS.forEach((cx, i) => {
            const path = findPath(grid, from, to, CALLS[i]);
            g.push().translate(cx, 0);
            g.noStroke()
                .fill("#1c2633")
                .rect(-PANEL / 2, -PANEL / 2, PANEL, PANEL);
            drawNavGrid(g, grid, { blocked: "#4d6482", costColor: "#c98a3a" });
            drawPath(g, path, { color: "#ffd166", width: 3 });
            g.noStroke().fill("#06d6a0").circle(from.x, from.y, 6);
            g.fill("#ef476f").circle(to.x, to.y, 6);
            g.fill("#d6e6f5").textSize(15).textFont("monospace").textAlign("center", "bottom");
            g.text(TITLES[i], 0, PANEL / 2 + 26);
            g.fill("#7f93a8").textSize(12).textAlign("center", "top");
            g.text(path ? `${path.length} points` : "no path", 0, -PANEL / 2 - 12);
            g.pop();
        });
    },
});
