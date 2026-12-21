/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { RectLike } from "../core/geometry/rect";
import type { Vec2Like } from "../core/geometry/vec-like";
import type { Vec2 } from "../core/geometry/vec2";
import type { VectorField } from "../pathfinding/flow-field";
import type { NavGrid } from "../pathfinding/nav-grid";
import type { SteeringAgent, SteeringContext } from "./compute-steering";

/**
 * What a behavior steers toward or away from, read again at every step: a point (`input.pointer.world` stays live),
 * an entity of the World (its `vx` / `vy` foreseen by `pursue` and `evade`; nothing once it is destroyed), anything
 * with a `position` (an {@link Agent}; its `velocity`, when it has one, is what `pursue` and `evade` foresee), or a
 * function that gives a point, `null` for "nothing this step" (a function is not serializable).
 */
export type SteeringTarget =
    Vec2Like | { readonly position: Vec2Like; readonly velocity?: Vec2Like } | (() => Vec2Like | null);

/** A round obstacle for {@link avoidObstacles}: a rock, a tree, a pillar. */
export interface CircleObstacle {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
}

/** A wall for {@link avoidObstacles}: the segment from `a` to `b`, avoided from both sides. */
export interface SegmentObstacle {
    readonly a: Vec2Like;
    readonly b: Vec2Like;
}

/**
 * A function of {@link custom}: writes into `out` the force it wants (world units per second², before its weight),
 * leaves it at zero for none.
 */
export type CustomSteering = (agent: SteeringAgent, context: SteeringContext, out: Vec2) => void;

/** Settings shared by every behavior. */
export interface WeightOptions {
    /** How much the behavior counts against the others. Default 1. */
    weight?: number;
}

/** Drives toward the target at full speed (it overshoots: see {@link arrive}). */
export interface SeekBehavior extends WeightOptions {
    readonly type: "seek";
    target: SteeringTarget | null;
}

export interface FleeOptions extends WeightOptions {
    /** Flees only from a target closer than this. Default `Infinity`: always. */
    panicDistance?: number;
}

/** Drives away from the target at full speed. */
export interface FleeBehavior extends FleeOptions {
    readonly type: "flee";
    target: SteeringTarget | null;
}

export interface ArriveOptions extends WeightOptions {
    /** Slows down linearly from this distance of the target. Default 100. */
    slowRadius?: number;
    /** Stops within this distance of the target. Default 2. */
    stopRadius?: number;
}

/**
 * Drives toward the target and stops on it without overshooting: never faster than the speed from which `maxForce`
 * can still stop the agent on the target.
 */
export interface ArriveBehavior extends ArriveOptions {
    readonly type: "arrive";
    target: SteeringTarget | null;
}

export interface PursueOptions extends WeightOptions {
    /** The farthest ahead the motion of the target is foreseen, in seconds. Default 1. */
    maxPrediction?: number;
}

/** Seeks where the target will be: its position plus its velocity times the time to reach it. */
export interface PursueBehavior extends PursueOptions {
    readonly type: "pursue";
    target: SteeringTarget | null;
}

export interface EvadeOptions extends PursueOptions {
    /** Evades only a target closer than this. Default `Infinity`: always. */
    panicDistance?: number;
}

/** Flees from where the target will be. */
export interface EvadeBehavior extends EvadeOptions {
    readonly type: "evade";
    target: SteeringTarget | null;
}

export interface WanderOptions extends WeightOptions {
    /** Radius of the circle the wander point moves on. Default 30. */
    radius?: number;
    /** How far ahead of the agent that circle is. Default 60. */
    distance?: number;
    /** How fast the wander point drifts on its circle, in radians per square root of second. Default 4. */
    jitter?: number;
}

/**
 * Seeks a point that drifts at random on a circle ahead of the agent (Reynolds): a smooth, aimless walk. Its random
 * numbers come from `random()` of the core: `randomSeed()` makes it the same every time.
 */
export interface WanderBehavior extends WanderOptions {
    readonly type: "wander";
}

export interface FollowPathOptions extends WeightOptions {
    /** How far from the line of the path the agent may drift before it steers back. Default 10. */
    radius?: number;
    /** Goes back to the first point after the last one. Default `false`: arrives on the last one. */
    loop?: boolean;
}

/**
 * Follows a path (as `findPath` gives it) the way of Reynolds: the agent looks where it will be in a moment, and
 * steers back toward a point further along the path when that is out of the corridor; it arrives on the last point.
 * Without a path (`null`), an entity of the World follows the path of its `PathAgent` (`createSteering`).
 */
export interface FollowPathBehavior extends FollowPathOptions {
    readonly type: "followPath";
    path: readonly Vec2Like[] | null;
}

export interface FollowFieldOptions extends WeightOptions {
    /**
     * Slows down within this distance of the goal, for a field that knows its distance (a `FlowField`: its cost to
     * the nearest target). Default 0: full speed until the field says stop.
     */
    slowRadius?: number;
}

/**
 * Moves along a field of directions at full speed: a `FlowField` of `@noxfly/canvas/pathfinding` (the way to its
 * targets, (0, 0) at a target: the agent stops), or any `VectorField` (a field of noise). Without a field
 * (`null`), an entity of the World follows the field of its group (`pathfinding.moveGroup`). Not serializable with
 * a field: give it again after loading.
 */
export interface FollowFieldBehavior extends FollowFieldOptions {
    readonly type: "followField";
    field: VectorField | null;
}

export interface AvoidObstaclesOptions extends WeightOptions {
    /** Round obstacles, read again at every step (they may move). */
    obstacles?: readonly CircleObstacle[];
    /** Walls, read again at every step. */
    segments?: readonly SegmentObstacle[];
    /** A grid whose blocked cells (and outside) are walls, from `@noxfly/canvas/pathfinding`. */
    grid?: NavGrid | null;
    /** How far ahead the agent looks, in seconds of travel at its current speed. Default 0.6. */
    lookAhead?: number;
    /** In a World (`createSteering`): the colliders of the World too, as `createSteering` chooses them. Default `true`. */
    colliders?: boolean;
}

/**
 * Turns away from what lies ahead: the agent (its `radius` included) is swept along its velocity, and the nearest
 * obstacle hit pushes it sideways, the harder the closer.
 */
export interface AvoidObstaclesBehavior extends AvoidObstaclesOptions {
    readonly type: "avoidObstacles";
}

export interface NeighborOptions extends WeightOptions {
    /** Neighbors farther than this are ignored. Default 50. */
    radius?: number;
}

/** Moves away from the neighbors, the closer ones counting more. */
export interface SeparationBehavior extends NeighborOptions {
    readonly type: "separation";
}

/** Heads the way the neighbors go. */
export interface AlignmentBehavior extends NeighborOptions {
    readonly type: "alignment";
}

/** Moves toward the center of the neighbors. */
export interface CohesionBehavior extends NeighborOptions {
    readonly type: "cohesion";
}

export interface FlockOptions extends NeighborOptions {
    /** Neighbors closer than this push away. Default half of `radius`. */
    separationRadius?: number;
    /** Weight of the separation. Default 1.5. */
    separation?: number;
    /** Weight of the alignment. Default 1. */
    alignment?: number;
    /** Weight of the cohesion. Default 1. */
    cohesion?: number;
}

/** Separation, alignment and cohesion at once, over one search of the neighbors: the boids of Reynolds. */
export interface FlockBehavior extends FlockOptions {
    readonly type: "flock";
}

export interface StayWithinOptions extends WeightOptions {
    /** Starts to turn back this far from the edges. Default 50. */
    margin?: number;
}

/** Turns back before the edges of a rectangle of the world, the harder the closer. */
export interface StayWithinBehavior extends StayWithinOptions {
    readonly type: "stayWithin";
    rect: RectLike;
}

/** A force of your own (not serializable). */
export interface CustomBehavior extends WeightOptions {
    readonly type: "custom";
    compute: CustomSteering;
}

/**
 * A steering behavior: plain data (`{ type: "seek", target, weight }`), made by the functions of the same name.
 * Except `custom` and targets given as functions, it goes through `JSON.stringify` and back.
 */
export type SteeringBehavior =
    | SeekBehavior
    | FleeBehavior
    | ArriveBehavior
    | PursueBehavior
    | EvadeBehavior
    | WanderBehavior
    | FollowPathBehavior
    | FollowFieldBehavior
    | AvoidObstaclesBehavior
    | SeparationBehavior
    | AlignmentBehavior
    | CohesionBehavior
    | FlockBehavior
    | StayWithinBehavior
    | CustomBehavior;

/** The name of a kind of behavior: `"seek"`, `"flock"`… */
export type SteeringBehaviorType = SteeringBehavior["type"];

/** Drives toward `target` at full speed. */
export function seek(target: SteeringTarget | null, options: WeightOptions = {}): SeekBehavior {
    return { type: "seek", target, weight: options.weight ?? 1 };
}

/** Drives away from `target` at full speed, within `panicDistance`. */
export function flee(target: SteeringTarget | null, options: FleeOptions = {}): FleeBehavior {
    return {
        type: "flee",
        target,
        panicDistance: options.panicDistance ?? Number.POSITIVE_INFINITY,
        weight: options.weight ?? 1,
    };
}

/** Drives toward `target` and stops on it, slowing down from `slowRadius`. */
export function arrive(target: SteeringTarget | null, options: ArriveOptions = {}): ArriveBehavior {
    return {
        type: "arrive",
        target,
        slowRadius: options.slowRadius ?? 100,
        stopRadius: options.stopRadius ?? 2,
        weight: options.weight ?? 1,
    };
}

/** Seeks where `target` will be. */
export function pursue(target: SteeringTarget | null, options: PursueOptions = {}): PursueBehavior {
    return { type: "pursue", target, maxPrediction: options.maxPrediction ?? 1, weight: options.weight ?? 1 };
}

/** Flees from where `target` will be. */
export function evade(target: SteeringTarget | null, options: EvadeOptions = {}): EvadeBehavior {
    return {
        type: "evade",
        target,
        maxPrediction: options.maxPrediction ?? 1,
        panicDistance: options.panicDistance ?? Number.POSITIVE_INFINITY,
        weight: options.weight ?? 1,
    };
}

/** An aimless, smooth walk. */
export function wander(options: WanderOptions = {}): WanderBehavior {
    return {
        type: "wander",
        radius: options.radius ?? 30,
        distance: options.distance ?? 60,
        jitter: options.jitter ?? 4,
        weight: options.weight ?? 1,
    };
}

/**
 * Follows `path`, a list of world points. Without one (`followPath()`, `followPath({ radius: 4 })`), an entity of the
 * World follows the path of its `PathAgent`.
 */
export function followPath(
    path: readonly Vec2Like[] | null | FollowPathOptions = null,
    options: FollowPathOptions = {},
): FollowPathBehavior {
    const list = path === null || Array.isArray(path) ? (path as readonly Vec2Like[] | null) : null;
    const settings = list === null && path !== null ? (path as FollowPathOptions) : options;

    return {
        type: "followPath",
        path: list,
        radius: settings.radius ?? 10,
        loop: settings.loop ?? false,
        weight: settings.weight ?? 1,
    };
}

/**
 * Follows `field` (a `FlowField`, any `VectorField`). Without one (`followField()`, `followField({ slowRadius })`),
 * an entity of the World follows the field of its group, sent by `pathfinding.moveGroup`.
 */
export function followField(
    field: VectorField | null | FollowFieldOptions = null,
    options: FollowFieldOptions = {},
): FollowFieldBehavior {
    const given = field !== null && typeof (field as VectorField).sample === "function";
    const settings = given || field === null ? options : (field as FollowFieldOptions);

    return {
        type: "followField",
        field: given ? (field as VectorField) : null,
        slowRadius: settings.slowRadius ?? 0,
        weight: settings.weight ?? 1,
    };
}

/** Turns away from circles, segments and the walls of a grid ahead. */
export function avoidObstacles(options: AvoidObstaclesOptions = {}): AvoidObstaclesBehavior {
    return {
        type: "avoidObstacles",
        obstacles: options.obstacles ?? [],
        segments: options.segments ?? [],
        grid: options.grid ?? null,
        lookAhead: options.lookAhead ?? 0.6,
        colliders: options.colliders ?? true,
        weight: options.weight ?? 1,
    };
}

/** Moves away from the neighbors. */
export function separation(options: NeighborOptions = {}): SeparationBehavior {
    return { type: "separation", radius: options.radius ?? 50, weight: options.weight ?? 1 };
}

/** Heads the way the neighbors go. */
export function alignment(options: NeighborOptions = {}): AlignmentBehavior {
    return { type: "alignment", radius: options.radius ?? 50, weight: options.weight ?? 1 };
}

/** Moves toward the center of the neighbors. */
export function cohesion(options: NeighborOptions = {}): CohesionBehavior {
    return { type: "cohesion", radius: options.radius ?? 50, weight: options.weight ?? 1 };
}

/** Separation, alignment and cohesion, over one search of the neighbors. */
export function flock(options: FlockOptions = {}): FlockBehavior {
    const radius = options.radius ?? 50;

    return {
        type: "flock",
        radius,
        separationRadius: options.separationRadius ?? radius / 2,
        separation: options.separation ?? 1.5,
        alignment: options.alignment ?? 1,
        cohesion: options.cohesion ?? 1,
        weight: options.weight ?? 1,
    };
}

/** Turns back before the edges of `rect`. */
export function stayWithin(rect: RectLike, options: StayWithinOptions = {}): StayWithinBehavior {
    return { type: "stayWithin", rect, margin: options.margin ?? 50, weight: options.weight ?? 1 };
}

/** A force of your own, computed by `compute(agent, context, out)` (not serializable). */
export function custom(compute: CustomSteering, options: WeightOptions = {}): CustomBehavior {
    return { type: "custom", compute, weight: options.weight ?? 1 };
}

/** The farthest a behavior looks for neighbors, 0 when it does not. */
export function neighborRadius(behavior: SteeringBehavior): number {
    switch (behavior.type) {
        case "separation":
        case "alignment":
        case "cohesion":
        case "flock":
            return behavior.radius ?? 50;
        default:
            return 0;
    }
}
