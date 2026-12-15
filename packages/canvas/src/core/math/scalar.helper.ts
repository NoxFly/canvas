/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** Scalar helpers. The short `Math` aliases (`abs`, `floor`, `min`…) serve sketches written in the global mode. */

export const abs: (x: number) => number = Math.abs;
export const sqrt: (x: number) => number = Math.sqrt;
export const exp: (x: number) => number = Math.exp;
export const log: (x: number) => number = Math.log;
export const log10: (x: number) => number = Math.log10;
export const round: (x: number) => number = Math.round;
export const floor: (x: number) => number = Math.floor;
export const ceil: (x: number) => number = Math.ceil;
export const trunc: (x: number) => number = Math.trunc;
export const min: (...values: number[]) => number = Math.min;
export const max: (...values: number[]) => number = Math.max;

/** `n` to the power `p` (default: squared). */
export function pow(n: number, p = 2): number {
    return n ** p;
}

/** `value` bounded to [min, max]. */
export function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

/** Linear interpolation: `a` at t = 0, `b` at t = 1 (t is not clamped). */
export function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

/** Inverse of `lerp`: where `value` sits between `a` and `b` (0 when a = b). */
export function inverseLerp(a: number, b: number, value: number): number {
    if (a === b) {
        return 0;
    }

    return (value - a) / (b - a);
}

/** Maps `value` from [inMin, inMax] to [outMin, outMax] (not clamped). */
export function remap(value: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
    const t = inverseLerp(inMin, inMax, value);
    return lerp(outMin, outMax, t);
}

/** `value` wrapped into [min, max): wrap(370, 0, 360) = 10, wrap(-1, 0, 4) = 3. */
export function wrap(value: number, min: number, max: number): number {
    const range = max - min;

    if (range === 0) {
        return min;
    }

    const offset = (((value - min) % range) + range) % range;
    return min + offset;
}

/** True when |a - b| ≤ epsilon. */
export function approxEqual(a: number, b: number, epsilon = 1e-6): boolean {
    return Math.abs(a - b) <= epsilon;
}

/** Hermite step: 0 below `edge0`, 1 above `edge1`, smooth in between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = clamp(inverseLerp(edge0, edge1, x), 0, 1);
    return t * t * (3 - 2 * t);
}
