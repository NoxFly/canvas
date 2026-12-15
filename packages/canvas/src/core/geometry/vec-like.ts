/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/**
 * Plain shapes accepted wherever a vector is expected: object literals, ECS facades
 * or vector instances all fit.
 */
export interface Vec2Like {
    x: number;
    y: number;
}

export interface Vec3Like extends Vec2Like {
    z: number;
}

export interface Vec4Like extends Vec3Like {
    w: number;
}

export type VecLike = Vec2Like | Vec3Like | Vec4Like;

/**
 * Contract shared by Vec2, Vec3 and Vec4 (three classes, no inheritance between them).
 * Methods mutate `this` and return it, so calls chain: `v.add(a).scale(2).normalize()`.
 * Use `clone()` to keep the original.
 */
export interface Vec<Self, Like> {
    /** Euclidean norm. */
    readonly magnitude: number;
    /** Squared norm: cheaper, enough to compare lengths. */
    readonly magnitudeSq: number;
    /** True when every component is exactly 0. */
    readonly isZero: boolean;

    clone(): Self;
    copy(v: Like): Self;
    add(v: Like): Self;
    add(s: number): Self;
    sub(v: Like): Self;
    sub(s: number): Self;
    /** Component-wise product. */
    mul(v: Like): Self;
    mul(s: number): Self;
    /** Component-wise quotient (division by 0 gives ±Infinity or NaN, as in JS). */
    div(v: Like): Self;
    div(s: number): Self;
    scale(s: number): Self;
    negate(): Self;
    /** Unit vector with the same direction; the zero vector stays zero. */
    normalize(): Self;
    /** Same direction, given magnitude; the zero vector stays zero. */
    setMagnitude(magnitude: number): Self;
    /** Caps the magnitude at `max`. */
    limit(max: number): Self;
    dot(v: Like): number;
    distance(v: Like): number;
    distanceSq(v: Like): number;
    /** Unsigned angle with `v`, in radians, in [0, π]; 0 if either vector is zero. */
    angleTo(v: Like): number;
    lerp(v: Like, t: number): Self;
    min(v: Like): Self;
    max(v: Like): Self;
    floor(): Self;
    ceil(): Self;
    round(): Self;
    equals(v: Like): boolean;
    approxEquals(v: Like, epsilon?: number): boolean;
    toArray(): number[];
    toString(): string;
    [Symbol.iterator](): IterableIterator<number>;
}

/** Default tolerance of `approxEquals`. */
export const VEC_EPSILON = 1e-6;
