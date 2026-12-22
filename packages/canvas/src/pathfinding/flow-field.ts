/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import { BinaryHeap } from "./binary-heap";
import type { NavGrid } from "./nav-grid";

/**
 * Anything that gives a direction at every point of the world: a {@link FlowField}, a field of noise of your own.
 * `followField` of `@noxfly/canvas/steering` follows one.
 */
export interface VectorField {
    /** Writes the direction at (x, y) into `out` and returns it. */
    sample(x: number, y: number, out: Vec2Like): Vec2Like;
}

/** Settings of a {@link FlowField}. */
export interface FlowFieldOptions {
    /** Size of the agents: cells with less room are left out, as walls. Default 0. */
    radius?: number;
    /** Stops beyond this cost: farther cells stay out of reach. Default `Infinity`. */
    maxCost?: number;
}

/** Settings of {@link FlowField.update}. */
export interface FlowFieldUpdateOptions {
    /** Cells worked at most by this call. Default `Infinity`: the whole field at once. */
    budget?: number;
}

/** The four sides of a cell, in columns and rows (rows run down the screen). */
const SIDE_COLUMNS = [1, -1, 0, 0, 1, -1, 1, -1];
const SIDE_ROWS = [0, 0, 1, -1, 1, 1, -1, -1];

/** Where a field is in its computation. */
const Stage = { Idle: 0, Costs: 1, Directions: 2, Escapes: 3 } as const;

type Stage = (typeof Stage)[keyof typeof Stage];

/**
 * The way to the nearest of several targets from every cell of a {@link NavGrid}, for a crowd: a thousand agents read
 * it instead of searching a thousand paths. The cost of every cell to its nearest target grows from all the targets
 * at once as a front (the fast marching method: the eikonal equation over the costs of the grid), so it measures the
 * way as straight as the walls allow, not in steps of eight directions; the direction of a cell is the slope of
 * these costs, downhill. Agents head straight for the target, or for the corner they must round, instead of crowding
 * onto the lines of a grid. `sample` blends the directions of the four nearest cells: agents turn smoothly.
 *
 * The field is computed by {@link FlowField.update}, all at once or a `budget` of cells per call: meanwhile, the last
 * finished field is the one read. A grid that changed ({@link NavGrid.version}) or new targets start it again at the
 * next `update`.
 * ```
 * const flow = flowField(grid, [goal]);
 * flow.sample(x, y, out); // unit direction; (0, 0) at the goal and out of reach
 * flow.distance(x, y);    // cost to the nearest target
 * ```
 */
export class FlowField implements VectorField {
    public readonly grid: NavGrid;
    public readonly options: Readonly<FlowFieldOptions>;
    #targets: Vec2[];
    /** The finished field: the cost of every cell, then two numbers of direction per cell. */
    #costs: Float64Array | null = null;
    #directions: Float32Array | null = null;
    #farthest = 0;
    /** The grid version the finished field was computed from. */
    #version = -1;
    #dirty = true;
    #stage: Stage = Stage.Idle;
    /** The field being computed: its costs, the cells whose cost is final, the front, its directions. */
    #times: Float64Array | null = null;
    #frozen: Uint8Array | null = null;
    #heap: BinaryHeap | null = null;
    #work: Float32Array | null = null;
    /** The next cell whose direction to write, the grid version the work started from. */
    #cursor = 0;
    #workVersion = -1;
    #workFarthest = 0;
    /** The walls whose way out is written (1), and the queue of those whose neighbours are still to see. */
    #marks: Uint8Array | null = null;
    #queue: Int32Array | null = null;
    #head = 0;
    #tail = 0;
    readonly #radius: number;
    readonly #maxCost: number;
    /** World center of the cell (0, 0), and the world step from one row to the next (negative when Y is up). */
    readonly #x0: number;
    readonly #y0: number;
    readonly #rowStep: number;
    /** The unit way out of a wall reached by each step, in world units. */
    readonly #escapeX = new Float64Array(8);
    readonly #escapeY = new Float64Array(8);

    public constructor(grid: NavGrid, targets: readonly Vec2Like[], options: FlowFieldOptions = {}) {
        this.grid = grid;
        this.options = options;
        this.#targets = targets.map((target: Vec2Like): Vec2 => new Vec2(target.x, target.y));
        this.#radius = options.radius ?? 0;
        this.#maxCost = options.maxCost ?? Number.POSITIVE_INFINITY;
        const first = grid.cellToWorld(0, 0);
        const below = grid.cellToWorld(0, 1);
        this.#x0 = first.x;
        this.#y0 = first.y;
        this.#rowStep = below.y - first.y;

        for (let step = 0; step < 8; step++) {
            const dx = -(SIDE_COLUMNS[step] as number) * grid.cellWidth;
            const dy = -(SIDE_ROWS[step] as number) * this.#rowStep;
            const length = Math.hypot(dx, dy);
            this.#escapeX[step] = dx / length;
            this.#escapeY[step] = dy / length;
        }
    }

    /** The targets, in world units. */
    public get targets(): readonly Vec2[] {
        return this.#targets;
    }

    /** True once a field has been finished: `sample` and `distance` read it. */
    public get ready(): boolean {
        return this.#costs !== null;
    }

    /** True when the field read is finished and up to date with the grid and the targets: `update` has nothing to do. */
    public get current(): boolean {
        return this.#stage === Stage.Idle && !this.#dirty && this.#version === this.grid.version;
    }

    /** True while a computation is under way (the previous field is read meanwhile). */
    public get computing(): boolean {
        return this.#stage !== Stage.Idle;
    }

    /** The grid version the field read was computed from (-1 before the first one). */
    public get version(): number {
        return this.#version;
    }

    /** The cost of every cell to its nearest target (`Infinity`: out of reach), `null` before the first field. */
    public get costs(): Readonly<Float64Array> | null {
        return this.#costs;
    }

    /**
     * Two numbers per cell, x then y: the unit direction downhill, (0, 0) at a target or out of reach; in a wall, the
     * shortest way out of it.
     */
    public get directions(): Readonly<Float32Array> | null {
        return this.#directions;
    }

    /** The highest cost of a cell in reach (0 before the first field). */
    public get farthest(): number {
        return this.#farthest;
    }

    /** New targets: the field is computed again at the next {@link FlowField.update}. */
    public setTargets(targets: readonly Vec2Like[]): this {
        this.#targets = targets.map((target: Vec2Like): Vec2 => new Vec2(target.x, target.y));
        this.#dirty = true;
        return this;
    }

    /**
     * Works on the field: starts it again when the grid or the targets changed, then goes on for at most `budget`
     * cells (a cell counts once for its cost, once for its direction). Returns how many cells it worked, 0 when the
     * field was already current. The field read changes only once a computation is finished.
     */
    public update(options: FlowFieldUpdateOptions = {}): number {
        const budget = options.budget ?? Number.POSITIVE_INFINITY;
        const grid = this.grid;
        const from = this.#stage === Stage.Idle ? this.#version : this.#workVersion;
        const stale = this.#dirty || from !== grid.version;

        if (stale) {
            this.#begin();
        } else if (this.#stage === Stage.Idle) {
            return 0;
        }

        let worked = 0;

        if (this.#stage === Stage.Costs) {
            worked += this.#march(budget);

            if ((this.#heap as BinaryHeap).size === 0) {
                this.#stage = Stage.Directions;
                this.#cursor = 0;
            }
        }

        if (this.#stage === Stage.Directions && worked < budget) {
            worked += this.#writeDirections(budget - worked);

            if (this.#cursor >= grid.nodeCount) {
                this.#stage = Stage.Escapes;
            }
        }

        if (this.#stage === Stage.Escapes && worked < budget) {
            worked += this.#writeEscapes(budget - worked);

            if (this.#head >= this.#tail) {
                this.#finish();
            }
        }

        return worked;
    }

    /**
     * The direction to follow at a world point: a unit vector blended from the four nearest cells, (0, 0) in a target
     * cell, out of reach, outside the grid or before the first field. In a blocked cell (an agent pushed into a wall),
     * the shortest way out of the wall.
     */
    public sample(x: number, y: number, out: Vec2Like): Vec2Like {
        out.x = 0;
        out.y = 0;
        const costs = this.#costs;
        const directions = this.#directions;

        if (!costs || !directions) {
            return out;
        }

        const grid = this.grid;
        const own = grid.nodeAt(x, y);

        if (own < 0) {
            return out;
        }

        const ownCost = costs[own] as number;

        if (ownCost === 0) {
            return out;
        }

        if (ownCost === Number.POSITIVE_INFINITY) {
            // out of reach: nothing; in a wall (an agent pushed into it): its way out, the shortest one
            if (!grid.passable(own, this.#radius)) {
                out.x = directions[own * 2] as number;
                out.y = directions[own * 2 + 1] as number;
            }

            return out;
        }

        const u = (x - this.#x0) / grid.cellWidth;
        const v = (y - this.#y0) / this.#rowStep;
        const column0 = Math.floor(u);
        const row0 = Math.floor(v);
        const fu = u - column0;
        const fv = v - row0;
        // the four cells whose centers surround the point, in the order (0, 0), (1, 0), (0, 1), (1, 1)
        const cells = BLEND_CELLS;

        for (let k = 0; k < 4; k++) {
            const node = grid.index(column0 + (k & 1), row0 + (k >> 1));
            const usable = node >= 0 && (costs[node] as number) !== Number.POSITIVE_INFINITY;
            cells[k] = usable ? node : -1;
        }

        const columns = grid.columns;
        const ownColumn = own % columns;
        const ownRow = (own - ownColumn) / columns;
        const ownSlot = ownColumn - column0 + 2 * (ownRow - row0);

        // the cell diagonal to the point's own is blended only when no wall stands between them (no corner cut)
        if (cells[ownSlot ^ 1] === -1 || cells[ownSlot ^ 2] === -1) {
            cells[3 - ownSlot] = -1;
        }

        let sumX = 0;
        let sumY = 0;

        for (let k = 0; k < 4; k++) {
            const node = cells[k] as number;

            if (node < 0) {
                continue;
            }

            const weightU = (k & 1) === 1 ? fu : 1 - fu;
            const weightV = k >> 1 === 1 ? fv : 1 - fv;
            const weight = weightU * weightV;

            if ((costs[node] as number) === 0) {
                // a target cell: toward its center
                const toX = this.#x0 + (column0 + (k & 1)) * grid.cellWidth - x;
                const toY = this.#y0 + (row0 + (k >> 1)) * this.#rowStep - y;
                const length = Math.hypot(toX, toY);

                if (length > 1e-9) {
                    sumX += (weight * toX) / length;
                    sumY += (weight * toY) / length;
                }

                continue;
            }

            sumX += weight * (directions[node * 2] as number);
            sumY += weight * (directions[node * 2 + 1] as number);
        }

        const length = Math.hypot(sumX, sumY);

        if (length < 1e-6) {
            // directions that cancel out (a ridge between two ways round): the cell's own
            out.x = directions[own * 2] as number;
            out.y = directions[own * 2 + 1] as number;
            return out;
        }

        out.x = sumX / length;
        out.y = sumY / length;
        this.#slide(x, y, ownColumn, ownRow, out);
        return out;
    }

    /** The cost from a world point to its nearest target: `Infinity` out of reach, outside the grid or before the first field. */
    public distance(x: number, y: number): number {
        const node = this.grid.nodeAt(x, y);

        if (node < 0 || !this.#costs) {
            return Number.POSITIVE_INFINITY;
        }

        return this.#costs[node] as number;
    }

    // ── sampling ─────────────────────────────────────────────────────────

    /**
     * Fades the part of a blended direction that leads to a wall beside the point's own cell, the more the nearer
     * that side: an agent that follows the field slides along a wall instead of walking into it. Toward a wall at a
     * corner only, the point leaves by the side it reaches first, never through the corner.
     */
    #slide(x: number, y: number, column: number, row: number, out: Vec2Like): void {
        const grid = this.grid;
        const halfWidth = grid.cellWidth / 2;
        const halfHeight = grid.cellHeight / 2;
        const centerX = this.#x0 + column * grid.cellWidth;
        const centerY = this.#y0 + row * this.#rowStep;
        const directions = this.#directions as Float32Array;
        const own = grid.index(column, row);
        const sideX = Math.sign(out.x);
        const sideY = Math.sign(out.y);
        // a step of +y in the world is a row up when the rows run against it
        const rowSide = sideY * Math.sign(this.#rowStep);
        // how far the point is from the edge it heads to, from 1 (the center) to 0 (the edge)
        const roomX = Math.min(1, Math.max(0, (halfWidth - (x - centerX) * sideX) / halfWidth));
        const roomY = Math.min(1, Math.max(0, (halfHeight - (y - centerY) * sideY) / halfHeight));

        if (sideX !== 0 && !this.#open(column + sideX, row)) {
            out.x *= roomX;
        }

        if (sideY !== 0 && !this.#open(column, row + rowSide)) {
            out.y *= roomY;
        }

        if (out.x !== 0 && out.y !== 0 && !this.#open(column + sideX, row + rowSide)) {
            // the side reached first is crossed first; the other may only cover half its room meanwhile
            const gapX = roomX * halfWidth;
            const gapY = roomY * halfHeight;
            const speedX = Math.abs(out.x);
            const speedY = Math.abs(out.y);

            if (gapX * speedY <= gapY * speedX) {
                const most = (speedX * gapY) / (2 * Math.max(gapX, 1e-9));
                out.y = sideY * Math.min(speedY, most);
            } else {
                const most = (speedY * gapX) / (2 * Math.max(gapY, 1e-9));
                out.x = sideX * Math.min(speedX, most);
            }
        }

        const length = Math.hypot(out.x, out.y);

        if (length < 1e-6) {
            out.x = directions[own * 2] as number;
            out.y = directions[own * 2 + 1] as number;
            return;
        }

        out.x /= length;
        out.y /= length;
    }

    /** True when an agent can stand on the cell. */
    #open(column: number, row: number): boolean {
        const node = this.grid.index(column, row);
        return node >= 0 && this.grid.passable(node, this.#radius);
    }

    // ── the computation ──────────────────────────────────────────────────

    #begin(): void {
        const grid = this.grid;
        const size = grid.nodeCount;

        if (!this.#heap) {
            this.#heap = new BinaryHeap(Math.min(size, 1024));
            this.#times = new Float64Array(size);
            this.#frozen = new Uint8Array(size);
            this.#work = new Float32Array(size * 2);
            this.#marks = new Uint8Array(size);
            this.#queue = new Int32Array(size);
        }

        const times = this.#times as Float64Array;
        const heap = this.#heap;
        times.fill(Number.POSITIVE_INFINITY);
        (this.#frozen as Uint8Array).fill(0);
        (this.#marks as Uint8Array).fill(0);
        heap.clear();
        this.#head = 0;
        this.#tail = 0;
        this.#dirty = false;
        this.#workVersion = grid.version;
        this.#workFarthest = 0;
        this.#stage = Stage.Costs;

        for (const target of this.#targets) {
            const node = grid.nodeAt(target.x, target.y);

            if (node >= 0 && times[node] !== 0 && grid.passable(node, this.#radius)) {
                times[node] = 0;
                heap.push(node, 0, 0);
            }
        }

        for (const target of this.#targets) {
            this.#seedCorners(grid.nodeAt(target.x, target.y));
        }
    }

    /**
     * The cells diagonal to a target get their straight cost: the front from a single cell crosses them too slowly
     * (the method measures well only away from the targets), and an agent there would seem farther than it is.
     */
    #seedCorners(target: number): void {
        const grid = this.grid;
        const times = this.#times as Float64Array;

        if (target < 0 || times[target] !== 0) {
            return;
        }

        const columns = grid.columns;
        const column = target % columns;
        const row = (target - column) / columns;
        const diagonal = Math.hypot(grid.cellWidth, grid.cellHeight);

        for (let step = 4; step < 8; step++) {
            const c = column + (SIDE_COLUMNS[step] as number);
            const r = row + (SIDE_ROWS[step] as number);

            if (!this.#open(c, r) || !this.#open(c, row) || !this.#open(column, r)) {
                continue;
            }

            const next = r * columns + c;
            const time = diagonal * grid.nodeCost(next);
            const across = grid.cellWidth * grid.nodeCost(grid.index(c, row));
            const down = grid.cellHeight * grid.nodeCost(grid.index(column, r));

            // only below its front cost, and above a side, so that it still leads downhill along an axis
            if (time < (times[next] as number) && time > Math.min(across, down)) {
                times[next] = time;
                (this.#heap as BinaryHeap).push(next, time, 0);
            }
        }
    }

    /**
     * The fast marching method: the cell of the front with the lowest cost becomes final, and its four sides get a
     * cost from their neighbours (at most `budget` cells made final). Returns how many it made final.
     */
    #march(budget: number): number {
        const grid = this.grid;
        const times = this.#times as Float64Array;
        const frozen = this.#frozen as Uint8Array;
        const heap = this.#heap as BinaryHeap;
        const columns = grid.columns;
        const rows = grid.rows;
        let settled = 0;

        while (heap.size > 0 && settled < budget) {
            const node = heap.pop();

            if (frozen[node] === 1) {
                continue;
            }

            frozen[node] = 1;
            settled++;

            const time = times[node] as number;

            if (time > this.#maxCost) {
                times[node] = Number.POSITIVE_INFINITY;
                continue;
            }

            if (time > this.#workFarthest) {
                this.#workFarthest = time;
            }

            const column = node % columns;
            const row = (node - column) / columns;

            if (column < columns - 1) {
                this.#relax(node + 1, column + 1, row);
            }

            if (column > 0) {
                this.#relax(node - 1, column - 1, row);
            }

            if (row < rows - 1) {
                this.#relax(node + columns, column, row + 1);
            }

            if (row > 0) {
                this.#relax(node - columns, column, row - 1);
            }
        }

        return settled;
    }

    /** A side of the cell just made final: its cost again, lowered if the front now reaches it sooner. */
    #relax(node: number, column: number, row: number): void {
        const times = this.#times as Float64Array;

        if ((this.#frozen as Uint8Array)[node] === 1 || !this.grid.passable(node, this.#radius)) {
            return;
        }

        const reached = this.#solve(node, column, row);

        if (reached < (times[node] as number)) {
            times[node] = reached;
            (this.#heap as BinaryHeap).push(node, reached, 0);
        }
    }

    /**
     * The cost of a cell from its neighbours: the front that reaches it from the cheaper side along each axis,
     * crossing the cell at its cost per unit of length (the upwind solution of the eikonal equation). A neighbour not
     * final yet only counts above its final cost: the cell is solved again once that neighbour is final.
     */
    #solve(node: number, column: number, row: number): number {
        const grid = this.grid;
        const times = this.#times as Float64Array;
        const columns = grid.columns;
        const left = column > 0 ? (times[node - 1] as number) : Number.POSITIVE_INFINITY;
        const right = column < columns - 1 ? (times[node + 1] as number) : Number.POSITIVE_INFINITY;
        const up = row > 0 ? (times[node - columns] as number) : Number.POSITIVE_INFINITY;
        const down = row < grid.rows - 1 ? (times[node + columns] as number) : Number.POSITIVE_INFINITY;
        const a = Math.min(left, right);
        const b = Math.min(up, down);
        const slowness = grid.nodeCost(node);
        const across = grid.cellWidth * slowness;
        const along = grid.cellHeight * slowness;
        const fromA = a + across;
        const fromB = b + along;
        const oneSide = Math.min(fromA, fromB);

        // the front comes from one side only when the other is out of reach or too far behind
        if (fromA <= b || fromB <= a) {
            return oneSide;
        }

        // (t - a)² / across² + (t - b)² / along² = 1, the larger root
        const wa = 1 / (across * across);
        const wb = 1 / (along * along);
        const sum = wa + wb;
        const half = a * wa + b * wb;
        const room = half * half - sum * (a * a * wa + b * b * wb - 1);

        if (room < 0) {
            return oneSide;
        }

        return (half + Math.sqrt(room)) / sum;
    }

    /**
     * Writes the direction of at most `budget` cells: downhill on the costs, along each axis from the cheaper side
     * (never toward a wall or a cell out of reach). A wall beside a cell in reach gets the way out toward it, and
     * waits in the queue of the ways out.
     */
    #writeDirections(budget: number): number {
        const grid = this.grid;
        const times = this.#times as Float64Array;
        const work = this.#work as Float32Array;
        const marks = this.#marks as Uint8Array;
        const columns = grid.columns;
        const lastColumn = columns - 1;
        const lastRow = grid.rows - 1;
        const end = Math.min(grid.nodeCount, this.#cursor + budget);
        const start = this.#cursor;
        const inverseWidth = 1 / grid.cellWidth;
        // the world y of one row down, per unit of cost
        const inverseHeight = Math.sign(this.#rowStep) / grid.cellHeight;
        let column = start % columns;
        let row = (start - column) / columns;

        for (let node = start; node < end; node++) {
            const time = times[node] as number;

            if (time === Number.POSITIVE_INFINITY) {
                if (marks[node] === 0) {
                    work[node * 2] = 0;
                    work[node * 2 + 1] = 0;
                }
            } else {
                // the cost of the four sides (Infinity: a wall, out of reach, outside); a wall beside gets its way out
                const right = column < lastColumn ? (times[node + 1] as number) : Number.POSITIVE_INFINITY;
                const left = column > 0 ? (times[node - 1] as number) : Number.POSITIVE_INFINITY;
                const below = row < lastRow ? (times[node + columns] as number) : Number.POSITIVE_INFINITY;
                const above = row > 0 ? (times[node - columns] as number) : Number.POSITIVE_INFINITY;

                if (right === Number.POSITIVE_INFINITY && column < lastColumn) {
                    this.#seedEscape(node + 1, 0);
                }

                if (left === Number.POSITIVE_INFINITY && column > 0) {
                    this.#seedEscape(node - 1, 1);
                }

                if (below === Number.POSITIVE_INFINITY && row < lastRow) {
                    this.#seedEscape(node + columns, 2);
                }

                if (above === Number.POSITIVE_INFINITY && row > 0) {
                    this.#seedEscape(node - columns, 3);
                }

                const slopeX = downhill(time, right, left) * inverseWidth;
                const slopeY = downhill(time, below, above) * inverseHeight;
                const length = Math.sqrt(slopeX * slopeX + slopeY * slopeY);
                work[node * 2] = length > 0 ? slopeX / length : 0;
                work[node * 2 + 1] = length > 0 ? slopeY / length : 0;
            }

            column++;

            if (column === columns) {
                column = 0;
                row++;
            }
        }

        this.#cursor = end;
        return end - start;
    }

    /** A wall reached by `step` from a cell in reach: its way out is back across that side. */
    #seedEscape(wall: number, step: number): void {
        const marks = this.#marks as Uint8Array;

        if (marks[wall] === 1 || this.grid.passable(wall, this.#radius)) {
            return;
        }

        this.#escape(wall, step);
    }

    /** Writes the way out of a wall: back across `step`, the one that reached it. */
    #escape(wall: number, step: number): void {
        const work = this.#work as Float32Array;
        const marks = this.#marks as Uint8Array;
        marks[wall] = 1;
        work[wall * 2] = this.#escapeX[step] as number;
        work[wall * 2 + 1] = this.#escapeY[step] as number;
        (this.#queue as Int32Array)[this.#tail] = wall;
        this.#tail++;
    }

    /**
     * Spreads the ways out of the walls inward, cell by cell from the walls beside the cells in reach (at most
     * `budget` of them): an agent pushed deep into a wall is led back out the shortest way.
     */
    #writeEscapes(budget: number): number {
        const grid = this.grid;
        const marks = this.#marks as Uint8Array;
        const queue = this.#queue as Int32Array;
        const columns = grid.columns;
        const rows = grid.rows;
        let worked = 0;

        while (this.#head < this.#tail && worked < budget) {
            const wall = queue[this.#head] as number;
            this.#head++;
            worked++;
            const column = wall % columns;
            const row = (wall - column) / columns;

            for (let step = 0; step < 8; step++) {
                const c = column + (SIDE_COLUMNS[step] as number);
                const r = row + (SIDE_ROWS[step] as number);

                if (c < 0 || r < 0 || c >= columns || r >= rows) {
                    continue;
                }

                const next = r * columns + c;

                if (marks[next] === 0 && !grid.passable(next, this.#radius)) {
                    this.#escape(next, step);
                }
            }
        }

        return worked;
    }

    /** The field worked on becomes the one read; the old arrays are kept for the next computation. */
    #finish(): void {
        const costs = this.#times as Float64Array;
        const directions = this.#work as Float32Array;
        this.#times = this.#costs ?? new Float64Array(costs.length);
        this.#work = this.#directions ?? new Float32Array(directions.length);
        this.#costs = costs;
        this.#directions = directions;
        this.#farthest = this.#workFarthest;
        this.#version = this.#workVersion;
        this.#stage = Stage.Idle;
    }
}

/** The cells blended by `sample`, reused. */
const BLEND_CELLS = new Int32Array(4);

/**
 * How much the cost drops across a cell along one axis, toward the cheaper of its two sides (signed: + toward the
 * first side, - toward the second), 0 when neither is cheaper than the cell.
 */
function downhill(time: number, first: number, second: number): number {
    const lowest = Math.min(first, second);

    if (!(lowest < time)) {
        return 0;
    }

    const drop = time - lowest;
    return first <= second ? drop : -drop;
}

/**
 * A {@link FlowField} toward the nearest of `targets` (world points) over `grid`, computed at once. For a field
 * spread over steps, make a `new FlowField(grid, targets)` and call its `update({ budget })` at every step.
 * ```
 * const flow = flowField(grid, [exitA, exitB]);
 * agent.velocity.copy(flow.sample(agent.x, agent.y, dir)).scale(speed);
 * ```
 */
export function flowField(grid: NavGrid, targets: readonly Vec2Like[], options: FlowFieldOptions = {}): FlowField {
    const field = new FlowField(grid, targets, options);
    field.update();
    return field;
}
