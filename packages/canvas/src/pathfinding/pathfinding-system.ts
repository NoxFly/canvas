/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Agents of a World that find their way: the system of `createPathfinding`. Only the public API of the World, the
 * shared geometry of `/world` (through the grid) and `registerAfterLoad`.
 */
import { Rect } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Vec2 } from "../core/geometry/vec2";
import type { Graphics } from "../render/graphics";
import type { Tilemap } from "../tilemap/tilemap";
import { Collider, Transform, Velocity } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { Query } from "../world/query";
import { type AfterLoad, registerAfterLoad } from "../world/registry";
import type { World } from "../world/world";
import { drawNavGrid, drawPath } from "./nav-debug";
import { NavGrid, type NavGridWorldOptions } from "./nav-grid";
import { PathAgent, PathAgentStatus, worldSpaces } from "./path-agent";
import { PathQueue, type PathRequest } from "./path-queue";
import type { PathAlgorithm } from "./path-search";
import type { SearchSpace } from "./search-space";
import { isStaticCollider, paddedAabb } from "./world-grid";

/** What the debug plugin draws (F3). */
export interface PathfindingDebug {
    /** The grid: blocked cells, dearer cells, lines. Default `true`. */
    grid: boolean;
    /** The path of every agent. Default `true`. */
    paths: boolean;
}

/** Settings of {@link createPathfinding}. */
export interface PathfindingOptions extends Omit<NavGridWorldOptions, "include"> {
    /**
     * The space to search: a `NavGrid` (from rows, a tile map, `NavGrid.fromWorld`), a `NavGraph` or a space of your
     * own. Default: a grid made from the static colliders of the World, kept up to date as they come, move or go.
     */
    grid?: SearchSpace;
    /** A tile map the grid was made from (`NavGrid.fromTilemap`): read again at every step (`grid.syncWith`). */
    sync?: Tilemap;
    /** Nodes developed at most per step, shared by the agents in turn. Default 2000. */
    budget?: number;
    /** Eight neighbours on a grid. Default `true`. */
    diagonal?: boolean;
    /** `"jps"`: Jump Point Search where the grid allows it (every free cell at the same cost). Default `"astar"`. */
    algorithm?: PathAlgorithm;
    /** What F3 draws. */
    debug?: Partial<PathfindingDebug>;
}

/** The names of {@link PathAgentStatus}, by number. */
export type PathAgentState = "idle" | "pending" | "moving" | "arrived" | "unreachable";

const STATES: readonly PathAgentState[] = ["idle", "pending", "moving", "arrived", "unreachable"];

/** What the system keeps of an agent, by slot. */
interface AgentRecord {
    generation: number;
    request: PathRequest | null;
    /** The target the last path was asked for, and the node it was in. */
    target: unknown;
    goal: number;
    /** The version of the space when the path was last checked against its changes. */
    version: number;
    /** Seconds since the last search, for `repath`. */
    timer: number;
    /** The velocity of a direct move is put back to 0 once at the goal. */
    halt: boolean;
}

/** A static collider laid on a grid of the World, and where it was. */
interface StaticRecord {
    generation: number;
    box: Rect;
}

const scratch = new Rect();
const changed = new Rect();

function indexOf(entity: Entity | number): number {
    return typeof entity === "number" ? entity : entity.index;
}

/** The point of a target: itself, or the place of an entity (`null` once it is destroyed). */
function pointOf(target: Vec2Like | null | undefined): Vec2Like | null {
    if (target === null || target === undefined) {
        return null;
    }

    if ((target as { alive?: boolean }).alive === false) {
        return null;
    }

    return target;
}

/**
 * The agents of a World that find their way through a grid (or any search space). Made by {@link createPathfinding}.
 */
export class Pathfinding {
    public readonly world: World;
    /** The searches, in turn, within the budget of each step. */
    public readonly queue: PathQueue;
    /** What F3 draws. */
    public readonly debug: PathfindingDebug;
    readonly #options: PathfindingOptions;
    readonly #auto: boolean;
    #space: SearchSpace | null;
    readonly #agents: Query;
    readonly #colliders: Query;
    readonly #records: (AgentRecord | undefined)[] = [];
    readonly #statics = new Map<number, StaticRecord>();
    readonly #added = new Set<number>();
    readonly #dirty: Rect[] = [];
    readonly #undo: (() => void)[] = [];
    #rebuild = false;

    public constructor(world: World, options: PathfindingOptions = {}) {
        this.world = world;
        this.#options = options;
        this.#auto = options.grid === undefined;
        this.#space = options.grid ?? null;
        this.debug = { grid: true, paths: true, ...options.debug };
        this.#agents = world.query([Transform, PathAgent]);
        this.#colliders = world.query([Transform, Collider]);
        const diagonal = options.diagonal === undefined ? {} : { diagonal: options.diagonal };
        const algorithm = options.algorithm === undefined ? {} : { algorithm: options.algorithm };
        // a stand-in space until the grid is made (at the first step, once the agents are there)
        this.queue = new PathQueue(this.#space ?? new NavGrid({ columns: 1, rows: 1 }), {
            budget: options.budget ?? 2000,
            ...diagonal,
            ...algorithm,
        });

        if (this.#space instanceof NavGrid && this.#space.world === world) {
            this.#trackAll();
        }

        worldSpaces.set(world, this);
        this.#undo.push(world.addSystem((dt: number): void => this.#step(dt), { phase: "preUpdate" }));
        this.#undo.push(
            this.#agents.observe({
                removed: (e: number): void => this.#forget(e),
            }),
        );
        this.#undo.push(
            this.#colliders.observe({
                added: (e: number): void => {
                    this.#added.add(e);
                },
                removed: (e: number): void => this.#untrack(e),
            }),
        );
        this.#undo.push(
            world.addDebugOverlay({
                info: (): readonly string[] => [this.#info()],
                draw: (g: Graphics): void => this.#drawDebug(g),
            }),
        );
        this.#undo.push(
            registerAfterLoad((loaded: World, _info: AfterLoad): void => {
                if (loaded === world) {
                    this.#reload();
                }
            }),
        );
    }

    /** The space searched; the grid made from the World is made on the first read (or the first step). */
    public get grid(): SearchSpace {
        if (!this.#space) {
            this.#build();
        }

        return this.#space as SearchSpace;
    }

    /** Sends an entity to a point (or an entity to follow); it gets a `PathAgent` if it has none. */
    public moveTo(entity: Entity | number, target: Vec2Like | Entity): this {
        const e = indexOf(entity);
        const world = this.world;

        if (!world.has(e, PathAgent)) {
            world.add(e, PathAgent);
        }

        const agent = world.fields(PathAgent);
        agent.target[e] = target;
        const record = this.#records[e];

        if (record) {
            record.target = undefined;
        }

        if (agent.status[e] !== PathAgentStatus.Moving) {
            agent.status[e] = PathAgentStatus.Pending;
        }

        return this;
    }

    /** Stops an entity where it is: no more target, no more path. */
    public stop(entity: Entity | number): this {
        const e = indexOf(entity);
        const world = this.world;

        if (world.has(e, PathAgent)) {
            world.fields(PathAgent).target[e] = null;
            this.#idle(e);
        }

        return this;
    }

    /** Where an entity is on its way, `"idle"` for one without `PathAgent`. */
    public status(entity: Entity | number): PathAgentState {
        const e = indexOf(entity);

        if (!this.world.has(e, PathAgent)) {
            return "idle";
        }

        return STATES[this.world.fields(PathAgent).status[e] as number] ?? "idle";
    }

    /** The path an entity walks (world points), `null` without one. */
    public pathOf(entity: Entity | number): readonly Vec2[] | null {
        const e = indexOf(entity);

        if (!this.world.has(e, PathAgent)) {
            return null;
        }

        return this.world.fields(PathAgent).path[e] ?? null;
    }

    /** Calls `visit` with the path of every agent that has one (for the drawings: `new PathHelper(pathfinding)`). */
    public forEachPath(visit: (path: readonly Vec2Like[], entity: number) => void): void {
        const paths = this.world.fields(PathAgent).path;

        this.#agents.forEach((e: number): void => {
            const path = paths[e];

            if (path) {
                visit(path, e);
            }
        });
    }

    /**
     * Reads the World again: for a grid made from it, every static collider (after a body was made static, or a
     * shape changed in place); every agent searches its path again.
     */
    public refresh(): this {
        if (this.#auto) {
            this.#rebuild = true;
        } else if (this.#space instanceof NavGrid && this.#space.world === this.world) {
            this.#space.refreshColliders();
            this.#trackAll();
        }

        for (const record of this.#records) {
            if (record) {
                record.goal = -2;
            }
        }

        return this;
    }

    /** Takes the system away from its World: its system, its observers, its debug overlay, its searches. */
    public destroy(): void {
        for (const undo of this.#undo.splice(0)) {
            undo();
        }

        if (worldSpaces.get(this.world) === this) {
            worldSpaces.delete(this.world);
        }

        this.queue.clear();
    }

    // ── the step ─────────────────────────────────────────────────────────

    #step(dt: number): void {
        if (!this.#space || this.#rebuild) {
            this.#build();
        }

        const space = this.#space as SearchSpace;

        if (this.#options.sync && space instanceof NavGrid) {
            space.syncWith(this.#options.sync);
        }

        if (space instanceof NavGrid && space.world === this.world) {
            this.#trackColliders(space);
        }

        if (this.#rebuild) {
            this.#build();
        }

        this.#agents.forEach((e: number): void => {
            this.#plan(e, dt);
        });

        if (this.#rebuild) {
            // an agent or a target out of the grid made from the World: a larger one, then the searches again
            this.#build();

            this.#agents.forEach((e: number): void => {
                this.#plan(e, 0);
            });
        }

        this.queue.step();

        this.#agents.forEach((e: number): void => {
            this.#walk(e, dt);
        });
    }

    /** Asks for a path when the target changed, the grid changed on the way, or `repath` is due. */
    #plan(e: number, dt: number): void {
        const world = this.world;
        const agent = world.fields(PathAgent);
        const space = this.#space as SearchSpace;
        const record = this.#record(e);
        const target = pointOf(agent.target[e]);

        if (!target) {
            if (agent.status[e] !== PathAgentStatus.Idle) {
                this.#idle(e);
            }

            return;
        }

        const t = world.fields(Transform);
        const x = t.x[e] as number;
        const y = t.y[e] as number;
        const goal = space.nodeAt(target.x, target.y);

        if (this.#auto && (goal < 0 || space.nodeAt(x, y) < 0)) {
            this.#rebuild = true;
            return;
        }

        const status = agent.status[e] as number;
        const path = agent.path[e];

        if (record.target !== agent.target[e]) {
            // a new target: the old path leads elsewhere
            agent.path[e] = null;
            agent.status[e] = PathAgentStatus.Pending;
            this.#request(e, record, target, goal);
            return;
        }

        if (record.request) {
            return;
        }

        record.timer += dt;
        const repath = agent.repath[e] as number;
        const moved = goal !== record.goal;
        const lost = (status === PathAgentStatus.Moving || status === PathAgentStatus.Pending) && !path;
        const due = repath > 0 && record.timer >= repath && status === PathAgentStatus.Moving;
        let retry = moved || lost || due;

        if (!retry && space.version !== record.version) {
            if (status === PathAgentStatus.Unreachable) {
                retry = true;
            } else if (status === PathAgentStatus.Moving && path) {
                retry = this.#crossesChanges(space, record.version, e, path);
            }

            record.version = space.version;
        }

        if (retry) {
            this.#request(e, record, target, goal);
        }
    }

    #request(e: number, record: AgentRecord, target: Vec2Like, goal: number): void {
        const world = this.world;
        const agent = world.fields(PathAgent);
        const t = world.fields(Transform);
        record.request?.cancel();
        record.target = agent.target[e];
        record.goal = goal;
        record.version = (this.#space as SearchSpace).version;
        record.timer = 0;
        const from = { x: t.x[e] as number, y: t.y[e] as number };
        record.request = this.queue.request(from, target, {
            radius: agent.radius[e] as number,
            smooth: agent.smooth[e] === 1,
            nearest: agent.nearest[e] === 1,
        });
    }

    /** Takes the result of a search, then walks the path: the next point, the goal, a direct move at `speed`. */
    #walk(e: number, dt: number): void {
        const world = this.world;
        const agent = world.fields(PathAgent);
        const record = this.#record(e);
        const request = record.request;

        if (request && request.status !== "pending") {
            record.request = null;

            if (request.status === "found" && request.path && request.path.length > 0) {
                agent.path[e] = request.path;
                agent.index[e] = Math.min(1, request.path.length - 1);
                agent.status[e] = PathAgentStatus.Moving;
            } else if (request.status === "none") {
                agent.path[e] = null;
                agent.status[e] = PathAgentStatus.Unreachable;
                this.#halt(e);
            }
        }

        const speed = agent.speed[e] as number;

        if (agent.status[e] === PathAgentStatus.Arrived && record.halt) {
            record.halt = false;
            this.#halt(e);
        }

        const path = agent.path[e];

        if (agent.status[e] !== PathAgentStatus.Moving || !path) {
            return;
        }

        if (speed > 0) {
            this.#moveAlong(e, path, speed, dt, record);
            return;
        }

        const t = world.fields(Transform);
        const x = t.x[e] as number;
        const y = t.y[e] as number;
        const reach = Math.max(agent.reach[e] as number, 1e-6);
        let index = agent.index[e] as number;

        while (index < path.length - 1) {
            const point = path[index] as Vec2;

            if (Math.hypot(point.x - x, point.y - y) > reach) {
                break;
            }

            index++;
        }

        const last = path[path.length - 1] as Vec2;
        this.#aim(e, path, index);

        if (Math.hypot(last.x - x, last.y - y) <= reach) {
            agent.status[e] = PathAgentStatus.Arrived;
        }
    }

    /** Moves at `speed` along the path: the velocity that lands this step where the distance runs out. */
    #moveAlong(e: number, path: readonly Vec2[], speed: number, dt: number, record: AgentRecord): void {
        const world = this.world;
        const agent = world.fields(PathAgent);
        const t = world.fields(Transform);
        const startX = t.x[e] as number;
        const startY = t.y[e] as number;
        let x = startX;
        let y = startY;
        let left = speed * dt;
        let index = agent.index[e] as number;

        while (index < path.length) {
            const point = path[index] as Vec2;
            const gap = Math.hypot(point.x - x, point.y - y);

            if (gap > left) {
                x += ((point.x - x) * left) / gap;
                y += ((point.y - y) * left) / gap;
                break;
            }

            left -= gap;
            x = point.x;
            y = point.y;
            index++;
        }

        if (!world.has(e, Velocity)) {
            world.add(e, Velocity);
        }

        const v = world.fields(Velocity);
        const step = dt > 0 ? dt : 1;
        v.x[e] = (x - startX) / step;
        v.y[e] = (y - startY) / step;

        if (index >= path.length) {
            agent.status[e] = PathAgentStatus.Arrived;
            record.halt = true;
            index = path.length - 1;
        }

        this.#aim(e, path, index);
    }

    #aim(e: number, path: readonly Vec2[], index: number): void {
        const agent = this.world.fields(PathAgent);
        const point = path[index] as Vec2;
        agent.index[e] = index;
        agent.nextX[e] = point.x;
        agent.nextY[e] = point.y;
    }

    /** True when the cells changed since `version` lie near what is left of the path. */
    #crossesChanges(space: SearchSpace, version: number, e: number, path: readonly Vec2[]): boolean {
        if (!(space instanceof NavGrid)) {
            return true;
        }

        const range = space.changedSince(version);

        if (!range) {
            return false;
        }

        space.cellBounds(range.column0, range.row0, changed);
        changed.union(space.cellBounds(range.column1, range.row1, scratch));
        const agent = this.world.fields(PathAgent);
        const room = (agent.radius[e] as number) + Math.max(space.cellWidth, space.cellHeight);
        changed.expand(room);
        const t = this.world.fields(Transform);
        let fromX = t.x[e] as number;
        let fromY = t.y[e] as number;

        for (let i = agent.index[e] as number; i < path.length; i++) {
            const point = path[i] as Vec2;
            const minX = Math.min(fromX, point.x);
            const minY = Math.min(fromY, point.y);
            scratch.set(minX, minY, Math.abs(point.x - fromX), Math.abs(point.y - fromY));

            if (scratch.intersects(changed) || changed.contains(point)) {
                return true;
            }

            fromX = point.x;
            fromY = point.y;
        }

        return false;
    }

    #idle(e: number): void {
        const agent = this.world.fields(PathAgent);
        const record = this.#records[e];

        if (record) {
            record.request?.cancel();
            record.request = null;
            record.target = null;
        }

        const moving = agent.status[e] === PathAgentStatus.Moving;
        agent.status[e] = PathAgentStatus.Idle;
        agent.path[e] = null;

        if (moving) {
            this.#halt(e);
        }
    }

    /** A direct move stops: its velocity back to 0. */
    #halt(e: number): void {
        const world = this.world;

        if ((world.fields(PathAgent).speed[e] as number) > 0 && world.has(e, Velocity)) {
            const v = world.fields(Velocity);
            v.x[e] = 0;
            v.y[e] = 0;
        }
    }

    #record(e: number): AgentRecord {
        const generation = this.world.generation(e);
        let record = this.#records[e];

        if (!record || record.generation !== generation) {
            record?.request?.cancel();
            record = {
                generation,
                request: null,
                target: undefined,
                goal: -1,
                version: -1,
                timer: 0,
                halt: false,
            };
            this.#records[e] = record;
        }

        return record;
    }

    /** An entity that stops being an agent (or is destroyed): its search is given up. */
    #forget(e: number): void {
        const record = this.#records[e];

        if (record) {
            record.request?.cancel();
            this.#records[e] = undefined;
        }
    }

    // ── the grid made from the World ─────────────────────────────────────

    /** Makes the grid from the World (with the agents and their targets), or larger when one is out of it. */
    #build(): void {
        this.#rebuild = false;

        if (!this.#auto) {
            this.queue.space = this.#space as SearchSpace;
            return;
        }

        const options = this.#options;
        const include: Vec2Like[] = [];
        const world = this.world;
        const t = world.fields(Transform);
        const targets = world.fields(PathAgent).target;

        this.#agents.forEach((e: number): void => {
            include.push({ x: t.x[e] as number, y: t.y[e] as number });
            const target = pointOf(targets[e]);

            if (target) {
                include.push({ x: target.x, y: target.y });
            }
        });

        const old = this.#space instanceof NavGrid ? this.#space : null;
        const grid = NavGrid.fromWorld(world, {
            ...gridOptions(options),
            ...(old ? { cellSize: old.cellWidth } : {}),
            include,
        });
        this.#space = grid;
        this.queue.space = grid;
        this.#trackAll();

        for (const record of this.#records) {
            if (record) {
                // the same targets, searched again in the new grid
                record.request?.cancel();
                record.request = null;
                record.goal = -2;
                record.version = -1;
            }
        }
    }

    /** Notes where every static collider is, as laid on the grid. */
    #trackAll(): void {
        const world = this.world;
        const grid = this.#space as NavGrid;
        const filter = grid.colliderFilter;
        this.#statics.clear();
        this.#added.clear();

        if (!filter) {
            return;
        }

        this.#colliders.forEach((e: number): void => {
            if (isStaticCollider(world, e, filter.mask)) {
                const box = paddedAabb(world, e, filter.padding, new Rect());
                this.#statics.set(e, { generation: world.generation(e), box });
            }
        });
    }

    #untrack(e: number): void {
        this.#added.delete(e);
        const record = this.#statics.get(e);

        if (record) {
            this.#statics.delete(e);
            this.#dirty.push(record.box);
        }
    }

    /** Lays again the cells of the static colliders that came, moved or went since the last step. */
    #trackColliders(grid: NavGrid): void {
        const world = this.world;
        const filter = grid.colliderFilter as Required<{ mask: number; padding: number }>;

        for (const e of this.#added) {
            if (world.isAlive(e) && world.has(e, Collider) && isStaticCollider(world, e, filter.mask)) {
                const box = paddedAabb(world, e, filter.padding, new Rect());
                this.#statics.set(e, { generation: world.generation(e), box });
                this.#dirty.push(box.clone());
            }
        }

        this.#added.clear();

        for (const [e, record] of this.#statics) {
            if (!world.isAlive(e) || world.generation(e) !== record.generation) {
                continue;
            }

            if (!isStaticCollider(world, e, filter.mask)) {
                this.#statics.delete(e);
                this.#dirty.push(record.box);
                continue;
            }

            paddedAabb(world, e, filter.padding, scratch);

            if (!scratch.equals(record.box)) {
                this.#dirty.push(record.box.clone(), scratch.clone());
                record.box.copy(scratch);
            }
        }

        if (this.#dirty.length === 0) {
            return;
        }

        const bounds = grid.bounds(changed);

        for (const box of this.#dirty) {
            if (this.#auto && !bounds.containsRect(box)) {
                this.#rebuild = true;
                break;
            }

            grid.refreshColliders(box);
        }

        this.#dirty.length = 0;
    }

    #reload(): void {
        for (const record of this.#records) {
            record?.request?.cancel();
        }

        this.#records.length = 0;

        if (this.#auto) {
            this.#rebuild = true;
        } else if (this.#space instanceof NavGrid && this.#space.world === this.world) {
            this.#space.refreshColliders();
            this.#trackAll();
        }
    }

    // ── debug ────────────────────────────────────────────────────────────

    #info(): string {
        const space = this.#space;
        let grid = "no grid yet";

        if (space instanceof NavGrid) {
            grid = `${space.columns} × ${space.rows} cells`;
        } else if (space) {
            grid = `${space.nodeCount} nodes`;
        }

        return `pathfinding: ${this.#agents.count} agents · ${this.queue.pending} searching · ${grid}`;
    }

    #drawDebug(g: Graphics): void {
        const space = this.#space;

        if (this.debug.grid && space instanceof NavGrid) {
            drawNavGrid(g, space, { blocked: "#4d648280", lines: "#ffffff10" });
        }

        if (this.debug.paths) {
            this.forEachPath((path: readonly Vec2Like[]): void => {
                drawPath(g, path, { color: "#ffd166", width: 1.5 });
            });
        }
    }
}

/** The settings of the grid made from the World, out of those of the system. */
function gridOptions(options: PathfindingOptions): NavGridWorldOptions {
    const {
        grid: _grid,
        sync: _sync,
        budget: _budget,
        diagonal: _diagonal,
        algorithm: _algorithm,
        debug: _debug,
        ...rest
    } = options;
    return rest;
}

/**
 * Agents that find their way in a World: entities with a {@link PathAgent} get their path searched in turn (a budget
 * of nodes per step, phase `preUpdate`), searched again when the grid changes on what is left of it, and walked at
 * `PathAgent.speed` (or by `followPath()` of a `Steering`). Without `grid`, the grid is made from the static colliders
 * of the World and kept up to date as they come, move or go: no map to write.
 * ```
 * const pathfinding = createPathfinding(world);
 * hero.add(PathAgent, { speed: 120, radius: 8, target: { x: 400, y: -120 } });
 * ```
 */
export function createPathfinding(world: World, options: PathfindingOptions = {}): Pathfinding {
    return new Pathfinding(world, options);
}
