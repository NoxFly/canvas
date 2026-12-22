/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import { Vec2 } from "../core/geometry/vec2";
import type { VectorField } from "../pathfinding/flow-field";
import type { SteeringBehavior } from "./behaviors";
import { magnitude } from "./magnitude";
import type { ObstacleSource } from "./obstacles";
import { behaviorForce } from "./steering-forces";

/**
 * How the forces of several behaviors make one: `"weighted"` adds them, each times its weight, then cuts the sum to
 * `maxForce`; `"priority"` takes them in the order of the list and stops when `maxForce` is spent (the first ones,
 * avoiding obstacles, win over the last ones, the goal).
 */
export type SteeringCombine = "weighted" | "priority";

/** What a behavior keeps from one step to the next, for one agent. */
export interface SteeringState {
    /** Where the wander point is on its circle, in radians from the heading. */
    wanderAngle: number;
    /** The path `followPath` last followed, and the segment the agent is on. */
    path: readonly Vec2Like[] | null;
    pathIndex: number;
}

/**
 * What {@link computeSteering} reads of an agent: an {@link Agent}, or any object of that shape (a cursor over typed
 * arrays in a loop of your own).
 */
export interface SteeringAgent {
    readonly position: Vec2Like;
    readonly velocity: Vec2Like;
    /** Top speed, in world units per second. */
    maxSpeed: number;
    /** Top steering force, in world units per second² (there is no mass). */
    maxForce: number;
    /** Size of the agent, for `avoidObstacles`. Default 0. */
    radius?: number;
    /** Bits of the groups the agent belongs to. Default 1. */
    group?: number;
    /** Bits of the groups whose agents count as its neighbors. Default all. */
    mask?: number;
    /** The way it faces, in radians: its heading while it stands still. Default 0. */
    rotation?: number;
    /** Default `"weighted"`. */
    combine?: SteeringCombine;
    /** Made on the first step when missing. */
    state?: SteeringState;
}

/** Finds the agents around a point, as a `SpatialHash` or a `Quadtree` of agents does. */
export interface NeighborSource {
    /** Appends to `out` the agents within `radius` of (x, y). */
    queryRadius(x: number, y: number, radius: number, out: SteeringAgent[]): SteeringAgent[];
}

/** What {@link computeSteering} needs beyond the agent. */
export interface SteeringContext {
    /** The step, in seconds. */
    dt: number;
    /** Where neighbors are found, for `separation`, `alignment`, `cohesion` and `flock`. */
    neighbors?: NeighborSource | null;
    /** The path a `followPath` without a path of its own follows (in a World: the path of the `PathAgent`). */
    path?: readonly Vec2Like[] | null;
    /**
     * The field a `followField` without a field of its own follows, and a `followPath` without a path (in a World:
     * the field of the group sent by `moveGroup`).
     */
    field?: VectorField | null;
    /** More obstacles for `avoidObstacles` (in a World: its colliders). */
    obstacles?: ObstacleSource | null;
    /**
     * Whether an agent of `radius` can go straight from (ax, ay) to (bx, by): `followPath` heads for the next corner of
     * its path instead of a point out of sight, so that it never cuts a corner through a wall (in a World: the line of
     * sight on the grid of `createPathfinding`).
     */
    sight?: ((ax: number, ay: number, bx: number, by: number, radius: number) => boolean) | null;
}

const force = new Vec2();

/**
 * The steering force of `agent` for one step: the forces of `behaviors` combined as `agent.combine` says, cut to
 * `agent.maxForce`, written into `out` (world units per second²). Nothing is moved: add `force * dt` to the velocity
 * yourself, or let an {@link Agent} or a {@link Crowd} do it.
 */
export function computeSteering(
    agent: SteeringAgent,
    behaviors: readonly SteeringBehavior[],
    context: SteeringContext,
    out: Vec2 = new Vec2(),
): Vec2 {
    out.set(0, 0);
    const maxForce = agent.maxForce;
    const priority = agent.combine === "priority";

    for (const behavior of behaviors) {
        const weight = behavior.weight ?? 1;

        if (weight === 0) {
            continue;
        }

        behaviorForce(agent, behavior, context, force);
        const fx = force.x * weight;
        const fy = force.y * weight;

        if (fx === 0 && fy === 0) {
            continue;
        }

        if (!priority) {
            out.x += fx;
            out.y += fy;
            continue;
        }

        const left = maxForce - magnitude(out.x, out.y);
        const size = magnitude(fx, fy);

        if (size <= left) {
            out.x += fx;
            out.y += fy;
            continue;
        }

        // the budget runs out here: what is left of it goes to this behavior, none to the next ones
        if (left > 0) {
            const share = left / size;
            out.x += fx * share;
            out.y += fy * share;
        }

        break;
    }

    return out.limit(maxForce);
}
