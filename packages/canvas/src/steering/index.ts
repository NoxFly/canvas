/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/steering`: agents that move in a believable way (Reynolds' steering behaviors). Behaviors are plain
 * data (`seek`, `flee`, `arrive`, `pursue`, `evade`, `wander`, `followPath`, `avoidObstacles`, `separation`,
 * `alignment`, `cohesion`, `flock`, `stayWithin`, `custom`), combined by weight or by priority (`computeSteering`),
 * moved by an `Agent`, or by a `Crowd` whose agents see each other; `drawSteering` and `SteeringHelper` show it all.
 * In a World, entities with a `Steering` are steered by `createSteering`, which writes their `Velocity`. Without side
 * effects; nothing of the core grows.
 */
export type { AgentOptions } from "./agent";
export { Agent } from "./agent";
export type {
    AlignmentBehavior,
    ArriveBehavior,
    ArriveOptions,
    AvoidObstaclesBehavior,
    AvoidObstaclesOptions,
    CircleObstacle,
    CohesionBehavior,
    CustomBehavior,
    CustomSteering,
    EvadeBehavior,
    EvadeOptions,
    FleeBehavior,
    FleeOptions,
    FlockBehavior,
    FlockOptions,
    FollowFieldBehavior,
    FollowFieldOptions,
    FollowPathBehavior,
    FollowPathOptions,
    NeighborOptions,
    PursueBehavior,
    PursueOptions,
    SeekBehavior,
    SegmentObstacle,
    SeparationBehavior,
    StayWithinBehavior,
    StayWithinOptions,
    SteeringBehavior,
    SteeringBehaviorType,
    SteeringTarget,
    WanderBehavior,
    WanderOptions,
    WeightOptions,
} from "./behaviors";
export {
    alignment,
    arrive,
    avoidObstacles,
    cohesion,
    custom,
    evade,
    flee,
    flock,
    followField,
    followPath,
    pursue,
    seek,
    separation,
    stayWithin,
    wander,
} from "./behaviors";
export type {
    NeighborSource,
    SteeringAgent,
    SteeringCombine,
    SteeringContext,
    SteeringState,
} from "./compute-steering";
export { computeSteering } from "./compute-steering";
export type { CrowdOptions } from "./crowd";
export { Crowd } from "./crowd";
export type { Feeler, ObstacleHit, ObstacleSource } from "./obstacles";
export type { SteeredAgent } from "./steering-component";
export { Steering } from "./steering-component";
export type { SteeringDrawOptions, SteeringSource } from "./steering-debug";
export { drawSteering, SteeringHelper } from "./steering-debug";
export type { SteeringSystemOptions } from "./steering-system";
export { createSteering, SteeringSystem, SteeringView } from "./steering-system";
export type { AvoidOptions } from "./world-obstacles";
