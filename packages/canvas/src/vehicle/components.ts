/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { defineComponent } from "../world/component";

/** Values of `Vehicle.mode`. */
export const VehicleMode = { Side: 0, TopDown: 1 } as const;

/**
 * A vehicle, on its chassis: the controls (written by the game), the settings and the model (`VehicleMode`). Saved
 * with the chassis; `createVehicle(world, chassis)` or `createCar(world, chassis)` drives it again after a load.
 */
export const Vehicle = defineComponent(
    "Vehicle",
    {
        /** `VehicleMode`: 0 a side view on wheels with suspensions (`createVehicle`), 1 a car seen from above (`createCar`). */
        mode: "u8",
        /** -1 to 1: forward is the +x of the chassis; backward drives in reverse (from above: brakes first). */
        throttle: "f32",
        /** 0 to 1. */
        brake: "f32",
        /** From above: -1 (left) to 1 (right). */
        steer: "f32",
        /** From above: 1 while the hand brake is pulled (the rear wheels lock and lose grip). */
        handbrake: "u8",
        /** Side view: the torque of the motor on each driven wheel (mass × units² / s²). */
        motorTorque: "f64",
        /** Side view: the fastest turn of the driven wheels, rad/s; from above: the top speed, units/s. */
        maxSpeed: "f32",
        /** Side view: the torque of the brake on each wheel. */
        brakeTorque: "f64",
        /** Side view: the torque that turns the chassis with the throttle while no wheel touches the ground. */
        airControl: "f64",
        /** From above: the acceleration at full throttle, units/s². */
        power: "f32",
        /** From above: the deceleration of the brakes, units/s². */
        braking: "f32",
        /** From above: the deceleration of rolling without throttle, units/s². */
        rolling: "f32",
        /** From above: the widest steering angle of the front wheels, radians. */
        maxSteer: "f32",
        /** From above: the speed (units/s) at which the steering angle is halved. */
        steerFalloff: "f32",
        /** From above: what stands in for gravity to weigh on the tires, units/s². */
        traction: "f32",
        /** From above: the grip left to the rear wheels under the hand brake, 0 to 1. */
        handbrakeGrip: "f32",
    },
    {
        maxSpeed: 40,
        power: 600,
        braking: 900,
        rolling: 40,
        maxSteer: 0.6,
        steerFalloff: 400,
        traction: 980,
        handbrakeGrip: 0.3,
    },
);

/**
 * A wheel of a vehicle, on an entity child of the chassis (`Parent`), with neither body nor collider: the settings,
 * and the state the vehicle writes at each step. Its `Local` pose is written by the vehicle (the suspension, the turn).
 */
export const Wheel = defineComponent(
    "Wheel",
    {
        /** Where the suspension is attached, in the chassis' space: the center of the wheel at full extension. */
        attachX: "f32",
        attachY: "f32",
        radius: "f32",
        /** Side view: the travel of the suspension, units: the ray goes `rest + radius` down the chassis. */
        rest: "f32",
        /** Side view: frequency (Hz) and damping ratio of the suspension, with the share of the chassis it carries. */
        hertz: "f32",
        dampingRatio: "f32",
        /** Friction coefficient of the tire: its force is at most `grip` × the load on it. */
        grip: "f32",
        /** 1: driven by the motor. */
        drive: "u8",
        /** 1: steered (from above). */
        steer: "u8",
        /** Side view: 0 a ray, 1 a cast circle of the wheel's radius (big wheels on bumpy ground). */
        cast: "u8",
        /** Side view: the mass that spins (inertia ½·m·r²). */
        mass: "f32",
        /** State: rad/s, positive while it rolls forward (toward the +x of the chassis). */
        spin: "f64",
        /** State: the rotation drawn, relative to the chassis (the turn of the wheel, or its steering from above). */
        angle: "f64",
        /** State, side view: how far the suspension is pushed in, units. */
        compression: "f32",
        /** State: 1 on the ground. */
        grounded: "u8",
        /** State: slot of the body under the wheel (-1: none). */
        ground: "i32",
        /** State: 0 to 1, the share of its speed over the ground that slides (spinning, locked, drifting). */
        slip: "f32",
    },
    { radius: 10, rest: 10, hertz: 4, dampingRatio: 0.6, grip: 1, ground: -1 },
    { entities: ["ground"] },
);
