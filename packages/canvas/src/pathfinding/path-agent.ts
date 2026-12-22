/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Vec2Like } from "../core/geometry/vec-like";
import type { Vec2 } from "../core/geometry/vec2";
import { defineComponent, type Ref } from "../world/component";
import type { VectorField } from "./flow-field";
import type { SearchSpace } from "./search-space";

/** Where an agent of `createPathfinding` is, as the numbers of {@link PathAgent.status}. */
export const PathAgentStatus = {
    /** No target. */
    Idle: 0,
    /** Its first path is being searched. */
    Pending: 1,
    /** On its way (a new path may be searched meanwhile, when the grid changed). */
    Moving: 2,
    /** At its target. */
    Arrived: 3,
    /** No path to its target: tried again when the grid changes. */
    Unreachable: 4,
} as const;

export type PathAgentStatus = (typeof PathAgentStatus)[keyof typeof PathAgentStatus];

/**
 * An entity that finds its way to `target` through the grid of `createPathfinding(world)`: the path is searched in
 * turn (a budget of nodes per step), searched again when the grid changes on what is left of it, and walked at
 * `speed` when the entity has no `Steering` (`followPath()` walks it otherwise). Set `target` (a point read at every
 * step, or an entity to follow), or call `pathfinding.moveTo(entity, point)`.
 */
export const PathAgent = defineComponent(
    "PathAgent",
    {
        /** Where to go: a point (read again at every step: it may move) or an entity; `null` to stop. */
        target: "ref" as Ref<Vec2Like | null>,
        /** `PathAgentStatus`: set by the system. */
        status: "u8",
        /** Units per second when the system moves the entity itself; 0 (default) to leave it to `Steering`. */
        speed: "f32",
        /** Size of the agent: cells with less room around them are avoided. Default 0. */
        radius: "f32",
        /** How close to a point of the path counts as reached. Default 4. */
        reach: "f32",
        /** 1 (default): straight lines where nothing is in the way; 0: from cell to cell. */
        smooth: "u8",
        /** 1: a target out of reach gives a path to the nearest cell instead of `Unreachable`. Default 0. */
        nearest: "u8",
        /** Seconds between two searches of a path even when the grid does not change; 0 (default): never. */
        repath: "f32",
        /** The path being walked (world points), set by the system, never saved. */
        path: "ref" as Ref<Vec2[] | null>,
        /** The point of `path` the agent walks to. */
        index: "u32",
        /** That point, in world units. */
        nextX: "f64",
        nextY: "f64",
    },
    { reach: 4, smooth: 1 },
    { transient: ["path", "index", "nextX", "nextY"] },
);

/**
 * The space each World's `createPathfinding` searches, for the steering of its agents (line of sight), and the flow
 * field an entity sent by `moveGroup` follows. @internal
 */
export const worldSpaces = new WeakMap<
    object,
    { readonly grid: SearchSpace; fieldOf(entity: number): VectorField | null }
>();
