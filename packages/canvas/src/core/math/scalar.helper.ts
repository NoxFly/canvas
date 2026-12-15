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
export const pow = (n: number, p = 2): number => n ** p;

/** `value` bounded to [min, max]. */
export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** Linear interpolation: `a` at t = 0, `b` at t = 1 (t is not clamped). */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Inverse of `lerp`: where `value` sits between `a` and `b` (0 when a = b). */
export const inverseLerp = (a: number, b: number, value: number): number => (a === b ? 0 : (value - a) / (b - a));

/** Maps `value` from [inMin, inMax] to [outMin, outMax] (not clamped). */
export const remap = (value: number, inMin: number, inMax: number, outMin: number, outMax: number): number =>
    lerp(outMin, outMax, inverseLerp(inMin, inMax, value));

/** `value` wrapped into [min, max): wrap(370, 0, 360) = 10, wrap(-1, 0, 4) = 3. */
export const wrap = (value: number, min: number, max: number): number => {
    const range = max - min;
    return range === 0 ? min : min + ((((value - min) % range) + range) % range);
};

/** True when |a - b| ≤ epsilon. */
export const approxEqual = (a: number, b: number, epsilon = 1e-6): boolean => Math.abs(a - b) <= epsilon;

/** Hermite step: 0 below `edge0`, 1 above `edge1`, smooth in between. */
export const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = clamp(inverseLerp(edge0, edge1, x), 0, 1);
    return t * t * (3 - 2 * t);
};
