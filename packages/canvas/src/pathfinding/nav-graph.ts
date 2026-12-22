/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { NeighborQuery, SearchSpace } from "./search-space";

/** Sets the cost of the pair of `node` in a list of pairs (node, cost), adding it when missing. */
function setPair(pairs: number[], node: number, cost: number): void {
    for (let i = 0; i < pairs.length; i += 2) {
        if (pairs[i] === node) {
            pairs[i + 1] = cost;
            return;
        }
    }

    pairs.push(node, cost);
}

function removePair(pairs: number[], node: number): void {
    for (let i = 0; i < pairs.length; i += 2) {
        if (pairs[i] === node) {
            pairs.splice(i, 2);
            return;
        }
    }
}

/** Settings of {@link NavGraph.connect}. */
export interface ConnectOptions {
    /** Cost of the link. Default: the distance between the two nodes. */
    cost?: number;
    /** Only from the first node to the second. Default `false`: both ways. */
    oneWay?: boolean;
}

/**
 * A graph of waypoints: nodes at world points, joined by links that cost their length (or what you say). Paths go
 * from node to node; {@link findPath} starts and ends at the nodes nearest to the points it is given.
 * ```
 * const roads = new NavGraph();
 * const inn = roads.add(-200, 40);
 * const mill = roads.add(220, -60);
 * roads.connect(inn, mill);
 * findPath(roads, hero, { x: 210, y: -50 });
 * ```
 */
export class NavGraph implements SearchSpace {
    readonly #xs: number[] = [];
    readonly #ys: number[] = [];
    /** For each node, its links as pairs: the node reached, then the cost. */
    readonly #links: number[][] = [];
    /** For each node, the links that lead to it, as pairs: the node they come from, then the cost. */
    readonly #incoming: number[][] = [];
    readonly #blocked: boolean[] = [];
    #version = 0;
    #maxNeighbors = 0;
    /** The lowest cost per unit of length of any link, at most 1: keeps the straight-line estimate below every cost. */
    #ratio = 1;

    /** Number of nodes. */
    public get nodeCount(): number {
        return this.#xs.length;
    }

    public get maxNeighbors(): number {
        return this.#maxNeighbors;
    }

    /** Goes up at every change. */
    public get version(): number {
        return this.#version;
    }

    /** Adds a node at a world point and returns its number. */
    public add(x: number, y: number): number {
        this.#xs.push(x);
        this.#ys.push(y);
        this.#links.push([]);
        this.#incoming.push([]);
        this.#blocked.push(false);
        this.#version++;
        return this.#xs.length - 1;
    }

    /** Joins two nodes (both ways unless `oneWay`); joining them again changes the cost. */
    public connect(a: number, b: number, options: ConnectOptions = {}): this {
        this.#check(a);
        this.#check(b);
        const dx = (this.#xs[b] as number) - (this.#xs[a] as number);
        const dy = (this.#ys[b] as number) - (this.#ys[a] as number);
        const length = Math.hypot(dx, dy);
        const cost = options.cost ?? length;

        if (!(cost >= 0)) {
            throw new RangeError("NavGraph.connect: the cost must be zero or more");
        }

        if (length > 0) {
            this.#ratio = Math.min(this.#ratio, cost / length);
        }

        this.#link(a, b, cost);

        if (!options.oneWay) {
            this.#link(b, a, cost);
        }

        this.#version++;
        return this;
    }

    /** Takes out the link from `a` to `b`, and the one back unless `oneWay`. */
    public disconnect(a: number, b: number, oneWay = false): this {
        this.#unlink(a, b);

        if (!oneWay) {
            this.#unlink(b, a);
        }

        this.#version++;
        return this;
    }

    /** Closes a node (a broken bridge, a locked door): no path goes through it. `false` opens it again. */
    public setBlocked(node: number, blocked = true): this {
        this.#check(node);

        if (this.#blocked[node] !== blocked) {
            this.#blocked[node] = blocked;
            this.#version++;
        }

        return this;
    }

    public isBlocked(node: number): boolean {
        return this.#blocked[node] === true;
    }

    /** Calls `visit(a, b, cost)` for every link, one way. */
    public forEachLink(visit: (a: number, b: number, cost: number) => void): void {
        this.#links.forEach((links: number[], a: number): void => {
            for (let i = 0; i < links.length; i += 2) {
                visit(a, links[i] as number, links[i + 1] as number);
            }
        });
    }

    /** The open node nearest to a world point, or -1 when there is none. */
    public nearest(x: number, y: number): number {
        let best = -1;
        let bestDistance = Number.POSITIVE_INFINITY;

        for (let node = 0; node < this.#xs.length; node++) {
            if (this.#blocked[node]) {
                continue;
            }

            const dx = (this.#xs[node] as number) - x;
            const dy = (this.#ys[node] as number) - y;
            const distance = dx * dx + dy * dy;

            if (distance < bestDistance) {
                bestDistance = distance;
                best = node;
            }
        }

        return best;
    }

    // ── SearchSpace ──────────────────────────────────────────────────────

    /** The open node nearest to the point. */
    public nodeAt(x: number, y: number): number {
        return this.nearest(x, y);
    }

    public position(node: number, out: Vec2Like): Vec2Like {
        out.x = this.#xs[node] as number;
        out.y = this.#ys[node] as number;
        return out;
    }

    public passable(node: number, _radius: number): boolean {
        return this.#blocked[node] === false;
    }

    public neighbors(node: number, query: NeighborQuery, nodes: Int32Array, costs: Float64Array): number {
        const table = query.reverse === true ? this.#incoming : this.#links;
        const links = table[node] as number[];
        let count = 0;

        for (let i = 0; i < links.length; i += 2) {
            const next = links[i] as number;

            if (this.#blocked[next]) {
                continue;
            }

            nodes[count] = next;
            costs[count] = links[i + 1] as number;
            count++;
        }

        return count;
    }

    /** The straight line, scaled down by the cheapest link per unit of length: never more than the real cost. */
    public estimate(from: number, to: number): number {
        const dx = (this.#xs[from] as number) - (this.#xs[to] as number);
        const dy = (this.#ys[from] as number) - (this.#ys[to] as number);
        return Math.hypot(dx, dy) * this.#ratio;
    }

    #check(node: number): void {
        if (!Number.isInteger(node) || node < 0 || node >= this.#xs.length) {
            throw new RangeError(`NavGraph: no node ${node}`);
        }
    }

    #link(from: number, to: number, cost: number): void {
        const out = this.#links[from] as number[];
        const into = this.#incoming[to] as number[];
        setPair(out, to, cost);
        setPair(into, from, cost);
        this.#maxNeighbors = Math.max(this.#maxNeighbors, out.length / 2, into.length / 2);
    }

    #unlink(from: number, to: number): void {
        const out = this.#links[from];
        const into = this.#incoming[to];

        if (out && into) {
            removePair(out, to);
            removePair(into, from);
        }
    }
}
