/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// @vitest-environment node

import { Random } from "@noxfly/canvas";
import { distanceField, FlowField, findPath, NavGrid } from "@noxfly/canvas/pathfinding";
import { test } from "vitest";
import { measure } from "./measure";

const SIZE = 256;

/** 256 × 256 cells, 30 % of them walls, the two corners kept free. */
function randomWalls(seed: number): NavGrid {
    const random = new Random(seed);
    const grid = new NavGrid({ columns: SIZE, rows: SIZE, cellSize: 1 });

    for (let row = 0; row < SIZE; row++) {
        for (let column = 0; column < SIZE; column++) {
            if (random.float() < 0.3) {
                grid.setCost(column, row, Number.POSITIVE_INFINITY);
            }
        }
    }

    grid.setCost(0, 0, 1).setCost(SIZE - 1, SIZE - 1, 1);
    return grid;
}

/** The first of these grids (seeded) where the corners are joined: the reference of the design (< 5 ms). */
function mazeOfWalls(): NavGrid {
    let seed = 2026;
    let grid = randomWalls(seed);

    while (!findPath(grid, grid.cellToWorld(0, 0), grid.cellToWorld(SIZE - 1, SIZE - 1))) {
        seed++;
        grid = randomWalls(seed);
    }

    return grid;
}

/** A\* from one corner to the other, eight neighbours. */
test("astar-256", async ({ bench }) => {
    const grid = mazeOfWalls();
    const from = grid.cellToWorld(0, 0);
    const to = grid.cellToWorld(SIZE - 1, SIZE - 1);

    await measure(bench, "astar-256", () => {
        findPath(grid, from, to);
    });
});

/** The same with smoothing and an agent of half a cell (clearance computed once, then kept). */
test("astar-256-smooth-radius", async ({ bench }) => {
    const grid = mazeOfWalls();
    const from = grid.cellToWorld(0, 0);
    const to = grid.cellToWorld(SIZE - 1, SIZE - 1);

    await measure(bench, "astar-256-smooth-radius", () => {
        findPath(grid, from, to, { smooth: true, radius: 0.4 });
    });
});

/** Dijkstra from two targets over the whole grid. */
test("distance-field-256", async ({ bench }) => {
    const grid = mazeOfWalls();
    const targets = [grid.cellToWorld(0, 0), grid.cellToWorld(SIZE - 1, SIZE - 1)];

    await measure(bench, "distance-field-256", () => {
        distanceField(grid, targets);
    });
});

/** The search of `astar-256` by Jump Point Search: the same path, far fewer nodes developed. */
test("jps-256", async ({ bench }) => {
    const grid = mazeOfWalls();
    const from = grid.cellToWorld(0, 0);
    const to = grid.cellToWorld(SIZE - 1, SIZE - 1);

    await measure(bench, "jps-256", () => {
        findPath(grid, from, to, { algorithm: "jps" });
    });
});

/** A flow field over 128 × 128 cells with 30 % of walls, toward the center, computed again whole (design: < 2 ms). */
test("flow-field-128", async ({ bench }) => {
    const random = new Random(2026);
    const grid = new NavGrid({ columns: 128, rows: 128, cellSize: 1 });

    for (let row = 0; row < 128; row++) {
        for (let column = 0; column < 128; column++) {
            if (random.float() < 0.3) {
                grid.setCost(column, row, Number.POSITIVE_INFINITY);
            }
        }
    }

    grid.setCost(64, 64, 1);
    const targets = [grid.cellToWorld(64, 64)];
    // the arrays of a field are kept from one computation to the next, as in createPathfinding
    const field = new FlowField(grid, targets);

    await measure(bench, "flow-field-128", () => {
        field.setTargets(targets);
        field.update();
    });
});
