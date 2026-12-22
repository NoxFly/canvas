/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/pathfinding`: grids of costs (`NavGrid`, from rows of text or a tile map, kept in step with it),
 * graphs of waypoints (`NavGraph`), A\* that can be spread over frames (`findPath`, `PathSearch`), smoothing, room
 * for agents of a size, Dijkstra from several targets (`distanceField`), flow fields for crowds (`flowField`), and
 * drawings to see it all. In a World, `PathAgent` entities find their way through a grid made from the static
 * colliders (`createPathfinding`), searched in turn by a `PathQueue`, or as a group along a shared flow field
 * (`moveGroup`). Without side effects; nothing of the core grows.
 */
export type { DistanceFieldOptions } from "./distance-field";
export { DistanceField, distanceField } from "./distance-field";
export type { FlowFieldOptions, FlowFieldUpdateOptions, VectorField } from "./flow-field";
export { FlowField, flowField } from "./flow-field";
export type { FlowFieldDrawOptions, NavGridDrawOptions, PathDrawOptions, PathList, PathSource } from "./nav-debug";
export { drawFlowField, drawNavGrid, drawPath, FlowFieldHelper, NavGridHelper, PathHelper } from "./nav-debug";
export type { ConnectOptions } from "./nav-graph";
export { NavGraph } from "./nav-graph";
export type {
    BlockCollidersOptions,
    CellRange,
    NavGridOptions,
    NavGridOrigin,
    NavGridPlacement,
    NavGridRowsOptions,
    NavGridTilemapOptions,
    NavGridWorldOptions,
    TileArea,
} from "./nav-grid";
export { NavGrid } from "./nav-grid";
export { PathAgent, PathAgentStatus } from "./path-agent";
export type { PathQueueOptions, PathRequestStatus } from "./path-queue";
export { PathQueue, PathRequest } from "./path-queue";
export type { PathAlgorithm, PathOptions, PathStatus } from "./path-search";
export { findPath, PathSearch } from "./path-search";
export type { PathAgentState, PathfindingDebug, PathfindingOptions } from "./pathfinding-system";
export { createPathfinding, Pathfinding } from "./pathfinding-system";
export type { HeuristicFunction, HeuristicName, NeighborQuery, SearchSpace } from "./search-space";
