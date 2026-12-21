/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/worker`: the simulation of a World in a worker. In the worker, the file of the simulation exports
 * `simulation({ setup, update })`; on the page, `createSketch({ simulation: "./sim.js" })` (or the `remoteWorld` plugin)
 * draws a copy of its World. Without side effects.
 */
export type { SimulationFile, SimulationOption, SimulationSettings } from "../sketch/simulation";
export { Simulation } from "../sketch/simulation";
export type { GamepadSnapshot, InputSnapshot, PointerSnapshot } from "./input-state";
export { GamepadInput, InputState } from "./input-state";
export type { Port } from "./protocol";
export type { RemoteWorldOptions } from "./remote-world";
export { RemoteWorld, remoteWorld } from "./remote-world";
export type { SimulationContext, SimulationDefinition } from "./simulation";
export { simulation } from "./simulation";
