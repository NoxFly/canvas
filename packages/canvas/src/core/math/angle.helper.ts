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

export const toRadians = (degrees: number): number => degrees * DEG_TO_RAD;

export const toDegrees = (radians: number): number => radians * RAD_TO_DEG;

/** The same angle, in (-π, π]. */
export const normalizeAngle = (angle: number): number => {
    const a = angle - TAU * Math.floor((angle + PI) / TAU);
    return a === -PI ? PI : a;
};

/** Shortest signed turn from `from` to `to`, in (-π, π]: positive is anticlockwise. */
export const angleDifference = (from: number, to: number): number => normalizeAngle(to - from);
