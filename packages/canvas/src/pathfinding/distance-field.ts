/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { BinaryHeap } from "./binary-heap";
import type { SearchSpace } from "./search-space";

/** Settings of {@link distanceField}. */
export interface DistanceFieldOptions {
    /** Eight neighbours on a grid; a diagonal never cuts a corner. Default `true`. */
    diagonal?: boolean;
    /** Size of the agent: nodes with less room are left out. Default 0. */
    radius?: number;
    /** Stops beyond this cost: farther nodes stay at `Infinity`. Default `Infinity`. */
    maxCost?: number;
}

/**
 * The cost from every node to the nearest of several targets (a "Dijkstra map"): walk down it to reach the nearest
 * exit, up it to flee, or read it as a map of influence. Computed once by {@link distanceField}; a grid changed
 * since ({@link DistanceField.version} behind `space.version`) needs a new one.
 */
export class DistanceField {
    public readonly space: SearchSpace;
    /** The cost of each node to its nearest target (`Infinity`: out of reach). */
    public readonly costs: Float64Array;
    /** For each node, the index of its nearest target in the list given, or -1. */
    public readonly sources: Int32Array;
    /** The version of the space it was computed from. */
    public readonly version: number;

    public constructor(space: SearchSpace, costs: Float64Array, sources: Int32Array) {
        this.space = space;
        this.costs = costs;
        this.sources = sources;
        this.version = space.version;
    }

    /** The cost from a world point to its nearest target: `Infinity` out of reach or outside the space. */
    public at(x: number, y: number): number {
        const node = this.space.nodeAt(x, y);

        if (node < 0) {
            return Number.POSITIVE_INFINITY;
        }

        return this.costs[node] as number;
    }

    /** The index of the target nearest to a world point (by cost), or -1 when none can be reached. */
    public nearest(x: number, y: number): number {
        const node = this.space.nodeAt(x, y);

        if (node < 0) {
            return -1;
        }

        return this.sources[node] as number;
    }
}

/**
 * Dijkstra from all the `targets` at once (world points) over a {@link NavGrid}, a {@link NavGraph} or any
 * {@link SearchSpace}: the cost of every node to the nearest target, and which one it is. A step costs what it costs
 * in {@link findPath}, so `at(x, y)` is the cost of the path `findPath` would find to the nearest target.
 * ```
 * const exits = distanceField(grid, [doorA, doorB]);
 * exits.at(hero.x, hero.y);   // cost to the nearest door
 * exits.nearest(hero.x, hero.y); // 0 or 1
 * ```
 */
export function distanceField(
    space: SearchSpace,
    targets: readonly Vec2Like[],
    options: DistanceFieldOptions = {},
): DistanceField {
    const size = space.nodeCount;
    const costs = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
    const sources = new Int32Array(size).fill(-1);
    const done = new Uint8Array(size);
    const heap = new BinaryHeap(Math.min(size, 1024));
    const neighbours = Math.max(1, space.maxNeighbors);
    const nodes = new Int32Array(neighbours);
    const stepCosts = new Float64Array(neighbours);
    // spreads from the targets backwards: each step costs what it costs toward them
    const query = { diagonal: options.diagonal ?? true, radius: options.radius ?? 0, reverse: true };
    const maxCost = options.maxCost ?? Number.POSITIVE_INFINITY;

    targets.forEach((target: Vec2Like, index: number): void => {
        const node = space.nodeAt(target.x, target.y);

        if (node < 0 || sources[node] !== -1 || !space.passable(node, query.radius)) {
            return;
        }

        costs[node] = 0;
        sources[node] = index;
        heap.push(node, 0, 0);
    });

    while (heap.size > 0) {
        const node = heap.pop();

        if (done[node] === 1) {
            continue;
        }

        done[node] = 1;
        const reached = costs[node] as number;
        const count = space.neighbors(node, query, nodes, stepCosts);

        for (let i = 0; i < count; i++) {
            const next = nodes[i] as number;
            const through = reached + (stepCosts[i] as number);

            if (done[next] === 1 || through > maxCost || through >= (costs[next] as number)) {
                continue;
            }

            costs[next] = through;
            sources[next] = sources[node] as number;
            heap.push(next, through, 0);
        }
    }

    return new DistanceField(space, costs, sources);
}
