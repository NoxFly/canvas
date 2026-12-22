/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Angles are in radians everywhere in the library. World space is Y-up, so a positive
 * angle turns anticlockwise.
 */

export const PI: number = Math.PI;
/** A full turn, 2π. */
export const TAU: number = 2 * Math.PI;
export const HALF_PI: number = Math.PI / 2;

const DEG_TO_RAD: number = Math.PI / 180;
const RAD_TO_DEG: number = 180 / Math.PI;

export function toRadians(degrees: number): number {
    return degrees * DEG_TO_RAD;
}

export function toDegrees(radians: number): number {
    return radians * RAD_TO_DEG;
}

/** The same angle, in (-π, π]. */
export function normalizeAngle(angle: number): number {
    const a = angle - TAU * Math.floor((angle + PI) / TAU);
    const normalized = a === -PI ? PI : a;
    return normalized;
}

/** Shortest signed turn from `from` to `to`, in (-π, π]: positive is anticlockwise. */
export function angleDifference(from: number, to: number): number {
    return normalizeAngle(to - from);
}
