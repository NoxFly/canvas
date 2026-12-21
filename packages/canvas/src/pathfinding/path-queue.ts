/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import { createWorkspace, type PathOptions, type PathSearch, searchIn, type Workspace } from "./path-search";
import type { SearchSpace } from "./search-space";

/** Where a request is: waiting or being searched, done with a path, done without one, or given up. */
export type PathRequestStatus = "pending" | "found" | "none" | "cancelled";

/** Settings of a {@link PathQueue}: its budget, and the search options every request starts from. */
export interface PathQueueOptions extends PathOptions {
    /** Nodes developed at most by each `step()`, shared by the requests in turn. Default 2000. */
    budget?: number;
    /** Name of the sketch plugin. Default `"pathQueue"`. */
    name?: string;
}

/**
 * A path asked of a {@link PathQueue}: read `status` and `path` at each step, or wait for `done`. The search starts
 * when the request reaches the front of the queue.
 */
export class PathRequest {
    public readonly from: Vec2;
    public readonly to: Vec2;
    public readonly options: PathOptions;
    #status: PathRequestStatus = "pending";
    #path: Vec2[] | null = null;
    #reached = false;
    #expanded = 0;
    #done: Promise<Vec2[] | null> | null = null;
    #resolve: ((path: Vec2[] | null) => void) | null = null;
    readonly #queue: PathQueue;

    /** @internal Made by {@link PathQueue.request}. */
    public constructor(queue: PathQueue, from: Vec2Like, to: Vec2Like, options: PathOptions) {
        this.#queue = queue;
        this.from = new Vec2(from.x, from.y);
        this.to = new Vec2(to.x, to.y);
        this.options = options;
    }

    /** `"pending"` until the search ends, then `"found"`, `"none"`, or `"cancelled"`. */
    public get status(): PathRequestStatus {
        return this.#status;
    }

    /** The path once found (see `findPath`), `null` otherwise. */
    public get path(): Vec2[] | null {
        return this.#path;
    }

    /** True when the path ends at the goal; false when `nearest` gave a path to the nearest reachable cell. */
    public get reached(): boolean {
        return this.#reached;
    }

    /** Nodes the search developed. */
    public get expanded(): number {
        return this.#expanded;
    }

    /** Resolves with the path (or `null`) once the search is over, or the request cancelled. */
    public get done(): Promise<Vec2[] | null> {
        if (!this.#done) {
            if (this.#status === "pending") {
                this.#done = new Promise((resolve: (path: Vec2[] | null) => void): void => {
                    this.#resolve = resolve;
                });
            } else {
                this.#done = Promise.resolve(this.#path);
            }
        }

        return this.#done;
    }

    /** Takes the request out of its queue; nothing once it is over. */
    public cancel(): void {
        if (this.#status !== "pending") {
            return;
        }

        this.#queue.remove(this);
        this.finish("cancelled", null, false, this.#expanded);
    }

    /** @internal */
    public finish(status: PathRequestStatus, path: Vec2[] | null, reached: boolean, expanded: number): void {
        this.#status = status;
        this.#path = path;
        this.#reached = reached;
        this.#expanded = expanded;
        this.#resolve?.(path);
        this.#resolve = null;
    }

    /** @internal */
    public progress(expanded: number): void {
        this.#expanded = expanded;
    }
}

/**
 * Paths asked by many agents, searched one after the other in a single workspace, with a budget of nodes per step
 * shared by all: two hundred units that ask for a path at once never freeze a frame. A sketch plugin (it searches
 * before each `update`), or call {@link PathQueue.step} yourself.
 * ```
 * const queue = new PathQueue(grid, { budget: 2000 });
 * createSketch({ plugins: [queue] });
 * const request = queue.request(hero, goal, { radius: 8 });
 * request.done.then(path => ...);           // or read request.status and request.path at each step
 * ```
 */
export class PathQueue {
    public readonly name: string;
    /** Nodes developed at most by each `step()`. */
    public budget: number;
    /** The search options every request starts from (its own ones win). */
    public readonly options: PathOptions;
    #space: SearchSpace;
    #workspace: Workspace | null = null;
    readonly #waiting: PathRequest[] = [];
    #current: { request: PathRequest; search: PathSearch } | null = null;
    #expanded = 0;

    public constructor(space: SearchSpace, options: PathQueueOptions = {}) {
        const { budget, name, ...search } = options;
        this.#space = space;
        this.budget = budget ?? 2000;
        this.name = name ?? "pathQueue";
        this.options = search;
    }

    /** The space searched; changing it starts the search in progress again in the new one. */
    public get space(): SearchSpace {
        return this.#space;
    }

    public set space(space: SearchSpace) {
        if (space === this.#space) {
            return;
        }

        this.#space = space;
        this.#workspace = null;
        const current = this.#current;

        if (current) {
            this.#current = null;
            this.#waiting.unshift(current.request);
        }
    }

    /** Requests not over yet, the one being searched included. */
    public get pending(): number {
        return this.#waiting.length + (this.#current ? 1 : 0);
    }

    /** Nodes developed by the last `step()`. */
    public get expanded(): number {
        return this.#expanded;
    }

    /** Asks for a path from `from` to `to`, searched in turn; the points are read now. */
    public request(from: Vec2Like, to: Vec2Like, options: PathOptions = {}): PathRequest {
        const request = new PathRequest(this, from, to, { ...this.options, ...options });
        this.#waiting.push(request);
        return request;
    }

    /**
     * Searches the requests in turn, developing at most `budget` nodes in all; returns how many it developed. A
     * request that is over gets its path at once, before the next one uses the workspace.
     */
    public step(budget = this.budget): number {
        let left = Math.max(0, budget);
        let developed = 0;

        while (this.#current || this.#waiting.length > 0) {
            const current = this.#current ?? this.#start();

            if (!current) {
                continue;
            }

            const before = current.search.expanded;

            if (current.search.status === "pending") {
                if (left <= 0) {
                    break;
                }

                current.search.step(left);
            }

            const used = current.search.expanded - before;
            left -= used;
            developed += used;
            current.request.progress(current.search.expanded);

            if (current.search.status === "pending") {
                break;
            }

            this.#current = null;
            const search = current.search;
            // read now: the next search writes over the workspace the path is traced from
            const path = search.path;
            const status = search.status === "found" ? "found" : "none";
            current.request.finish(status, path, search.reached, search.expanded);
        }

        this.#expanded = developed;
        return developed;
    }

    /** Cancels every request. */
    public clear(): void {
        const all = this.#current ? [this.#current.request, ...this.#waiting] : [...this.#waiting];
        this.#current = null;
        this.#waiting.length = 0;

        for (const request of all) {
            request.cancel();
        }
    }

    /** @internal Takes a request out (cancelled). */
    public remove(request: PathRequest): void {
        if (this.#current?.request === request) {
            this.#current = null;
            return;
        }

        const at = this.#waiting.indexOf(request);

        if (at >= 0) {
            this.#waiting.splice(at, 1);
        }
    }

    /** @internal Plugin: searches before each update. */
    public beforeUpdate(): void {
        this.step();
    }

    #start(): { request: PathRequest; search: PathSearch } | null {
        const request = this.#waiting.shift();

        if (!request) {
            return null;
        }

        const space = this.#space;
        const fits = this.#workspace && this.#workspace.cost.length >= space.nodeCount;

        if (!this.#workspace || !fits || this.#workspace.nodes.length < Math.max(1, space.maxNeighbors)) {
            this.#workspace = createWorkspace(space);
        }

        const search = searchIn(this.#workspace, space, request.from, request.to, request.options);
        this.#current = { request, search };
        return this.#current;
    }
}
