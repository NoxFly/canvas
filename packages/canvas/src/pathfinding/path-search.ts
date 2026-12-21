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
import { cellsBetweenJumps, type JumpPoints, jumpPointsFor } from "./jump-point";
import { smoothPath } from "./path-smoothing";
import type { HeuristicFunction, HeuristicName, NeighborQuery, SearchSpace } from "./search-space";

/** Where a search is: still going, done with a path, or done without one. */
export type PathStatus = "pending" | "found" | "none";

/** How a search goes: A\*, or Jump Point Search (`"jps"`). */
export type PathAlgorithm = "astar" | "jps";

/** Settings of {@link findPath} and {@link PathSearch}. */
export interface PathOptions {
    /** Eight neighbours on a grid; a diagonal never cuts a corner. Default `true`. */
    diagonal?: boolean;
    /** The estimate of the cost left. Default `"octile"` (`"manhattan"` without diagonals); a graph uses the straight line. */
    heuristic?: HeuristicName | HeuristicFunction;
    /** More than 1 explores less, but the path is no longer always the shortest (weighted A\*). Default 1. */
    weight?: number;
    /**
     * Takes out the points a straight line can skip, without crossing a blocked cell nor a cell dearer than the ones of
     * the path it replaces ("string pulling" on a grid). Default `false`: the path goes from cell to cell.
     */
    smooth?: boolean;
    /** Size of the agent: cells with less room around their center are avoided (see `NavGrid.clearance`). Default 0. */
    radius?: number;
    /** When the goal is blocked or out of reach: a path to the reachable cell nearest to it instead of `null`. */
    nearest?: boolean;
    /** Gives up beyond this cost. Default `Infinity`. */
    maxCost?: number;
    /**
     * `"jps"`: Jump Point Search, the same shortest path with far fewer nodes developed on open ground. Only on a
     * {@link NavGrid} whose free cells all cost the same, with diagonals and without `nearest`: otherwise the search is
     * an A\* (see {@link PathSearch.algorithm}). Default `"astar"`.
     */
    algorithm?: PathAlgorithm;
}

/** The working arrays of the searches in one space: a mark of generation spares clearing them between searches. */
export interface Workspace {
    cost: Float64Array;
    parent: Int32Array;
    mark: Uint32Array;
    generation: number;
    heap: BinaryHeap;
    nodes: Int32Array;
    stepCosts: Float64Array;
}

/** @internal */
export function createWorkspace(space: SearchSpace): Workspace {
    const size = space.nodeCount;
    const neighbours = Math.max(1, space.maxNeighbors);
    return {
        cost: new Float64Array(size),
        parent: new Int32Array(size),
        mark: new Uint32Array(size),
        generation: 0,
        heap: new BinaryHeap(Math.min(size, 1024)),
        nodes: new Int32Array(neighbours),
        stepCosts: new Float64Array(neighbours),
    };
}

/** The workspace {@link findPath} keeps for each space: one search at a time, no allocation once warm. */
const shared = new WeakMap<SearchSpace, Workspace>();
/** Handed by `findPath` to the search it makes (searches run one after the other on the main thread). */
let borrowed: Workspace | null = null;

function sharedWorkspace(space: SearchSpace): Workspace {
    let workspace = shared.get(space);
    const fits =
        workspace
        && workspace.cost.length >= space.nodeCount
        && workspace.nodes.length >= Math.max(1, space.maxNeighbors);

    if (!workspace || !fits) {
        workspace = createWorkspace(space);
        shared.set(space, workspace);
    }

    return workspace;
}

/** A point to read positions into, for a heuristic function. */
const scratchA = { x: 0, y: 0 };
const scratchB = { x: 0, y: 0 };

/**
 * An A\* search that can stop and go on: {@link PathSearch.step} develops at most `budget` nodes, so a long search can
 * be spread over several frames, and {@link PathSearch.forEachVisited} shows what it has explored. `findPath` is the
 * same search run to the end.
 * ```
 * const search = new PathSearch(grid, from, to);
 * update() { search.step(200); }      // "pending", then "found" or "none"
 * draw(g) { if (search.path) drawPath(g, search.path); }
 * ```
 */
export class PathSearch {
    public readonly space: SearchSpace;
    public readonly from: Vec2;
    public readonly to: Vec2;
    readonly #workspace: Workspace;
    readonly #query: NeighborQuery;
    readonly #heuristic: HeuristicName | HeuristicFunction;
    readonly #weight: number;
    readonly #maxCost: number;
    readonly #nearest: boolean;
    readonly #smooth: boolean;
    readonly #open: number;
    readonly #closed: number;
    readonly #start: number;
    /** The goal node, or -1 when it cannot be reached (blocked, outside): the search then floods for `nearest`. */
    readonly #goal: number;
    /** The jumps of Jump Point Search, `null` for an A\*. */
    readonly #jumps: JumpPoints | null;
    #status: PathStatus = "pending";
    #expanded = 0;
    #end = -1;
    #best = -1;
    #bestDistance = Number.POSITIVE_INFINITY;
    #path: Vec2[] | null = null;
    #cells: Int32Array | null = null;

    public constructor(space: SearchSpace, from: Vec2Like, to: Vec2Like, options: PathOptions = {}) {
        this.space = space;
        this.from = new Vec2(from.x, from.y);
        this.to = new Vec2(to.x, to.y);
        const diagonal = options.diagonal ?? true;
        this.#query = { diagonal, radius: options.radius ?? 0 };
        this.#heuristic = options.heuristic ?? (diagonal ? "octile" : "manhattan");
        this.#weight = options.weight ?? 1;
        this.#maxCost = options.maxCost ?? Number.POSITIVE_INFINITY;
        this.#nearest = options.nearest ?? false;
        this.#smooth = options.smooth ?? false;
        this.#workspace = borrowed ?? createWorkspace(space);
        borrowed = null;

        const workspace = this.#workspace;
        workspace.generation++;

        if (workspace.generation * 2 + 1 > 0xffffffff) {
            workspace.mark.fill(0);
            workspace.generation = 1;
        }

        this.#open = workspace.generation * 2;
        this.#closed = this.#open + 1;
        workspace.heap.clear();
        this.#start = space.nodeAt(from.x, from.y);
        const goal = space.nodeAt(to.x, to.y);
        const reachable = goal >= 0 && space.passable(goal, this.#query.radius);
        this.#goal = reachable ? goal : -1;
        this.#jumps = options.algorithm === "jps" ? jumpPointsFor(space, this.#query, this.#nearest, this.#goal) : null;

        if (this.#start < 0 || (!reachable && !this.#nearest)) {
            this.#status = "none";
            return;
        }

        const estimate = this.#estimate(this.#start);
        workspace.cost[this.#start] = 0;
        workspace.parent[this.#start] = -1;
        workspace.mark[this.#start] = this.#open;
        workspace.heap.push(this.#start, this.#weight * estimate, estimate);
    }

    /** `"pending"` while the search goes on, then `"found"` (see {@link PathSearch.reached}) or `"none"`. */
    public get status(): PathStatus {
        return this.#status;
    }

    /**
     * The search in use: `"jps"` when it was asked for and the space allows it, `"astar"` otherwise (a graph, four
     * neighbours, `nearest`, cells of different costs).
     */
    public get algorithm(): PathAlgorithm {
        return this.#jumps ? "jps" : "astar";
    }

    /** Nodes developed so far (jump points with Jump Point Search). */
    public get expanded(): number {
        return this.#expanded;
    }

    /** True when the path ends at the goal; false when `nearest` gave a path to the nearest reachable node instead. */
    public get reached(): boolean {
        return this.#status === "found" && this.#end === this.#goal;
    }

    /** The cost of the path from node to node, once found (`Infinity` otherwise). */
    public get cost(): number {
        if (this.#end < 0) {
            return Number.POSITIVE_INFINITY;
        }

        return this.#workspace.cost[this.#end] as number;
    }

    /** The nodes of the path (every cell of a grid, also with Jump Point Search), from the start to the end, once found. */
    public get cells(): Int32Array | null {
        if (this.#end < 0) {
            return null;
        }

        if (!this.#cells) {
            this.#cells = this.#trace();
        }

        return this.#cells;
    }

    /**
     * The path in world units once found, `null` otherwise: the start, the centers of the nodes in between, and the
     * goal (or the center of the nearest node, with `nearest`).
     */
    public get path(): Vec2[] | null {
        const cells = this.cells;

        if (!cells) {
            return null;
        }

        if (!this.#path) {
            this.#path = this.#points(cells);
        }

        return this.#path;
    }

    /**
     * Develops at most `budget` nodes (all of them by default) and says where the search is. Calling it once it is
     * over changes nothing. With Jump Point Search a node is a jump point, which scans the cells of its lines.
     */
    public step(budget = Number.POSITIVE_INFINITY): PathStatus {
        const { cost, parent, mark, heap, nodes, stepCosts } = this.#workspace;
        const space = this.space;
        const query = this.#query;
        const open = this.#open;
        const closed = this.#closed;
        const goal = this.#goal;
        const maxCost = this.#maxCost;
        const weight = this.#weight;
        const jumps = this.#jumps;
        let developed = 0;

        while (this.#status === "pending" && developed < budget) {
            const node = heap.pop();

            if (node < 0) {
                this.#finish(-1);
                break;
            }

            // an older entry of a node reached since by a cheaper way
            if (mark[node] === closed) {
                continue;
            }

            mark[node] = closed;
            developed++;
            this.#expanded++;

            if (node === goal) {
                this.#finish(node);
                break;
            }

            if (this.#nearest) {
                this.#remember(node);
            }

            const reached = cost[node] as number;
            let count = 0;

            if (jumps) {
                count = jumps.successors(node, parent[node] as number, nodes, stepCosts);
            } else {
                count = space.neighbors(node, query, nodes, stepCosts);
            }

            for (let i = 0; i < count; i++) {
                const next = nodes[i] as number;

                const state = mark[next] as number;
                const through = reached + (stepCosts[i] as number);

                if (state === closed || through > maxCost) {
                    continue;
                }

                if (state !== open || through < (cost[next] as number)) {
                    cost[next] = through;
                    parent[next] = node;
                    mark[next] = open;
                    const estimate = this.#estimate(next);
                    heap.push(next, through + weight * estimate, estimate);
                }
            }
        }

        return this.#status;
    }

    /**
     * Calls `visit(column, row, cost, closed)` for every node the search has reached: `closed` when it was developed,
     * otherwise it waits in the open list. For a space without columns (a graph), `column` is the node and `row` 0.
     * Jump Point Search reaches only its jump points: the cells it runs over are not visited.
     */
    public forEachVisited(visit: (column: number, row: number, cost: number, closed: boolean) => void): void {
        const { mark, cost } = this.#workspace;
        const columns = this.space.columns ?? 0;
        const count = this.space.nodeCount;

        for (let node = 0; node < count; node++) {
            const state = mark[node] as number;

            if (state !== this.#open && state !== this.#closed) {
                continue;
            }

            const column = columns > 0 ? node % columns : node;
            const row = columns > 0 ? (node - column) / columns : 0;
            visit(column, row, cost[node] as number, state === this.#closed);
        }
    }

    #estimate(node: number): number {
        if (this.#goal < 0) {
            return 0;
        }

        if (typeof this.#heuristic === "function") {
            this.space.position(node, scratchA);
            this.space.position(this.#goal, scratchB);
            const dx = Math.abs(scratchA.x - scratchB.x);
            const dy = Math.abs(scratchA.y - scratchB.y);
            return this.#heuristic(dx, dy);
        }

        return this.space.estimate(node, this.#goal, this.#heuristic);
    }

    /** Keeps the developed node nearest to the goal, for `nearest`. */
    #remember(node: number): void {
        this.space.position(node, scratchA);
        const distance = Math.hypot(scratchA.x - this.to.x, scratchA.y - this.to.y);

        if (distance < this.#bestDistance) {
            this.#bestDistance = distance;
            this.#best = node;
        }
    }

    #finish(node: number): void {
        let end = node;

        if (end < 0 && this.#nearest) {
            end = this.#best;
        }

        this.#end = end;
        this.#status = end < 0 ? "none" : "found";
    }

    #trace(): Int32Array {
        const parent = this.#workspace.parent;
        let count = 0;

        for (let node = this.#end; node >= 0; node = parent[node] as number) {
            count++;
        }

        const cells = new Int32Array(count);
        let i = count - 1;

        for (let node = this.#end; node >= 0; node = parent[node] as number) {
            cells[i] = node;
            i--;
        }

        if (this.#jumps) {
            return cellsBetweenJumps(cells, this.space.columns ?? 0);
        }

        return cells;
    }

    #points(cells: Int32Array): Vec2[] {
        const last = cells.length - 1;
        const points: Vec2[] = [this.from.clone()];

        for (let i = 1; i < last; i++) {
            const center = new Vec2();
            this.space.position(cells[i] as number, center);
            points.push(center);
        }

        const end = new Vec2();

        if (this.reached) {
            end.copy(this.to);
        } else {
            this.space.position(cells[last] as number, end);
        }

        points.push(end);

        if (!this.#smooth) {
            return points;
        }

        return smoothPath(this.space, points, cells, this.#query.radius);
    }
}

/**
 * @internal A search in a workspace of its own, kept from search to search (a `PathQueue` runs one at a time): no
 * allocation of working arrays once warm.
 */
export function searchIn(
    workspace: Workspace,
    space: SearchSpace,
    from: Vec2Like,
    to: Vec2Like,
    options: PathOptions,
): PathSearch {
    borrowed = workspace;
    return new PathSearch(space, from, to, options);
}

/**
 * The cheapest path from `from` to `to` (world points) in a {@link NavGrid}, a {@link NavGraph} or any
 * {@link SearchSpace}, by A\*: the start, the centers of the cells in between, then the goal; `null` when there is
 * none. A step costs the distance between the centers times the cost of the cell entered.
 * ```
 * const path = findPath(grid, hero, pointer, { smooth: true, radius: 10 });
 * ```
 */
export function findPath(space: SearchSpace, from: Vec2Like, to: Vec2Like, options: PathOptions = {}): Vec2[] | null {
    borrowed = sharedWorkspace(space);
    const search = new PathSearch(space, from, to, options);
    search.step();
    return search.path;
}
