/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { NavGrid } from "./nav-grid";
import type { NeighborQuery, SearchSpace } from "./search-space";

/** The common cost of the free cells of each grid, for the version it was read at. */
const uniformCosts = new WeakMap<NavGrid, { version: number; cost: number }>();

/** The cost every free cell of the grid has, `NaN` when they differ. Read again only after a change. */
export function uniformCost(grid: NavGrid): number {
    const known = uniformCosts.get(grid);

    if (known && known.version === grid.version) {
        return known.cost;
    }

    const costs = grid.costs;
    let cost = 0;

    for (let i = 0; i < costs.length; i++) {
        const value = costs[i] as number;

        if (value === Number.POSITIVE_INFINITY || value === cost) {
            continue;
        }

        if (cost !== 0) {
            cost = Number.NaN;
            break;
        }

        cost = value;
    }

    // a grid of walls only: any cost does, no path goes through it
    if (cost === 0) {
        cost = 1;
    }

    uniformCosts.set(grid, { version: grid.version, cost });
    return cost;
}

/**
 * Jump Point Search (Harabor and Grastien) on a {@link NavGrid} whose free cells all cost the same, with eight
 * neighbours and no corner cut: from a node, the search runs along each useful direction and stops only where a wall
 * ends beside the line (a "forced" neighbour), at the goal, or, along a diagonal, where a straight run from the cell
 * finds such a point. The cells in between are never put in the open list: the same shortest path, far fewer nodes
 * developed on open ground. The node of a jump is its cell; its parent is the jump point it was reached from.
 */
export class JumpPoints {
    readonly #grid: NavGrid;
    readonly #costs: Readonly<Float32Array>;
    readonly #columns: number;
    readonly #rows: number;
    readonly #radius: number;
    readonly #goal: number;
    /** The cost of one step along a row, along a column, along a diagonal: length times the cost of a cell. */
    readonly #across: number;
    readonly #down: number;
    readonly #diagonal: number;

    public constructor(grid: NavGrid, radius: number, cost: number, goal: number) {
        this.#grid = grid;
        this.#costs = grid.costs;
        this.#columns = grid.columns;
        this.#rows = grid.rows;
        this.#radius = radius;
        this.#goal = goal;
        this.#across = grid.cellWidth * cost;
        this.#down = grid.cellHeight * cost;
        this.#diagonal = Math.hypot(grid.cellWidth, grid.cellHeight) * cost;
    }

    /**
     * Writes the jump points reached from `node` in `nodes`, the cost of each jump in `costs`, and returns how many
     * there are (eight at most). `parent` is the jump point `node` was reached from, -1 for the start.
     */
    public successors(node: number, parent: number, nodes: Int32Array, costs: Float64Array): number {
        const columns = this.#columns;
        const column = node % columns;
        const row = (node - column) / columns;
        let count = 0;

        if (parent < 0) {
            for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                    if (dc !== 0 || dr !== 0) {
                        count = this.#add(column, row, dc, dr, nodes, costs, count);
                    }
                }
            }

            return count;
        }

        const parentColumn = parent % columns;
        const dc = Math.sign(column - parentColumn);
        const dr = Math.sign(row - (parent - parentColumn) / columns);

        // no corner is cut, so a diagonal move forces nothing: on along both sides and the diagonal
        if (dc !== 0 && dr !== 0) {
            count = this.#add(column, row, dc, 0, nodes, costs, count);
            count = this.#add(column, row, 0, dr, nodes, costs, count);
            return this.#add(column, row, dc, dr, nodes, costs, count);
        }

        count = this.#add(column, row, dc, dr, nodes, costs, count);

        // a side is worth turning to only when the cell behind it is a wall: otherwise a diagonal got there first
        for (let side = -1; side <= 1; side += 2) {
            if (this.#forced(column, row, dc, dr, side)) {
                count = this.#add(column, row, dr === 0 ? 0 : side, dc === 0 ? 0 : side, nodes, costs, count);
                count = this.#add(column, row, dr === 0 ? dc : side, dc === 0 ? dr : side, nodes, costs, count);
            }
        }

        return count;
    }

    /** True when the cell can be stood on: inside the grid, not a wall, with room enough for the radius. */
    #free(column: number, row: number): boolean {
        if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) {
            return false;
        }

        const index = row * this.#columns + column;

        if ((this.#costs[index] as number) === Number.POSITIVE_INFINITY) {
            return false;
        }

        return this.#radius <= 0 || this.#grid.passable(index, this.#radius);
    }

    /**
     * Moving straight by (dc, dr) into (column, row): true when the cell on `side` (-1 or 1, across the move) is free
     * while the one behind it is a wall, so that only this cell leads there by the shortest way.
     */
    #forced(column: number, row: number, dc: number, dr: number, side: number): boolean {
        if (dr === 0) {
            return this.#free(column, row + side) && !this.#free(column - dc, row + side);
        }

        return this.#free(column + side, row) && !this.#free(column + side, row - dr);
    }

    /** Jumps from (column, row) toward (dc, dr) and writes the jump point found, if any. */
    #add(
        column: number,
        row: number,
        dc: number,
        dr: number,
        nodes: Int32Array,
        costs: Float64Array,
        count: number,
    ): number {
        const diagonal = dc !== 0 && dr !== 0;
        const found = diagonal ? this.#jumpDiagonal(column, row, dc, dr) : this.#jumpStraight(column, row, dc, dr);

        if (found < 0) {
            return count;
        }

        const foundColumn = found % this.#columns;
        const steps = Math.max(Math.abs(foundColumn - column), Math.abs((found - foundColumn) / this.#columns - row));
        let step = this.#diagonal;

        if (!diagonal) {
            step = dc === 0 ? this.#down : this.#across;
        }

        nodes[count] = found;
        costs[count] = steps * step;
        return count + 1;
    }

    /** The first jump point along a row or a column from (column, row), not counting it; -1 at a wall. */
    #jumpStraight(column: number, row: number, dc: number, dr: number): number {
        let c = column;
        let r = row;

        for (;;) {
            c += dc;
            r += dr;

            if (!this.#free(c, r)) {
                return -1;
            }

            const index = r * this.#columns + c;

            if (index === this.#goal || this.#forced(c, r, dc, dr, -1) || this.#forced(c, r, dc, dr, 1)) {
                return index;
            }
        }
    }

    /**
     * The first jump point along a diagonal from (column, row), not counting it; -1 at a wall or a corner. A cell of
     * the diagonal is one when a straight run from it, along either side of the move, finds a jump point.
     */
    #jumpDiagonal(column: number, row: number, dc: number, dr: number): number {
        let c = column;
        let r = row;

        for (;;) {
            // never through a corner: both cells beside the step must be free
            if (!this.#free(c + dc, r) || !this.#free(c, r + dr)) {
                return -1;
            }

            c += dc;
            r += dr;

            if (!this.#free(c, r)) {
                return -1;
            }

            const index = r * this.#columns + c;

            if (index === this.#goal || this.#jumpStraight(c, r, dc, 0) >= 0 || this.#jumpStraight(c, r, 0, dr) >= 0) {
                return index;
            }
        }
    }
}

/**
 * The jumps of a search asked for with `algorithm: "jps"`, or `null` when it must stay an A\*: a space that is not a
 * {@link NavGrid}, four neighbours, `nearest` (the nearest cell may lie between two jump points), or free cells that
 * do not all cost the same.
 */
export function jumpPointsFor(
    space: SearchSpace,
    query: NeighborQuery,
    nearest: boolean,
    goal: number,
): JumpPoints | null {
    if (!(space instanceof NavGrid) || !query.diagonal || nearest) {
        return null;
    }

    const cost = uniformCost(space);

    if (Number.isNaN(cost)) {
        return null;
    }

    return new JumpPoints(space, query.radius, cost, goal);
}

/** The cells of a path given by its jump points: every cell of the straight or diagonal runs between them. */
export function cellsBetweenJumps(jumps: Int32Array, columns: number): Int32Array {
    let count = Math.min(1, jumps.length);

    for (let i = 1; i < jumps.length; i++) {
        count += runLength(jumps[i - 1] as number, jumps[i] as number, columns);
    }

    const cells = new Int32Array(count);
    let k = 0;

    if (jumps.length > 0) {
        cells[0] = jumps[0] as number;
        k = 1;
    }

    for (let i = 1; i < jumps.length; i++) {
        const from = jumps[i - 1] as number;
        const to = jumps[i] as number;
        const fromColumn = from % columns;
        const toColumn = to % columns;
        const dc = Math.sign(toColumn - fromColumn);
        const dr = Math.sign((to - toColumn) / columns - (from - fromColumn) / columns);
        const step = dr * columns + dc;
        const steps = runLength(from, to, columns);

        for (let s = 1; s <= steps; s++) {
            cells[k] = from + s * step;
            k++;
        }
    }

    return cells;
}

/** How many cells a straight or diagonal run from `from` to `to` enters. */
function runLength(from: number, to: number, columns: number): number {
    const fromColumn = from % columns;
    const toColumn = to % columns;
    const rows = Math.abs((to - toColumn) / columns - (from - fromColumn) / columns);
    return Math.max(Math.abs(toColumn - fromColumn), rows);
}
