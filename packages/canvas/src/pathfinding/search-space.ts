/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";

/** The estimates of the distance left that a grid knows. */
export type HeuristicName = "octile" | "manhattan" | "euclidean" | "chebyshev";

/**
 * An estimate of the cost left, from the distances along each axis in world units (both positive). It must never
 * be more than the real cost, or the path is no longer the shortest. Main thread only: a function is not data.
 */
export type HeuristicFunction = (dx: number, dy: number) => number;

/** What a search asks of the neighbours of a node. */
export interface NeighborQuery {
    /** Eight neighbours on a grid instead of four. */
    diagonal: boolean;
    /** Size of the agent: nodes with less room than this cannot be entered. */
    radius: number;
    /**
     * The steps that lead **to** the node instead of the ones that leave it, each with the cost of that step: for a
     * search that spreads from the goal backwards (`distanceField`).
     */
    reverse?: boolean;
}

/**
 * Anything a path can be searched in: a {@link NavGrid}, a {@link NavGraph}, or a space of your own (a hexagonal
 * grid, a map of portals). Nodes are numbered from 0 to `nodeCount - 1`; the search keeps its working data in
 * typed arrays of that size, so a node must keep its number while a search runs.
 */
export interface SearchSpace {
    /** How many nodes there are: the size of the working arrays. */
    readonly nodeCount: number;
    /** The most neighbours a node can have. */
    readonly maxNeighbors: number;
    /** Goes up at every change: what was computed from an older version is out of date. */
    readonly version: number;
    /** For a grid, the number of columns: the visited nodes are then given as columns and rows. */
    readonly columns?: number;
    /** The node a world point belongs to (for a graph: the nearest one), or -1 when there is none. */
    nodeAt(x: number, y: number): number;
    /** The world position of a node (the center of a cell). */
    position(node: number, out: Vec2Like): Vec2Like;
    /** True when an agent of that radius can stand on the node. */
    passable(node: number, radius: number): boolean;
    /**
     * Writes the neighbours of `node` that can be entered in `nodes`, the cost of each step in `costs`, and returns
     * how many there are (at most {@link SearchSpace.maxNeighbors}).
     */
    neighbors(node: number, query: NeighborQuery, nodes: Int32Array, costs: Float64Array): number;
    /** An estimate of the cost from `from` to `to` that is never more than the real one. */
    estimate(from: number, to: number, heuristic: HeuristicName): number;
    /** The cost of a node, for the smoothing (at least 1). */
    nodeCost?(node: number): number;
    /**
     * The highest cost of the cells a segment crosses, `Infinity` when one is blocked (or has less room than
     * `radius`). Only a space that has it can smooth a path.
     */
    segmentCost?(ax: number, ay: number, bx: number, by: number, radius: number): number;
}
