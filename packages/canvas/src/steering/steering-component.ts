/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent, type Ref } from "../world/component";
import type { SteeringBehavior } from "./behaviors";
import type { SteeringCombine } from "./compute-steering";

/**
 * An entity steered by its behaviors (`createSteering(world)`): the system computes their force at every step, adds
 * it to the velocity (cut to `maxSpeed`) and writes `Velocity`; the World moves it, or the physics engine with its
 * contacts when it has a `Body`. The behaviors are data: they are saved with the entity.
 * ```
 * entity.add(Steering, { maxSpeed: 80, maxForce: 300, radius: 8, behaviors: [followPath(), separation({ radius: 20 })] });
 * ```
 */
export const Steering = defineComponent(
    "Steering",
    {
        /** Top speed, in world units per second. Default 100. */
        maxSpeed: "f32",
        /** Top steering force, in world units per second² (no mass). Default 200. */
        maxForce: "f32",
        /** Size, for `avoidObstacles` and the drawings. Default 0. */
        radius: "f32",
        /** Bits of the groups it belongs to. Default 1. */
        group: "u32",
        /** Bits of the groups whose agents count as its neighbors. Default all. */
        mask: "u32",
        /** 1 (default): turns toward its velocity while it moves. */
        face: "u8",
        /** The fastest it turns, in radians per second. Default `Infinity`: at once. */
        turnRate: "f32",
        /** `"weighted"` (default) or `"priority"`. */
        combine: "ref" as Ref<SteeringCombine>,
        /** The behaviors, as data (`seek(target)`, `followPath()`…). */
        behaviors: "ref" as Ref<SteeringBehavior[]>,
    },
    {
        maxSpeed: 100,
        maxForce: 200,
        group: 1,
        mask: 0xffffffff,
        face: 1,
        turnRate: Number.POSITIVE_INFINITY,
    },
);

/** The agents of each World steered by `createSteering`, for `new SteeringHelper(world)`. @internal */
export const steeredWorlds = new WeakMap<object, { readonly agents: Iterable<SteeredAgent> }>();

/** What the drawings read of an agent: an {@link Agent}, or an entity seen by `createSteering`. */
export interface SteeredAgent {
    readonly position: { readonly x: number; readonly y: number };
    readonly velocity: { readonly x: number; readonly y: number };
    /** The steering force of the last step. */
    readonly force: { readonly x: number; readonly y: number };
    readonly maxSpeed: number;
    readonly maxForce: number;
    readonly radius: number;
    readonly rotation: number;
    readonly behaviors: readonly SteeringBehavior[];
    readonly state: { readonly wanderAngle: number };
}
