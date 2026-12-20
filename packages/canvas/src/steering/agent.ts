/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { Vec2 } from "../core/geometry/vec2";
import type { SteeringBehavior } from "./behaviors";
import {
    computeSteering,
    type NeighborSource,
    type SteeringAgent,
    type SteeringCombine,
    type SteeringContext,
    type SteeringState,
} from "./compute-steering";

/** Settings of an {@link Agent}. */
export interface AgentOptions {
    /** Start position. Default (0, 0). */
    x?: number;
    y?: number;
    /** Start velocity. Default (0, 0). */
    vx?: number;
    vy?: number;
    /** Top speed, in world units per second. Default 100. */
    maxSpeed?: number;
    /** Top steering force, in world units per second² (there is no mass). Default 200. */
    maxForce?: number;
    /** Size, for `avoidObstacles` and the drawings. Default 0. */
    radius?: number;
    /** Bits of the groups it belongs to. Default 1. */
    group?: number;
    /** Bits of the groups whose agents count as its neighbors. Default all. */
    mask?: number;
    /** Default none. */
    behaviors?: SteeringBehavior[];
    /** Default `"weighted"`. */
    combine?: SteeringCombine;
    /** Turns `rotation` toward the velocity while it moves. Default `true`. */
    face?: boolean;
    /** The fastest `rotation` turns, in radians per second. Default `Infinity`: at once. */
    turnRate?: number;
    /** The way it faces, in radians. Default 0. */
    rotation?: number;
}

/**
 * Something that steers itself: a position, a velocity, and behaviors that say where to go. `update(dt)` computes the
 * steering force, adds it to the velocity (cut to `maxSpeed`), then moves. Many agents that see each other go in a
 * {@link Crowd}.
 *
 * ```js
 * const fly = new Agent({ maxSpeed: 160, maxForce: 400, behaviors: [arrive(input.pointer.world)] });
 * fly.update(dt);
 * ```
 */
export class Agent implements SteeringAgent {
    public readonly position: Vec2;
    public readonly velocity: Vec2;
    /** The steering force of the last step, in world units per second². */
    public readonly force = new Vec2();
    public maxSpeed: number;
    public maxForce: number;
    public radius: number;
    public group: number;
    public mask: number;
    public behaviors: SteeringBehavior[];
    public combine: SteeringCombine;
    public face: boolean;
    public turnRate: number;
    public rotation: number;
    public state: SteeringState = { wanderAngle: 0, path: null, pathIndex: 0 };
    /** Free room for your own data (a color, a name…). */
    public data: unknown = null;
    readonly #context: SteeringContext = { dt: 0, neighbors: null };

    public constructor(options: AgentOptions = {}) {
        this.position = new Vec2(options.x ?? 0, options.y ?? 0);
        this.velocity = new Vec2(options.vx ?? 0, options.vy ?? 0);
        this.maxSpeed = options.maxSpeed ?? 100;
        this.maxForce = options.maxForce ?? 200;
        this.radius = options.radius ?? 0;
        this.group = options.group ?? 1;
        this.mask = options.mask ?? 0xffffffff;
        this.behaviors = options.behaviors ?? [];
        this.combine = options.combine ?? "weighted";
        this.face = options.face ?? true;
        this.turnRate = options.turnRate ?? Number.POSITIVE_INFINITY;
        this.rotation = options.rotation ?? 0;
    }

    /** One step: {@link Agent.steer}, then {@link Agent.move}. `neighbors` is where `flock` and its kin look. */
    public update(dt: number, neighbors: NeighborSource | null = null): this {
        this.steer(dt, neighbors);
        return this.move(dt);
    }

    /** Computes the steering force of this step into {@link Agent.force}, without moving. */
    public steer(dt: number, neighbors: NeighborSource | null = null): this {
        this.#context.dt = dt;
        this.#context.neighbors = neighbors;
        computeSteering(this, this.behaviors, this.#context, this.force);
        return this;
    }

    /** Adds the force to the velocity (cut to `maxSpeed`), moves, and turns toward the velocity. */
    public move(dt: number): this {
        this.velocity.x += this.force.x * dt;
        this.velocity.y += this.force.y * dt;
        this.velocity.limit(this.maxSpeed);
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;

        if (this.face) {
            this.#turn(dt);
        }

        return this;
    }

    #turn(dt: number): void {
        const vx = this.velocity.x;
        const vy = this.velocity.y;

        if (vx * vx + vy * vy < 1e-12) {
            return;
        }

        const wanted = Math.atan2(vy, vx);
        // the shortest way round, in (-π, π]
        let delta = wanted - this.rotation;
        delta -= Math.ceil((delta - Math.PI) / (2 * Math.PI)) * 2 * Math.PI;
        const most = this.turnRate * dt;

        if (Math.abs(delta) <= most) {
            this.rotation = wanted;
            return;
        }

        this.rotation += Math.sign(delta) * most;
    }
}
