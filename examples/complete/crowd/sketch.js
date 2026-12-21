/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A crowd of 2000 units sent to one point: pathfinding.moveGroup() finds the way once for all of them (a FlowField
// over the NavGrid, kept for the next click on the same cell), and each unit walks it with the steering of the World:
// avoidObstacles() along the walls, separation() from its neighbours, followField() toward the point.
// Click: send the crowd there. Drag: draw walls (or rub them out, starting on one); the field follows at once.
// F: the arrows of the field, H: its heat map (the cost to the point).
import { createSketch, random } from "@noxfly/canvas";
import { createPathfinding, drawNavGrid, FlowFieldHelper, NavGrid, PathAgent } from "@noxfly/canvas/pathfinding";
import { avoidObstacles, createSteering, followField, Steering, separation } from "@noxfly/canvas/steering";
import { createWorld } from "@noxfly/canvas/world";

const COUNT = 2000;
const CELL = 12;
const grid = new NavGrid({ columns: 84, rows: 50, cellSize: CELL });
const WIDTH = grid.columns * CELL;
const HEIGHT = grid.rows * CELL;

// a few walls to start with: a long one with a gap, a hook, two blocks
grid.fill(28, 4, 2, 34, Infinity);
grid.fill(28, 42, 2, 8, Infinity);
grid.fill(48, 14, 2, 30, Infinity);
grid.fill(50, 14, 14, 2, Infinity);
grid.fill(64, 30, 8, 8, Infinity);
grid.fill(10, 12, 6, 6, Infinity);

const world = createWorld();
const pathfinding = createPathfinding(world, { grid, budget: 20000 });
createSteering(world, { debug: false });

const COLORS = ["#ffd166", "#ef476f", "#06d6a0", "#4cc9f0", "#f4a261"];
const units = [];

for (let i = 0; i < COUNT; i++) {
    let x = 0;
    let y = 0;

    // somewhere free in the left part
    do {
        x = random(-WIDTH / 2 + 10, -WIDTH / 2 + 300);
        y = random(-HEIGHT / 2 + 10, HEIGHT / 2 - 10);
    } while (grid.cost(grid.columnAt(x), grid.rowAt(y)) === Infinity);

    const unit = world
        .spawn({ x, y, shape: { type: "circle", radius: 2.6 }, fill: COLORS[i % COLORS.length] })
        .add(PathAgent, { radius: 2.6 })
        .add(Steering, {
            maxSpeed: 80 + random(-10, 10),
            maxForce: 600,
            radius: 2.6,
            // the walls first, then the neighbours: the way only gets the force left
            combine: "priority",
            behaviors: [
                avoidObstacles({ grid, colliders: false, lookAhead: 0.25 }),
                separation({ radius: 7, weight: 1.4 }),
                followField({ slowRadius: 60 }),
            ],
        });
    units.push(unit);
}

let goal = { x: WIDTH / 2 - 60, y: 0 };
pathfinding.moveGroup(units, goal);

const field = new FlowFieldHelper(() => pathfinding.fieldOf(units[0]), { arrows: "#ffffff70", targets: "#ffffff40" });
let heat = false;
field.visible = false;

// ── drawing walls ────────────────────────────────────────────────────────

/** The pointer pressed: where, whether it has moved enough to be a drag, and whether it draws or rubs out. */
let press = null;

function cellAt(point) {
    return { column: grid.columnAt(point.x), row: grid.rowAt(point.y) };
}

/** Walls (or free cells) on every cell from `a` to `b`, one cell at a time. */
function paint(a, b, cost) {
    const steps = Math.max(Math.abs(b.column - a.column), Math.abs(b.row - a.row), 1);

    for (let i = 0; i <= steps; i++) {
        const column = Math.round(a.column + ((b.column - a.column) * i) / steps);
        const row = Math.round(a.row + ((b.row - a.row) * i) / steps);

        if (grid.cost(column, row) !== cost && grid.inside(column, row)) {
            grid.setCost(column, row, cost);
        }
    }
}

/** The ground, the field and the walls, under the units (the World draws them before `draw`). */
const ground = {
    name: "ground",
    beforeDraw(g) {
        g.noStroke()
            .fill("#1a2330")
            .rect(-WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);

        if (field.visible) {
            field.draw(g);
        }

        drawNavGrid(g, grid, { blocked: "#4d6482", lines: field.visible ? "#ffffff0a" : null });
    },
};

createSketch({
    background: "#141b24",
    plugins: [ground, world],

    update(_dt, s) {
        const input = s.input;
        const pointer = input.pointer.world;
        s.camera.zoom = Math.min(s.width / (WIDTH + 20), (s.height - 50) / (HEIGHT + 20));
        s.camera.y = 20 / s.camera.zoom;

        if (input.justPressed("f")) {
            field.visible = !field.visible;
        }

        if (input.justPressed("h")) {
            heat = !heat;
            field.options.heat = heat;
            field.visible ||= heat;
        }

        if (input.justPressed("Mouse0")) {
            const cell = cellAt(pointer);
            press = {
                x: pointer.x,
                y: pointer.y,
                cell,
                drag: false,
                cost: grid.blocked(cell.column, cell.row) ? 1 : Infinity,
            };
        }

        if (press && input.isDown("Mouse0")) {
            const moved = Math.hypot(pointer.x - press.x, pointer.y - press.y) * s.camera.zoom;
            press.drag ||= moved > 6;

            if (press.drag) {
                const cell = cellAt(pointer);
                paint(press.cell, cell, press.cost);
                press.cell = cell;
            }
        }

        if (press && input.justReleased("Mouse0")) {
            if (!press.drag) {
                goal = { x: pointer.x, y: pointer.y };
                pathfinding.moveGroup(units, goal);
            }

            press = null;
        }
    },

    draw(g) {
        g.noFill().stroke("#ffffff").strokeWeight(1.5).circle(goal.x, goal.y, 10);
    },

    drawHud(g) {
        let arrived = 0;

        for (const unit of units) {
            if (pathfinding.status(unit) === "arrived") {
                arrived++;
            }
        }

        g.noStroke().fill("#00000080").rect(8, 8, 520, 44, 6);
        g.fill("#f1faee").textSize(13).textFont("monospace").textAlign("left", "top");
        g.text(`${COUNT} units · ${arrived} arrived · one flow field for all of them`, 16, 14);
        g.fill("#a8b8c8").text("click: go there · drag: walls · F: field · H: heat map", 16, 32);
    },
});
