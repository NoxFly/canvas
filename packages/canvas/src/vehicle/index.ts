/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * `@noxfly/canvas/vehicle`: vehicles outside the solver. `createVehicle` (seen from the side: a chassis on wheels
 * hung on suspensions found by rays, soft implicit springs, tires bounded by their grip, motor, brakes, air control)
 * and `createCar` (seen from above: four wheels that grip sideways, steering that narrows with the speed, hand brake
 * and drift). They go through the `PhysicsEngine` interface (queries, velocities) only: any engine that turns its
 * bodies. Without side effects.
 */
export { Vehicle, VehicleMode, Wheel } from "./components";
export type { ChassisPlacement, WheelLook } from "./controller";
export { VehicleController, VehicleWheel } from "./controller";
export type { VehicleOptions, WheelOptions } from "./side-vehicle";
export { createVehicle } from "./side-vehicle";
export type { CarOptions } from "./top-down-car";
export { createCar } from "./top-down-car";
