/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Maze generation by randomized depth-first search (recursive backtracker, with a stack), then its solution by A*
// or by Jump Point Search. The maze is a NavGrid where walls are blocked cells: a room is every other cell, and
// carving a passage frees the cell between two rooms. Once carved, a PathSearch develops a few nodes per update
// (search.step(budget)): the explored nodes light up by their distance from the entrance, the frontier glows, then
// the path appears. A* develops every cell it reaches; Jump Point Search ({ algorithm: "jps" }) runs along the
// corridors and develops only the cells where a way branches off: the same path, far fewer nodes.
// A seeded Random makes each maze reproducible. S: solve again. J: A* or Jump Point Search. Click: a new maze.
import { Color, createSketch, Random, randomInt } from "@noxfly/canvas";
import { drawPath, NavGrid, PathSearch } from "@noxfly/canvas/pathfinding";

const CELL = 12;
const DIRECTIONS = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
];
// the colors of the explored cells, from the entrance (cyan) to the farthest (magenta)
const HEAT = Array.from({ length: 24 }, (_, i) => Color.hsl(185 + i * 5.5, 0.7, 0.32));

let columns;
let rows;
let grid;
let visited;
let stack;
let search = null;
// the search shown, and the nodes each one develops to solve this maze
let algorithm = "astar";
let nodes = null;
let budget = 4;
let carving = 6;
let seed = 1;
let rng;

/** The nav cell of a room. */
function room(index) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return { column: 2 * column + 1, row: 2 * row + 1 };
}

function start(s) {
    columns = Math.max(4, Math.floor((s.width - 40) / (2 * CELL)));
    rows = Math.max(4, Math.floor((s.height - 90) / (2 * CELL)));
    // all walls at first; carving frees the rooms and the passages between them
    grid = new NavGrid({ columns: 2 * columns + 1, rows: 2 * rows + 1, cellSize: CELL, y: -12, cost: Infinity });
    visited = new Uint8Array(columns * rows);
    rng = new Random(seed);
    stack = [0];
    visited[0] = 1;
    grid.setCost(1, 1, 1);
    search = null;
    nodes = null;
    // a few seconds to carve and to solve, whatever the size of the window
    carving = Math.max(6, Math.round((columns * rows) / 140));
    budget = Math.max(3, Math.round((columns * rows) / 260));
}

function carve() {
    const current = stack[stack.length - 1];
    const cx = current % columns;
    const cy = Math.floor(current / columns);
    const options = DIRECTIONS.filter(([dx, dy]) => {
        const x = cx + dx;
        const y = cy + dy;
        return x >= 0 && x < columns && y >= 0 && y < rows && !visited[y * columns + x];
    });

    if (options.length === 0) {
        stack.pop(); // dead end: backtrack
        return;
    }

    const [dx, dy] = rng.pick(options);
    const next = (cy + dy) * columns + cx + dx;
    const from = room(current);
    grid.setCost(from.column + dx, from.row + dy, 1);
    grid.setCost(from.column + 2 * dx, from.row + 2 * dy, 1);
    visited[next] = 1;
    stack.push(next);
}

function entrance() {
    return grid.cellToWorld(1, 1);
}

function exit() {
    return grid.cellToWorld(2 * columns - 1, 2 * rows - 1);
}

/** The name of a search, as shown. */
function label(name) {
    return name === "jps" ? "JPS" : "A*";
}

function solve() {
    // both searches run to the end once, for their counts; the one shown then goes a few nodes per update
    if (!nodes) {
        nodes = {};

        for (const name of ["astar", "jps"]) {
            const whole = new PathSearch(grid, entrance(), exit(), { algorithm: name });
            whole.step();
            nodes[name] = whole.expanded;
        }
    }

    search = new PathSearch(grid, entrance(), exit(), { algorithm });
}

createSketch({
    background: "#0d1117",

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

    update(_dt, s) {
        if (s.input.justPressed("s") && stack.length === 0) {
            solve();
        }

        if (s.input.justPressed("j") && stack.length === 0) {
            algorithm = algorithm === "astar" ? "jps" : "astar";
            solve();
        }

        for (let i = 0; i < carving && stack.length > 0; i++) {
            carve();
        }

        if (stack.length === 0 && !search) {
            solve();
        }

        search?.step(budget);
    },

    draw(g) {
        const box = grid.cellBounds(0, 0);
        const area = grid.bounds();
        g.noStroke()
            .fill("#1a2230")
            .rect(area.x - 4, area.y - 4, area.width + 8, area.height + 8, 4);

        // the floor: the cells carved so far
        g.fill("#223047");

        for (let row = 0; row < grid.rows; row++) {
            for (let column = 0; column < grid.columns; column++) {
                if (!grid.blocked(column, row)) {
                    grid.cellBounds(column, row, box);
                    g.rect(box.x, box.y, box.width, box.height);
                }
            }
        }

        // the stack of the generation, rooms and the passages between them, in warm colors
        stack.forEach((index, k) => {
            const cell = room(index);
            const previous = k > 0 ? room(stack[k - 1]) : cell;
            const column = (cell.column + previous.column) / 2;
            const row = (cell.row + previous.row) / 2;
            g.fill(Color.hsl(20 + (k / stack.length) * 40, 0.85, 0.5));
            grid.cellBounds(cell.column, cell.row, box);
            g.rect(box.x, box.y, box.width, box.height);
            grid.cellBounds(column, row, box);
            g.rect(box.x, box.y, box.width, box.height);
        });

        let explored = 0;

        if (search) {
            let farthest = 1;

            search.forEachVisited((_column, _row, cost) => {
                farthest = Math.max(farthest, cost);
            });

            search.forEachVisited((column, row, cost, closed) => {
                grid.cellBounds(column, row, box);

                if (closed) {
                    explored++;
                    const level = Math.min(HEAT.length - 1, Math.floor((cost / farthest) * HEAT.length));
                    g.fill(HEAT[level]).rect(box.x, box.y, box.width, box.height);
                } else {
                    g.fill("#ffe08a").rect(box.x + 2, box.y + 2, box.width - 4, box.height - 4);
                }
            });

            drawPath(g, search.path, { color: "#ffd166", width: 4, points: false });
        }

        const a = entrance();
        const b = exit();
        g.fill("#06d6a0").circle(a.x, a.y, CELL * 0.4);
        g.fill("#ef476f").circle(b.x, b.y, CELL * 0.4);

        let progress = `carving · stack depth ${stack.length}`;

        if (search?.status === "pending") {
            progress = `${label(algorithm)} exploring · ${explored} nodes`;
        } else if (search?.status === "found") {
            const length = (search.cells?.length ?? 1) - 1;
            progress = `${label(algorithm)} · path of ${length} cells`;
        }

        const top = area.y + area.height;
        g.noStroke().fill("#8b9bb0").textSize(14).textFont("monospace").textAlign("center", "bottom");
        g.text(
            `seed ${seed} · ${progress} · S: solve again · J: ${label(algorithm === "astar" ? "jps" : "astar")} · click: new maze`,
            0,
            top + 14,
        );

        // the nodes each search develops to solve this maze: the one shown in bright
        if (nodes) {
            g.textAlign("center", "bottom")
                .fill("#5c6b80")
                .text("vs", 0, top + 34);
            g.textAlign("right", "bottom").fill(algorithm === "astar" ? "#ffd166" : "#5c6b80");
            g.text(`A*: ${nodes.astar} nodes developed`, -20, top + 34);
            g.textAlign("left", "bottom").fill(algorithm === "jps" ? "#ffd166" : "#5c6b80");
            g.text(`JPS: ${nodes.jps} nodes developed`, 20, top + 34);
        }
    },
});
