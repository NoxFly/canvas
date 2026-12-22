/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Entities of a World steered by their behaviors: the system of `createSteering`. It writes `Velocity` (the velocity
 * of the center of mass) in the `update` phase; the World (`#move`) or the physics engine moves the entity after.
 */
import { Vec2 } from "../core/geometry/vec2";
import { SpatialHash } from "../core/spatial/spatial-hash";
import { PathAgent, worldSpaces } from "../pathfinding/path-agent";
import type { Graphics } from "../render/graphics";
import { Body, BodyType, Transform, Velocity } from "../world/builtins";
import type { Entity } from "../world/entity";
import type { Query } from "../world/query";
import type { World } from "../world/world";
import { neighborRadius, type SteeringBehavior } from "./behaviors";
import {
    computeSteering,
    type NeighborSource,
    type SteeringAgent,
    type SteeringCombine,
    type SteeringContext,
    type SteeringState,
} from "./compute-steering";
import { registerSteeringCodec } from "./steering-codec";
import { type SteeredAgent, Steering, steeredWorlds } from "./steering-component";
import { drawSteering, type SteeringDrawOptions } from "./steering-debug";
import { type AvoidOptions, WorldObstacles } from "./world-obstacles";

/** Settings of {@link createSteering}. */
export interface SteeringSystemOptions {
    /** Side of the cells that find the neighbors. Default: twice the largest radius of neighbors of the behaviors. */
    cellSize?: number;
    /** Which colliders `avoidObstacles` steers around. Default: those of static and kinematic bodies. */
    avoid?: AvoidOptions;
    /** What F3 draws (see `drawSteering`); `false` for nothing. Default: velocities and forces. */
    debug?: SteeringDrawOptions | false;
}

const NO_BEHAVIORS: SteeringBehavior[] = [];
const ALL_GROUPS = 0xffffffff;

/** An entity as the steering sees it: its numbers copied at the start of each step, its force kept for the drawings. */
export class SteeringView implements SteeringAgent, SteeredAgent {
    /** The entity, by slot. */
    public readonly entity: number;
    public readonly generation: number;
    public readonly position = new Vec2();
    public readonly velocity = new Vec2();
    /** The steering force of the last step. */
    public readonly force = new Vec2();
    public maxSpeed = 100;
    public maxForce = 200;
    public radius = 0;
    public group = 1;
    public mask = ALL_GROUPS;
    public rotation = 0;
    public combine: SteeringCombine = "weighted";
    public behaviors: readonly SteeringBehavior[] = NO_BEHAVIORS;
    public state: SteeringState = { wanderAngle: 0, path: null, pathIndex: 0 };

    public constructor(entity: number, generation: number) {
        this.entity = entity;
        this.generation = generation;
    }
}

/**
 * The entities with a {@link Steering} in a World, steered at every step. Made by {@link createSteering}.
 */
export class SteeringSystem implements NeighborSource {
    public readonly world: World;
    /** What F3 draws; `false` for nothing. */
    public debug: SteeringDrawOptions | false;
    readonly #agents: Query;
    readonly #views: (SteeringView | undefined)[] = [];
    readonly #active: SteeringView[] = [];
    readonly #obstacles: WorldObstacles;
    readonly #cellSize: number | undefined;
    readonly #context: SteeringContext = { dt: 0, neighbors: null, path: null, field: null, obstacles: null };
    readonly #undo: (() => void)[] = [];
    #hash: SpatialHash<SteeringView> | null = null;

    /** The line of sight on the grid of `createPathfinding`, for `followPath`. */
    readonly #sight = (ax: number, ay: number, bx: number, by: number, radius: number): boolean => {
        const space = worldSpaces.get(this.world)?.grid;
        const cost = space?.segmentCost?.(ax, ay, bx, by, radius) ?? 0;
        return cost !== Number.POSITIVE_INFINITY;
    };

    public constructor(world: World, options: SteeringSystemOptions = {}) {
        this.world = world;
        this.debug = options.debug ?? {};
        this.#cellSize = options.cellSize;
        this.#agents = world.query([Transform, Steering]);
        this.#obstacles = new WorldObstacles(world, options.avoid);
        this.#context.obstacles = this.#obstacles;
        registerSteeringCodec();
        steeredWorlds.set(world, this);
        this.#undo.push(world.addSystem((dt: number): void => this.#step(dt), { phase: "update" }));
        this.#undo.push(
            world.addDebugOverlay({
                info: (): readonly string[] => [`steering: ${this.#active.length} agents`],
                draw: (g: Graphics): void => {
                    if (this.debug !== false) {
                        drawSteering(g, this.#active, this.debug);
                    }
                },
            }),
        );
    }

    /** The agents of the last step, as the steering saw them (position, velocity, force…). */
    public get agents(): readonly SteeringView[] {
        return this.#active;
    }

    /** How an entity is steered at the last step, `null` when it has no `Steering`. */
    public agentOf(entity: Entity | number): SteeringView | null {
        const e = typeof entity === "number" ? entity : entity.index;
        const view = this.#views[e];

        if (!view || view.generation !== this.world.generation(e) || !this.world.has(e, Steering)) {
            return null;
        }

        return view;
    }

    /** The agents within `radius` of (x, y), as they were at the start of the last step, appended to `out`. */
    public queryRadius(x: number, y: number, radius: number, out: SteeringAgent[] = []): SteeringAgent[] {
        this.#hash?.queryRadius(x, y, radius, out as SteeringView[]);
        return out;
    }

    /** Takes the system away from its World. */
    public destroy(): void {
        for (const undo of this.#undo.splice(0)) {
            undo();
        }

        if (steeredWorlds.get(this.world) === this) {
            steeredWorlds.delete(this.world);
        }
    }

    // ── the step ─────────────────────────────────────────────────────────

    #step(dt: number): void {
        const world = this.world;
        const active = this.#active;
        active.length = 0;

        this.#agents.forEach((e: number): void => {
            active.push(this.#read(e));
        });

        this.#rebuild();
        this.#obstacles.invalidate();
        const context = this.#context;
        context.dt = dt;
        context.neighbors = this.#hash ? this : null;
        context.sight = worldSpaces.has(world) ? this.#sight : null;
        const paths = world.fields(PathAgent).path;
        const ways = worldSpaces.get(world);

        for (const view of active) {
            const walker = world.has(view.entity, PathAgent);
            context.path = walker ? (paths[view.entity] ?? null) : null;
            context.field = walker && ways ? ways.fieldOf(view.entity) : null;
            computeSteering(view, view.behaviors, context, view.force);
        }

        context.path = null;
        context.field = null;

        for (const view of active) {
            this.#write(view, dt);
        }
    }

    /** The view of an entity, its numbers copied from the components. */
    #read(e: number): SteeringView {
        const world = this.world;
        const generation = world.generation(e);
        let view = this.#views[e];

        if (!view || view.generation !== generation) {
            view = new SteeringView(e, generation);
            this.#views[e] = view;
        }

        if (!world.has(e, Velocity)) {
            world.add(e, Velocity);
        }

        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const s = world.fields(Steering);
        view.position.set(t.x[e] as number, t.y[e] as number);
        view.velocity.set(v.x[e] as number, v.y[e] as number);
        view.rotation = t.rotation[e] as number;
        view.maxSpeed = s.maxSpeed[e] as number;
        view.maxForce = s.maxForce[e] as number;
        view.radius = s.radius[e] as number;
        view.group = s.group[e] as number;
        view.mask = s.mask[e] as number;
        view.combine = s.combine[e] ?? "weighted";
        view.behaviors = s.behaviors[e] ?? NO_BEHAVIORS;
        return view;
    }

    /** The neighbors: a spatial hash of the agents, rebuilt at every step. */
    #rebuild(): void {
        let cellSize = this.#cellSize ?? 0;

        if (this.#cellSize === undefined) {
            for (const view of this.#active) {
                for (const behavior of view.behaviors) {
                    cellSize = Math.max(cellSize, neighborRadius(behavior));
                }
            }

            cellSize *= 2;
        }

        if (!(cellSize > 0)) {
            this.#hash = null;
            return;
        }

        if (this.#hash?.cellSize === cellSize) {
            this.#hash.clear();
        } else {
            this.#hash = new SpatialHash<SteeringView>(cellSize);
        }

        for (const view of this.#active) {
            this.#hash.insert(view.position.x, view.position.y, view);
        }
    }

    /** Adds the force to the velocity (cut to `maxSpeed`), writes it, and turns the entity toward it. */
    #write(view: SteeringView, dt: number): void {
        const world = this.world;
        const e = view.entity;

        if (!world.isAlive(e)) {
            return;
        }

        const velocity = view.velocity;
        velocity.x += view.force.x * dt;
        velocity.y += view.force.y * dt;
        velocity.limit(view.maxSpeed);
        const v = world.fields(Velocity);
        v.x[e] = velocity.x;
        v.y[e] = velocity.y;
        const s = world.fields(Steering);

        if (s.face[e] === 1) {
            this.#turn(e, velocity, s.turnRate[e] as number, dt);
        }
    }

    /**
     * Turns toward the velocity, `turnRate` at most: by `Velocity.angular` for a body that turns (the engine turns
     * it), by `Transform.rotation` otherwise.
     */
    #turn(e: number, velocity: Vec2, turnRate: number, dt: number): void {
        const world = this.world;
        const t = world.fields(Transform);
        const v = world.fields(Velocity);
        const turns = world.has(e, Body) && this.#turnsByItself(e);

        if (velocity.x * velocity.x + velocity.y * velocity.y < 1e-12) {
            if (turns) {
                v.angular[e] = 0;
            }

            return;
        }

        const rotation = t.rotation[e] as number;
        const wanted = Math.atan2(velocity.y, velocity.x);
        // the shortest way round, in (-π, π]
        let delta = wanted - rotation;
        delta -= Math.ceil((delta - Math.PI) / (2 * Math.PI)) * 2 * Math.PI;
        const most = turnRate * dt;
        const turn = Math.abs(delta) <= most ? delta : Math.sign(delta) * most;

        if (turns) {
            v.angular[e] = dt > 0 ? turn / dt : 0;
            return;
        }

        t.rotation[e] = rotation + turn;
    }

    /** True for a body the engine turns: dynamic or kinematic, its rotation not locked. */
    #turnsByItself(e: number): boolean {
        const b = this.world.fields(Body);
        return b.type[e] !== BodyType.Static && b.lockRotation[e] !== 1;
    }
}

/**
 * Steers the entities that have a {@link Steering} (phase `update`): the force of their behaviors, then `Velocity`
 * (cut to `maxSpeed`) and their rotation (`face`, `turnRate`). Neighbors are found by a spatial hash rebuilt at every
 * step; `avoidObstacles` also steers around the colliders of the World (by a ray against their exact shape); a
 * `followPath()` without a path follows the path of the entity's `PathAgent`. A body is moved by the physics engine,
 * which stops it at the walls.
 * ```
 * createSteering(world);
 * world.spawn({ x: 0, y: 0, shape: { type: "circle", radius: 6 } })
 *     .add(Steering, { maxSpeed: 90, behaviors: [wander(), avoidObstacles()] });
 * ```
 */
export function createSteering(world: World, options: SteeringSystemOptions = {}): SteeringSystem {
    return new SteeringSystem(world, options);
}
