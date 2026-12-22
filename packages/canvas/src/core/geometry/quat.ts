/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { Mat4 } from "./mat4";
import { Vec3 } from "./vec";
import type { Vec3Like } from "./vec-like";

const EPSILON = 1e-6;

/** Anything with the four components of a quaternion. */
export interface QuatLike {
    x: number;
    y: number;
    z: number;
    w: number;
}

/**
 * Order of the Euler angles: `'XYZ'` is the rotation Rx · Ry · Rz, so the z rotation applies
 * first to the points (or, read the other way, x then y then z around the rotating axes).
 */
export type EulerOrder = "XYZ" | "XZY" | "YXZ" | "YZX" | "ZXY" | "ZYX";

/** An axis (unit vector) and an angle in radians. */
export interface AxisAngle {
    axis: Vec3;
    angle: number;
}

/**
 * Mutable quaternion for 3D rotations: `(x, y, z)` is the axis times sin(angle / 2), `w` is
 * cos(angle / 2). Unlike Euler angles it has no gimbal lock, and `slerp` turns at a constant
 * speed along the shortest way. `a.multiply(b)` applies `b` first, then `a`, like matrices.
 */
export class Quat implements QuatLike {
    public x: number;
    public y: number;
    public z: number;
    public w: number;

    /** The identity (no rotation) by default. */
    public constructor(x = 0, y = 0, z = 0, w = 1) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }

    public static identity(): Quat {
        return new Quat();
    }

    /** Rotation of `angle` radians around `axis` (normalized here). */
    public static fromAxisAngle(axis: Vec3Like, angle: number): Quat {
        return new Quat().setFromAxisAngle(axis, angle);
    }

    /** Rotation of the Euler angles `x`, `y`, `z` (radians) in the given order. */
    public static fromEuler(x: number, y: number, z: number, order: EulerOrder = "XYZ"): Quat {
        return new Quat().setFromEuler(x, y, z, order);
    }

    /** The shortest rotation that turns the unit vector `from` onto the unit vector `to`. */
    public static fromUnitVectors(from: Vec3Like, to: Vec3Like): Quat {
        return new Quat().setFromUnitVectors(from, to);
    }

    /** The rotation of a matrix whose upper 3×3 is a pure rotation (no scale). */
    public static fromMat4(m: Mat4): Quat {
        return new Quat().setFromMat4(m);
    }

    // --- no-allocation variants: write the result into `out` and return it ---

    /** `out = a × b`: rotates by `b`, then by `a`. `out` may be `a` or `b`. */
    public static multiply(out: Quat, a: QuatLike, b: QuatLike): Quat {
        const { x: ax, y: ay, z: az, w: aw } = a;
        const { x: bx, y: by, z: bz, w: bw } = b;
        const x = ax * bw + aw * bx + ay * bz - az * by;
        const y = ay * bw + aw * by + az * bx - ax * bz;
        const z = az * bw + aw * bz + ax * by - ay * bx;
        const w = aw * bw - ax * bx - ay * by - az * bz;
        return out.set(x, y, z, w);
    }

    /** Spherical interpolation from `a` (t = 0) to `b` (t = 1), the shortest way. `out` may be `a` or `b`. */
    public static slerp(out: Quat, a: QuatLike, b: QuatLike, t: number): Quat {
        let { x: bx, y: by, z: bz, w: bw } = b;
        let cos = a.x * bx + a.y * by + a.z * bz + a.w * bw;

        // q and -q are the same rotation: take the one on the near side
        if (cos < 0) {
            cos = -cos;
            bx = -bx;
            by = -by;
            bz = -bz;
            bw = -bw;
        }

        let ka = 1 - t;
        let kb = t;

        if (cos < 1 - EPSILON) {
            const angle = Math.acos(cos);
            const sin = Math.sin(angle);
            ka = Math.sin((1 - t) * angle) / sin;
            kb = Math.sin(t * angle) / sin;
        }

        // nearly the same rotation: a linear blend, normalized
        const x = a.x * ka + bx * kb;
        const y = a.y * ka + by * kb;
        const z = a.z * ka + bz * kb;
        const w = a.w * ka + bw * kb;
        out.set(x, y, z, w);
        const result = cos < 1 - EPSILON ? out : out.normalize();
        return result;
    }

    // --- instance methods: mutate this and return it ---

    public set(x: number, y: number, z: number, w: number): this {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        return this;
    }

    public identity(): this {
        return this.set(0, 0, 0, 1);
    }

    public copy(q: QuatLike): this {
        return this.set(q.x, q.y, q.z, q.w);
    }

    public clone(): Quat {
        return new Quat(this.x, this.y, this.z, this.w);
    }

    /** Rotation of `angle` radians around `axis` (normalized here; a zero axis gives the identity). */
    public setFromAxisAngle(axis: Vec3Like, angle: number): this {
        const length = Math.hypot(axis.x, axis.y, axis.z);

        if (length === 0) {
            return this.identity();
        }

        const s = Math.sin(angle / 2) / length;
        return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
    }

    /** Rotation of the Euler angles `x`, `y`, `z` (radians) in the given order. */
    public setFromEuler(x: number, y: number, z: number, order: EulerOrder = "XYZ"): this {
        const angles = { X: x, Y: y, Z: z };
        this.identity();

        // Rx · Ry · Rz for 'XYZ': each axis rotation multiplied on the right, in order
        for (const axis of order as Iterable<"X" | "Y" | "Z">) {
            const half = angles[axis] / 2;
            const s = Math.sin(half);
            const sx = axis === "X" ? s : 0;
            const sy = axis === "Y" ? s : 0;
            const sz = axis === "Z" ? s : 0;
            AXIS.set(sx, sy, sz, Math.cos(half));
            this.multiply(AXIS);
        }

        return this;
    }

    /** The shortest rotation that turns the unit vector `from` onto the unit vector `to`. */
    public setFromUnitVectors(from: Vec3Like, to: Vec3Like): this {
        const r = from.x * to.x + from.y * to.y + from.z * to.z + 1;

        if (r < EPSILON) {
            // opposite vectors: half a turn around any axis perpendicular to `from`
            if (Math.abs(from.x) > Math.abs(from.z)) {
                return this.set(-from.y, from.x, 0, 0).normalize();
            }

            return this.set(0, -from.z, from.y, 0).normalize();
        }

        const x = from.y * to.z - from.z * to.y;
        const y = from.z * to.x - from.x * to.z;
        const z = from.x * to.y - from.y * to.x;
        return this.set(x, y, z, r).normalize();
    }

    /** The rotation of a matrix whose upper 3×3 is a pure rotation (no scale). */
    public setFromMat4(m: Mat4): this {
        const e = m.elements;
        const m11 = e[0] as number;
        const m12 = e[4] as number;
        const m13 = e[8] as number;
        const m21 = e[1] as number;
        const m22 = e[5] as number;
        const m23 = e[9] as number;
        const m31 = e[2] as number;
        const m32 = e[6] as number;
        const m33 = e[10] as number;
        const trace = m11 + m22 + m33;

        // the largest of w, x, y, z is computed first: no division by a small number
        if (trace > 0) {
            const s = 0.5 / Math.sqrt(trace + 1);
            return this.set((m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s);
        }

        if (m11 > m22 && m11 > m33) {
            const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
            return this.set(0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s);
        }

        if (m22 > m33) {
            const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
            return this.set((m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s);
        }

        const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
        return this.set((m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s);
    }

    /** `this = this × q`: `q` applies first. */
    public multiply(q: QuatLike): this {
        Quat.multiply(this, this, q);
        return this;
    }

    /** `this = q × this`: `q` applies last. */
    public premultiply(q: QuatLike): this {
        Quat.multiply(this, q, this);
        return this;
    }

    /** `this = this × rotation around x`. */
    public rotateX(angle: number): this {
        const half = angle / 2;
        const rotation = AXIS.set(Math.sin(half), 0, 0, Math.cos(half));
        return this.multiply(rotation);
    }

    /** `this = this × rotation around y`. */
    public rotateY(angle: number): this {
        const half = angle / 2;
        const rotation = AXIS.set(0, Math.sin(half), 0, Math.cos(half));
        return this.multiply(rotation);
    }

    /** `this = this × rotation around z`. */
    public rotateZ(angle: number): this {
        const half = angle / 2;
        const rotation = AXIS.set(0, 0, Math.sin(half), Math.cos(half));
        return this.multiply(rotation);
    }

    /** Spherical interpolation towards `q`, the shortest way. */
    public slerp(q: QuatLike, t: number): this {
        Quat.slerp(this, this, q, t);
        return this;
    }

    /** The inverse rotation of a unit quaternion. */
    public conjugate(): this {
        return this.set(-this.x, -this.y, -this.z, this.w);
    }

    /** The inverse, for any quaternion: the conjugate divided by the squared length. */
    public invert(): this {
        const lengthSq = this.lengthSq;

        if (lengthSq === 0) {
            return this;
        }

        return this.set(-this.x / lengthSq, -this.y / lengthSq, -this.z / lengthSq, this.w / lengthSq);
    }

    /** Unit length; a zero quaternion becomes the identity. */
    public normalize(): this {
        const length = this.length;

        if (length === 0) {
            return this.identity();
        }

        return this.set(this.x / length, this.y / length, this.z / length, this.w / length);
    }

    public dot(q: QuatLike): number {
        return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
    }

    public get length(): number {
        return Math.hypot(this.x, this.y, this.z, this.w);
    }

    public get lengthSq(): number {
        return this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
    }

    /** Angle in radians (0 to π) of the rotation from this one to `q`. */
    public angleTo(q: QuatLike): number {
        const cos = Math.min(Math.abs(this.dot(q)), 1);
        return 2 * Math.acos(cos);
    }

    /** Axis and angle (0 to 2π) of this unit quaternion; no rotation gives the x axis and 0. */
    public toAxisAngle(): AxisAngle {
        const w = Math.min(Math.max(this.w, -1), 1);
        const s = Math.sqrt(1 - w * w);
        const axis = s < EPSILON ? new Vec3(1, 0, 0) : new Vec3(this.x / s, this.y / s, this.z / s);
        const angle = 2 * Math.acos(w);
        return { axis, angle };
    }

    /**
     * Euler angles (radians) of this unit quaternion in the given order, written into `out`:
     * `Quat.fromEuler(e.x, e.y, e.z, order)` gives the same rotation back. At gimbal lock
     * (middle angle ±π/2), the last angle is set to 0.
     */
    public toEuler(order: EulerOrder = "XYZ", out: Vec3 = new Vec3()): Vec3 {
        const { x, y, z, w } = this;
        // the rotation matrix, row by row
        const m11 = 1 - 2 * (y * y + z * z);
        const m12 = 2 * (x * y - w * z);
        const m13 = 2 * (x * z + w * y);
        const m21 = 2 * (x * y + w * z);
        const m22 = 1 - 2 * (x * x + z * z);
        const m23 = 2 * (y * z - w * x);
        const m31 = 2 * (x * z - w * y);
        const m32 = 2 * (y * z + w * x);
        const m33 = 1 - 2 * (x * x + y * y);
        const asin = (v: number): number => Math.asin(Math.min(Math.max(v, -1), 1));
        const free = (v: number): boolean => Math.abs(v) < 1 - 1e-7;

        switch (order) {
            case "XYZ":
                if (free(m13)) {
                    return out.set(Math.atan2(-m23, m33), asin(m13), Math.atan2(-m12, m11));
                }

                return out.set(Math.atan2(m32, m22), asin(m13), 0);
            case "YXZ":
                if (free(m23)) {
                    return out.set(asin(-m23), Math.atan2(m13, m33), Math.atan2(m21, m22));
                }

                return out.set(asin(-m23), Math.atan2(-m31, m11), 0);
            case "ZXY":
                if (free(m32)) {
                    return out.set(asin(m32), Math.atan2(-m31, m33), Math.atan2(-m12, m22));
                }

                return out.set(asin(m32), 0, Math.atan2(m21, m11));
            case "ZYX":
                if (free(m31)) {
                    return out.set(Math.atan2(m32, m33), asin(-m31), Math.atan2(m21, m11));
                }

                return out.set(0, asin(-m31), Math.atan2(-m12, m22));
            case "YZX":
                if (free(m21)) {
                    return out.set(Math.atan2(-m23, m22), Math.atan2(-m31, m11), asin(m21));
                }

                return out.set(0, Math.atan2(m13, m33), asin(m21));
            case "XZY":
                if (free(m12)) {
                    return out.set(Math.atan2(m32, m22), Math.atan2(m13, m11), asin(-m12));
                }

                return out.set(Math.atan2(-m23, m33), 0, asin(-m12));
        }
    }

    public equals(q: QuatLike): boolean {
        return this.x === q.x && this.y === q.y && this.z === q.z && this.w === q.w;
    }

    /** Component-wise. `q` and `-q` are the same rotation but not approximately equal: see `angleTo`. */
    public approxEquals(q: QuatLike, epsilon = EPSILON): boolean {
        return (
            Math.abs(this.x - q.x) <= epsilon
            && Math.abs(this.y - q.y) <= epsilon
            && Math.abs(this.z - q.z) <= epsilon
            && Math.abs(this.w - q.w) <= epsilon
        );
    }

    public toArray(): [number, number, number, number] {
        return [this.x, this.y, this.z, this.w];
    }

    public toString(): string {
        return `Quat(${this.x}, ${this.y}, ${this.z}, ${this.w})`;
    }
}

/** Scratch quaternion for the axis rotations. */
const AXIS = new Quat();
